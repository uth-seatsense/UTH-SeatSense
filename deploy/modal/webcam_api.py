"""Authenticated, in-memory tracking sessions for the SeatSense backend."""
import hmac
import os
import time
from datetime import datetime, timezone
from uuid import UUID, uuid4

import cv2
import numpy as np
from fastapi import HTTPException, Request, Response
from starlette.concurrency import run_in_threadpool
from typing import Literal
from pydantic import BaseModel, Field, model_validator
import sys
from pathlib import Path
if Path("/opt/seatsense/cv_counting").is_dir():
    from cv_counting.line_counter import LineConfig, LineCounter
    from cv_counting.d01 import FLOOR
    from cv_detection.d05_fusion import D05Fusion
    from cv_detection.tracker import DuplicateFilter, PersonTracker
else:
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "cv"))
    from app.counting.line_counter import LineConfig, LineCounter
    from app.counting.d01 import FLOOR
    from app.detection.d05_fusion import D05Fusion
    from app.detection.tracker import DuplicateFilter, PersonTracker

ROOMS = {"B301A-L1", "B301A-L2", "CS3-TK1"}


class Resume(BaseModel):
    next_frame: int = Field(ge=0)
    timestamp_ms: float = Field(ge=0)
    in_count: int = Field(ge=0)
    out_count: int = Field(ge=0)


class Start(BaseModel):
    resume: Resume | None = None
    session_id: UUID
    room_code: str
    room_id: int = Field(gt=0)
    camera_id: str = Field(min_length=1, max_length=100)
    initial_count: int | None = Field(default=None, ge=0, le=10000)
    in_direction: str = "positive-to-negative"
    source: Literal["webcam", "video"] = "webcam"
    confidence: float = Field(default=.32, ge=.1, le=1)
    line: tuple[float, float, float, float] | None = (.5, 0, .5, 1)
    d05: bool = False
    d01_floor: bool = False

    @model_validator(mode="after")
    def validate_line(self):
        if self.line and (self.line[:2] == self.line[2:] or not all(0 <= x <= 1 for x in self.line)):
            raise ValueError("Invalid normalized line")
        if self.line is None and (self.initial_count is not None or self.d01_floor):
            raise ValueError("Counting line required")
        return self


def make_counter(p):
    if not p.line:
        return None
    if p.d01_floor:
        return LineCounter(LineConfig(FLOOR[0], FLOOR[-1], p.in_direction, deadband=.008,
            cooldown_ms=1200, path=FLOOR, max_gap_ms=3000,
            floor_gap_ms=2000, floor_history_ms=4000), anchor_fraction=.85, min_travel=.035)
    cfg = LineConfig(p.line[:2], p.line[2:], p.in_direction, max_gap_ms=3000, deadband=.0015 if p.d05 else .025)
    return LineCounter(cfg, anchor_fraction=.87, min_travel=.012) if p.d05 else LineCounter(cfg)


def install(web, model, person_classes, lock, head=None, device="cpu"):
    sessions = {}

    def authorize(request):
        key = os.environ.get("YOLO_API_KEY", "")
        if len(key) < 32 or not hmac.compare_digest(request.headers.get("Authorization", ""), "Bearer " + key):
            raise HTTPException(401, "Unauthorized")

    @web.post("/webcam/sessions")
    def start(payload: Start, request: Request):
        authorize(request)
        if payload.room_code not in ROOMS or payload.in_direction not in {"positive-to-negative", "negative-to-positive"}:
            raise HTTPException(422, "Invalid room or direction")
        with lock:
            identity = str(payload.session_id)
            resume = payload.resume
            if resume:
                if identity in sessions:
                    return {"session_id": identity}
                if any(s["options"].room_code == payload.room_code and time.monotonic()-s["seen"] <= 600
                       for s in sessions.values()):
                    raise HTTPException(409, "Another camera is active")
            for key in list(sessions):
                if sessions[key]["options"].room_code == payload.room_code or time.monotonic()-sessions[key]["seen"] > 600:
                    del sessions[key]
            sessions[identity] = dict(options=payload, baseline_count=payload.initial_count,
                started=time.monotonic(), seen=time.monotonic(), index=-1,
                tracker=PersonTracker(25 if device.startswith("cuda") or payload.source == "video" else 5),
                counter=make_counter(payload), last=None, duplicates=DuplicateFilter(),
                fusion=D05Fusion.shared(model, head, device, payload.d05) if head is not None else None)
            if resume:
                # Start fresh tracks. A crossing must be observed after reconnection.
                session = sessions[identity]
                session["index"] = resume.next_frame - 1
                session["started"] -= resume.timestamp_ms / 1000
                counter = session["counter"]
                if counter:
                    counter.in_count = resume.in_count
                    counter.out_count = resume.out_count
        return {"session_id": identity}

    @web.post("/webcam/sessions/{identity}/frames")
    async def frame(identity: UUID, request: Request, frame_index: int):
        authorize(request)
        if frame_index < 0 or request.headers.get("Content-Type", "").split(";")[0] != "image/jpeg":
            raise HTTPException(422, "Invalid frame request")
        content = bytearray()
        async for chunk in request.stream():
            content.extend(chunk)
            if len(content) > 2*1024*1024:
                raise HTTPException(413, "Frame too large")
        return await run_in_threadpool(analyze, identity, frame_index, content)

    def analyze(identity, frame_index, content):
        image = cv2.imdecode(np.frombuffer(content, np.uint8), cv2.IMREAD_COLOR)
        if image is None or max(image.shape[:2]) > 1920:
            raise HTTPException(422, "Invalid JPEG")
        with lock:
            session = sessions.get(str(identity))
            if session is None:
                raise HTTPException(410, "Tracking state lost")
            if time.monotonic()-session["seen"] > 600:
                raise HTTPException(409, "Camera session expired; restart with a verified headcount")
            if frame_index == session["index"] and session["last"] is not None:
                return session["last"]
            if frame_index != session["index"]+1:
                raise HTTPException(409, "Unexpected frame index")
            options = session["options"]
            boxes = model.predict(image, classes=person_classes, conf=0.1, iou=.55 if options.d05 else .7,
                imgsz=1280 if options.source=="video" or options.d05 else 416, device=device, half=device.startswith("cuda"), verbose=False, max_det=300)[0].boxes.cpu().numpy()
            if options.d05:
                left, top, right, bottom = boxes.xyxyn.T
                center = (left + right) / 2
                boxes = boxes[~((center >= 350/1280) & (center <= 565/1280) & (top < 30/720) & (bottom < 125/720))]
            ids = session["tracker"].update(boxes, image)
            detections = [dict(track_id=ids.get(i), confidence=round(float(score), 4), bbox_xyxy=[round(float(v),2) for v in xyxy])
                for i, (xyxy, score) in enumerate(zip(boxes.xyxy, boxes.conf)) if float(score) >= options.confidence]
            if options.d05:
                detections = session["duplicates"].update(detections)
            bodies = detections
            fusion = None
            if session["fusion"]:
                detections, fusion = session["fusion"].update(image, frame_index, bodies)
            now = datetime.now(timezone.utc).isoformat()
            elapsed = (time.monotonic()-session["started"])*1000
            counter, options = session["counter"], session["options"]
            if session["baseline_count"] is None:
                session["baseline_count"] = len(detections)
            baseline = session["baseline_count"]
            crossings = counter.update(bodies, image.shape[1], image.shape[0], elapsed) if counter else []
            # Live streams use the dashboard webcam channel, including browser video.
            # Without a video baseline publish the visible count as in CV Lab.
            if not counter or (options.source == "video" and options.initial_count is None):
                baseline = None
            raw = baseline+counter.in_count-counter.out_count if baseline is not None else None
            record = dict(schema_version="1.0", session_id=str(identity), camera_id=options.camera_id,
                room_id=options.room_code, source_type="webcam", frame_index=frame_index,
                timestamp_ms=elapsed, recorded_at=now, people_count=len(detections),
                tracked_count=sum(d["track_id"] is not None for d in detections), line_enabled=bool(counter),
                in_count=counter.in_count if counter else None, out_count=counter.out_count if counter else None, initial_occupancy=baseline,
                estimated_occupancy=max(0, raw) if raw is not None else None, occupancy_underflow=raw is not None and raw < 0)
            events = [dict(event_id=str(uuid4()), session_id=str(identity), room_id=options.room_id,
                device_id=options.camera_id, direction=e["direction"].lower(), event_time=now,
                device_status="online") for e in crossings]
            result = dict(record=record, events=events, detections=detections,
                fusion=fusion, crossings=crossings,
                frame_width=image.shape[1], frame_height=image.shape[0])
            session.update(index=frame_index, last=result, seen=time.monotonic())
            return result

    @web.delete("/webcam/sessions/{identity}")
    def stop(identity: UUID, request: Request):
        authorize(request)
        with lock:
            sessions.pop(str(identity), None)
        return Response(status_code=204)
