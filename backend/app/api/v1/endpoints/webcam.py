"""Signed webcam sessions: room assignment stays on the server."""
import base64
import hashlib
import hmac
import json
import time
from datetime import timezone
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, Depends, Header, Request, Response
from typing import Literal
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.api.deps import get_auth_context, bearer_scheme
from app.api.errors import api_error
from app.core.config import settings
from app.db.session import get_db, get_session_factory
from app.models.counting_session import CountingSession
from app.models.room import Room
from app.models.cv_count_record import CVCountRecord
from app.models.user import User
from app.schemas.count_event import CountEventCreate
from app.schemas.cv_count import CVCountInput
from app.services.cv_count_service import CVCountService
from app.services.occupancy_service import OccupancyService

router = APIRouter()
ROOMS = frozenset({"B301A-L1", "B301A-L2", "CS3-TK1"})


def get_operator(credentials=Depends(bearer_scheme), db: Session = Depends(get_db)):
    if settings.cv_webcam_public:
        actor = db.get(User, settings.cv_webcam_public_actor_id)
        if actor is None or actor.is_active:
            raise api_error(503, "cv_unavailable", "Public camera service actor is not configured")
        return actor
    return get_auth_context(credentials, db).user


class Start(BaseModel):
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


def _authorize(room_code, user):
    if room_code not in ROOMS:
        raise api_error(404, "room_not_found", "Unknown webcam room")
    if settings.cv_webcam_public:
        return
    try:
        assignments = json.loads(settings.cv_webcam_assignments)
        allowed = assignments.get(user.email.lower(), [])
        if not isinstance(allowed, list):
            raise ValueError
    except (ValueError, AttributeError):
        raise api_error(503, "cv_unavailable", "Webcam assignments are not configured") from None
    if room_code not in allowed:
        raise api_error(403, "cv_room_forbidden", "This account is not assigned to this webcam room")


def _key():
    key = settings.cv_ingest_api_key
    if not key or len(key.get_secret_value()) < 32:
        raise api_error(503, "cv_unavailable", "Webcam signing is not configured")
    return key.get_secret_value().encode()


def _sign(claims):
    payload = base64.urlsafe_b64encode(json.dumps(claims, separators=(",", ":")).encode()).decode()
    return payload + "." + hmac.new(_key(), payload.encode(), hashlib.sha256).hexdigest()


def _claims(token, room_code, user):
    try:
        if not token or len(token) > 2048:
            raise ValueError
        payload, signature = token.split(".")
        expected = hmac.new(_key(), payload.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature, expected):
            raise ValueError
        claims = json.loads(base64.urlsafe_b64decode(payload))
        if claims["room_code"] != room_code or claims["user_id"] != user.user_id or claims["expires"] <= time.time():
            raise ValueError
        return claims
    except (ValueError, KeyError, TypeError):
        raise api_error(401, "cv_session_invalid", "Invalid or expired webcam session") from None


class _TrackingLost(Exception):
    pass


async def _model(method, path, **kwargs):
    url, key = settings.yolo_api_url or "", settings.yolo_api_key
    if not url.startswith("https://") or not url.endswith("/infer") or not key:
        raise api_error(503, "cv_unavailable", "Remote inference is not configured")
    try:
        async with httpx.AsyncClient(timeout=45, follow_redirects=False) as client:
            response = await client.request(method, url[:-6] + path,
                headers={"Authorization": "Bearer " + key.get_secret_value(),
                         **kwargs.pop("headers", {})}, **kwargs)
        if response.status_code == 410 and path.endswith("/frames"):
            raise _TrackingLost
        if response.status_code == 409:
            raise api_error(409, "cv_session_expired", "Camera session ended; restart with a verified headcount")
        response.raise_for_status()
        return response.json() if response.content else None
    except (httpx.HTTPError, ValueError):
        raise api_error(503, "cv_inference_unavailable", "Remote inference is temporarily unavailable") from None


@router.get("/{room_code}/config")
def configuration(room_code: str, user: User = Depends(get_operator)):
    _authorize(room_code, user)
    return {"room_code": room_code, "inference": "Modal", "public": settings.cv_webcam_public,
        "max_frame_bytes": 2*1024*1024}


@router.post("/{room_code}/sessions", status_code=201)
async def start(room_code: str, payload: Start, user: User = Depends(get_operator), db: Session = Depends(get_db)):
    return await handle_start(room_code, payload, user, db, _model)


async def handle_start(room_code, payload, user, db, infer, gpu=None):
    _authorize(room_code, user)
    if payload.in_direction not in {"positive-to-negative", "negative-to-positive"}:
        raise api_error(422, "invalid_direction", "Invalid IN direction")
    room = db.scalar(select(Room).where(Room.code == room_code, Room.is_active.is_(True)))
    if room is None:
        raise api_error(404, "room_not_found", "Active room does not exist")
    identity = str(uuid4())
    room_id, user_id = room.id, user.user_id
    camera_id = f"web-{room_code}-{user_id}-{identity[:8]}"
    if payload.source == "video":
        camera_id = "video-" + camera_id
    db.rollback()  # release the connection before waiting for a cold container
    await infer("POST", "/webcam/sessions", json={"session_id": identity, "room_code": room_code,
        "room_id": room_id, "camera_id": camera_id, **payload.model_dump()})
    counting = OccupancyService.start_counting_session(db, room_id, payload.initial_count or 0, user_id)
    token = _sign(dict(gpu=gpu, identity=identity, room_code=room_code, room_id=room_id, user_id=user_id,
        options=payload.model_dump(exclude={"initial_count","in_direction"}), camera_id=camera_id, initial_count=payload.initial_count, in_direction=payload.in_direction,
        counting_session_id=counting.id, expires=int(time.time())+4*3600))
    return {"session": token, "room_code": room_code, "camera_id": camera_id}


def _active(db, claims):
    active = db.scalar(select(CountingSession).where(CountingSession.id == claims["counting_session_id"],
        CountingSession.room_id == claims["room_id"], CountingSession.ended_at.is_(None)))
    if active is None:
        raise api_error(409, "cv_session_replaced", "A newer counting session has replaced this camera")
    return active


def _checkpoint(claims, index):
    with get_session_factory()() as db:
        active = _active(db, claims)
        row = db.scalar(select(CVCountRecord).where(
            CVCountRecord.session_id == UUID(claims["identity"])
        ).order_by(CVCountRecord.frame_index.desc()).limit(1))
        seen = row.received_at if row else active.started_at
        if seen.tzinfo is None:
            seen = seen.replace(tzinfo=timezone.utc)
        if time.time() - seen.timestamp() > 600 or "in_direction" not in claims:
            raise api_error(409, "cv_session_expired", "Restart with a verified headcount")
        if row and (row.camera_id != claims["camera_id"] or row.room_code != claims["room_code"]
                    or row.room_id != claims["room_id"] or row.source_type != "webcam"):
            raise api_error(409, "cv_session_invalid", "Camera checkpoint mismatch")
        next_frame = row.frame_index + 1 if row else 0
        if index != next_frame and not (row and index == row.frame_index):
            raise api_error(409, "cv_frame_invalid", "Unexpected frame index")
        return dict(session_id=claims["identity"], room_code=claims["room_code"], room_id=claims["room_id"],
            camera_id=claims["camera_id"], **claims.get("options", {}), in_direction=claims["in_direction"],
            initial_count=row.initial_occupancy if row else claims["initial_count"],
            resume=dict(next_frame=next_frame, timestamp_ms=row.timestamp_ms if row else 0,
                in_count=(row.in_count or 0) if row else 0, out_count=(row.out_count or 0) if row else 0))


def _persist(claims, result):
    record = CVCountInput.model_validate(result["record"])
    if record.room_id != claims["room_code"] or str(record.session_id) != claims["identity"]:
        raise api_error(503, "cv_bad_response", "Remote room/session mismatch")
    with get_session_factory()() as db:
        _active(db, claims)
        for event in result["events"]:
            if event["room_id"] != claims["room_id"] or event["session_id"] != claims["identity"]:
                raise api_error(503, "cv_bad_response", "Remote event room/session mismatch")
            OccupancyService().receive_count_event(db, CountEventCreate.model_validate(event))
    CVCountService().save_many([record])
    return {"room_code": claims["room_code"], "frame_index": record.frame_index,
        "source": claims.get("options", {}).get("source", "webcam"),
        "record": result["record"], "fusion": result.get("fusion"),
        "crossings": result.get("crossings", []),
        "raw_out_count": result.get("raw_out_count", record.out_count),
        "pending_out_count": result.get("pending_out_count", 0),
        "rejected_out_count": result.get("rejected_out_count", 0),
        "visible_people": record.people_count, "in_count": record.in_count, "out_count": record.out_count,
        "estimated_occupancy": record.estimated_occupancy, "detections": result["detections"],
        "frame_width": result["frame_width"], "frame_height": result["frame_height"]}


@router.post("/{room_code}/frames")
async def frame(room_code: str, request: Request, frame_index: int,
    x_cv_session: str | None = Header(default=None), user: User = Depends(get_operator)):
    return await handle_frame(room_code, request, frame_index, x_cv_session, user, _model)


async def handle_frame(room_code, request, frame_index, x_cv_session, user, infer, gpu=None):
    _authorize(room_code, user)
    claims = _claims(x_cv_session, room_code, user)
    if claims.get("gpu") != gpu:
        raise api_error(409,"cv_gpu_changed","Phiên GPU đã thay đổi.")
    if frame_index < 0 or request.headers.get("Content-Type", "").split(";")[0] != "image/jpeg":
        raise api_error(422, "invalid_frame", "A JPEG frame with a nonnegative index is required")
    content = bytearray()
    async for chunk in request.stream():
        content.extend(chunk)
        if len(content) > 2*1024*1024:
            raise api_error(413, "frame_too_large", "Frame exceeds 2 MiB")
    from sqlalchemy.orm import object_session
    if isinstance(user, User) and (db := object_session(user)) is not None:
        db.rollback()
    path = f"/webcam/sessions/{claims['identity']}/frames"
    options = dict(params={"frame_index": frame_index}, content=bytes(content),
                   headers={"Content-Type": "image/jpeg"})
    recovered = False
    try:
        result = await infer("POST", path, **options)
    except _TrackingLost:
        checkpoint = await run_in_threadpool(_checkpoint, claims, frame_index)
        await infer("POST", "/webcam/sessions", json=checkpoint)
        if checkpoint["resume"]["next_frame"] > frame_index:
            # The previous response was lost after the DB commit.
            return {"frame_index": frame_index, "already_saved": True, "recovered": True}
        try:
            result = await infer("POST", path, **options)
        except _TrackingLost:
            raise api_error(503, "cv_inference_unavailable", "Tracking service restarting") from None
        recovered = True
    data = await run_in_threadpool(_persist, claims, result)
    return {**data, "recovered": recovered}


@router.post("/{room_code}/stop", status_code=204)
async def stop(room_code: str, x_cv_session: str | None = Header(default=None), user: User = Depends(get_operator)):
    return await handle_stop(room_code, x_cv_session, user, _model)


async def handle_stop(room_code, x_cv_session, user, infer, gpu=None):
    _authorize(room_code, user)
    claims = _claims(x_cv_session, room_code, user)
    if claims.get("gpu") != gpu:
        raise api_error(409,"cv_gpu_changed","Phiên GPU đã thay đổi.")
    def close_session():
        with get_session_factory()() as db:
            OccupancyService.end_counting_session(db, claims["room_id"], claims["counting_session_id"])

    await run_in_threadpool(close_session)
    await infer("DELETE", f"/webcam/sessions/{claims['identity']}")
    return Response(status_code=204)
