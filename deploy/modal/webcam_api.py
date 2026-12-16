"""Authenticated, in-memory tracking sessions for the SeatSense backend."""
import hmac
import os
import time
from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import UUID, uuid4

import cv2
import numpy as np
from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, Field
from ultralytics.trackers.byte_tracker import BYTETracker
from webcam_counter import LineConfig, LineCounter

ROOMS = {"B301A-L1", "B301A-L2", "CS3-TK1"}


class Start(BaseModel):
    session_id: UUID
    room_code: str
    room_id: int = Field(gt=0)
    camera_id: str = Field(min_length=1, max_length=100)
    initial_count: int | None = Field(default=None, ge=0, le=10000)
    in_direction: str = "positive-to-negative"


def install(web, model, person_classes, lock):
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
            for key in list(sessions):
                if sessions[key]["options"].room_code == payload.room_code or time.monotonic()-sessions[key]["seen"] > 600:
                    del sessions[key]
            sessions[identity] = dict(options=payload, baseline_count=payload.initial_count,
                started=time.monotonic(), seen=time.monotonic(), index=-1,
                tracker=BYTETracker(SimpleNamespace(track_high_thresh=0.25, track_low_thresh=0.1,
                    new_track_thresh=0.25, track_buffer=25, match_thresh=0.8, fuse_score=True)),
                counter=LineCounter(LineConfig((0.5, 0), (0.5, 1), payload.in_direction, max_gap_ms=3000)), last=None)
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
        image = cv2.imdecode(np.frombuffer(content, np.uint8), cv2.IMREAD_COLOR)
        if image is None or max(image.shape[:2]) > 1920:
            raise HTTPException(422, "Invalid JPEG")
        with lock:
            session = sessions.get(str(identity))
            if session is None or time.monotonic()-session["seen"] > 600:
                raise HTTPException(409, "Camera session expired; restart with a verified headcount")
            if frame_index == session["index"]:
                return session["last"]
            if frame_index != session["index"]+1:
                raise HTTPException(409, "Unexpected frame index")
            boxes = model.predict(image, classes=person_classes, conf=0.1, iou=0.7,
                imgsz=416, device="cpu", verbose=False, max_det=300)[0].boxes.cpu().numpy()
            tracks = session["tracker"].update(boxes, image)
            ids = {int(track[-1]): int(track[4]) for track in tracks}
            detections = [dict(track_id=ids.get(i), confidence=float(score), bbox_xyxy=xyxy.tolist())
                for i, (xyxy, score) in enumerate(zip(boxes.xyxy, boxes.conf)) if float(score) >= 0.32]
            now = datetime.now(timezone.utc).isoformat()
            elapsed = (time.monotonic()-session["started"])*1000
            counter, options = session["counter"], session["options"]
            if session["baseline_count"] is None:
                session["baseline_count"] = len(detections)
            baseline = session["baseline_count"]
            if frame_index == 0:
                counter.initial_count = baseline
            crossings = counter.update(detections, image.shape[1], image.shape[0], elapsed)
            raw = baseline+counter.in_count-counter.out_count
            record = dict(schema_version="1.0", session_id=str(identity), camera_id=options.camera_id,
                room_id=options.room_code, source_type="webcam", frame_index=frame_index,
                timestamp_ms=elapsed, recorded_at=now, people_count=len(detections),
                tracked_count=sum(d["track_id"] is not None for d in detections), line_enabled=True,
                in_count=counter.in_count, out_count=counter.out_count, initial_occupancy=baseline,
                estimated_occupancy=max(0, raw), occupancy_underflow=raw < 0)
            events = [dict(event_id=str(uuid4()), session_id=str(identity), room_id=options.room_id,
                device_id=options.camera_id, direction=e["direction"].lower(), event_time=now,
                device_status="online") for e in crossings]
            result = dict(record=record, events=events, detections=detections,
                **counter.out_stats(),
                frame_width=image.shape[1], frame_height=image.shape[0])
            session.update(index=frame_index, last=result, seen=time.monotonic())
            return result

    @web.delete("/webcam/sessions/{identity}")
    def stop(identity: UUID, request: Request):
        authorize(request)
        with lock:
            sessions.pop(str(identity), None)
        return Response(status_code=204)
