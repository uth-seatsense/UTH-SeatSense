import json
import time
from datetime import datetime, timezone
from uuid import uuid4
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.api.v1.endpoints import webcam
from app.db.session import get_db


@pytest.fixture
def context(monkeypatch):
    monkeypatch.setattr(webcam.settings, "cv_webcam_public", False)
    user = SimpleNamespace(user_id=1, email="operator@ut.edu.vn")
    monkeypatch.setattr(webcam.settings, "cv_webcam_assignments", json.dumps({user.email: list(webcam.ROOMS)}))
    monkeypatch.setattr(webcam.settings, "cv_ingest_api_key", SecretStr("s" * 48))
    model = AsyncMock(return_value={"session_id": "remote-session"})
    monkeypatch.setattr(webcam, "_model", model)
    db = Mock()
    db.scalar.return_value = SimpleNamespace(id=1)
    monkeypatch.setattr(webcam.OccupancyService, "start_counting_session", Mock(return_value=SimpleNamespace(id=7)))
    app = FastAPI()
    app.include_router(webcam.router, prefix="/api/v1/webcam")
    app.dependency_overrides[webcam.get_operator] = lambda: user
    app.dependency_overrides[get_db] = lambda: db
    return TestClient(app), app, user, model


def test_each_url_fixes_room_on_server(context):
    client, _, _, model = context
    for code in webcam.ROOMS:
        response = client.post(f"/api/v1/webcam/{code}/sessions", json={"initial_count": 1})
        assert response.status_code == 201
        assert response.json()["room_code"] == code
        assert model.call_args.kwargs["json"]["room_code"] == code


def test_unknown_room_and_unassigned_account_cannot_start(context, monkeypatch):
    client, _, _, model = context
    assert client.post("/api/v1/webcam/OTHER/sessions", json={"initial_count": 1}).status_code == 404
    monkeypatch.setattr(webcam.settings, "cv_webcam_assignments", "{}")
    assert client.post("/api/v1/webcam/B301A-L1/sessions", json={"initial_count": 1}).status_code == 403
    model.assert_not_called()


def test_login_is_required_before_accessing_camera_api(context):
    client, app, _, model = context
    def unauthorized():
        raise HTTPException(401, "Sign in")
    app.dependency_overrides[webcam.get_operator] = unauthorized
    assert client.get("/api/v1/webcam/B301A-L1/config").status_code == 401
    model.assert_not_called()


def test_session_cannot_be_moved_to_another_room_or_user(context):
    client, _, user, model = context
    token = webcam._sign(dict(identity="session", user_id=1, room_code="B301A-L1", expires=time.time()+300))
    headers = {"X-CV-Session": token, "Content-Type": "image/jpeg"}
    assert client.post("/api/v1/webcam/B301A-L2/frames?frame_index=0", headers=headers, content=b"jpeg").status_code == 401
    user.user_id = 2
    assert client.post("/api/v1/webcam/B301A-L1/frames?frame_index=0", headers=headers, content=b"jpeg").status_code == 401
    model.assert_not_called()


def test_tampered_or_expired_session_cannot_reach_model(context):
    client, _, _, model = context
    expired = webcam._sign(dict(identity="session", user_id=1, room_code="B301A-L1", expires=0))
    for token in ["forged", expired, expired[:-1]+"z"]:
        response = client.post("/api/v1/webcam/B301A-L1/frames?frame_index=0", content=b"jpeg",
            headers={"Content-Type": "image/jpeg", "X-CV-Session": token})
        assert response.status_code == 401
    model.assert_not_called()


def test_oversized_frames_are_rejected_before_forwarding(context):
    client, _, _, model = context
    token = webcam._sign(dict(identity="session", user_id=1, room_code="B301A-L1", expires=time.time()+300))
    response = client.post("/api/v1/webcam/B301A-L1/frames?frame_index=0", content=b"x"*(2*1024*1024+1),
        headers={"Content-Type": "image/jpeg", "X-CV-Session": token})
    assert response.status_code == 413
    model.assert_not_called()


def test_public_mode_uses_non_login_actor_without_bearer_token(context, monkeypatch):
    client, app, _, model = context
    monkeypatch.setattr(webcam.settings, "cv_webcam_public", True)
    monkeypatch.setattr(webcam.settings, "cv_webcam_public_actor_id", 99)
    actor = SimpleNamespace(user_id=99, email="camera@example.invalid", is_active=False)
    db = Mock()
    db.get.return_value = actor
    db.scalar.return_value = SimpleNamespace(id=1)
    app.dependency_overrides.pop(webcam.get_operator)
    app.dependency_overrides[get_db] = lambda: db
    for code in webcam.ROOMS:
        response = client.get(f"/api/v1/webcam/{code}/config")
        assert response.status_code == 200
        assert response.json()["public"] is True
        assert "key" not in response.text
    response = client.post("/api/v1/webcam/B301A-L1/sessions", json={"initial_count": 1})
    assert response.status_code == 201
    assert webcam.OccupancyService.start_counting_session.call_args.args[-1] == 99


def test_model_uuid_is_persisted_once_and_old_counting_sessions_are_rejected(monkeypatch):
    from sqlalchemy import create_engine, func, select
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool
    import app.models
    from app.db.base import Base
    from app.models.counting_session import CountingSession
    from app.models.cv_count_record import CVCountRecord
    from app.models.count_event import CountEvent
    from app.models.room import Room
    from app.models.user import User
    from app.services import cv_count_service

    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    monkeypatch.setattr(webcam, "get_session_factory", lambda: factory)
    monkeypatch.setattr(cv_count_service, "get_session_factory", lambda: factory)
    now = datetime.now(timezone.utc)
    with factory.begin() as db:
        db.add(User(user_id=1, email="actor@example.invalid", display_name="Camera", is_active=False))
        db.add(Room(id=1, code="B301A-L1", name="Room", capacity=60))
        db.add(CountingSession(id=1, room_id=1, initial_count=1, started_at=now, started_by=1))
    identity = str(uuid4())
    claims = dict(identity=identity, room_code="B301A-L1", room_id=1, counting_session_id=1)
    claims.update(camera_id="camera", initial_count=1, in_direction="negative-to-positive")
    assert webcam._checkpoint(claims, 0)["initial_count"] == 1
    result = dict(record=dict(session_id=identity, camera_id="camera", room_id="B301A-L1",
        source_type="webcam", frame_index=0, timestamp_ms=0, recorded_at=now.isoformat(),
        people_count=1, tracked_count=1, line_enabled=True, in_count=1, out_count=0,
        initial_occupancy=1, estimated_occupancy=2), events=[dict(event_id=str(uuid4()), session_id=identity,
            room_id=1, device_id="camera", direction="in", event_time=now.isoformat(), device_status="online")],
        detections=[], frame_width=640, frame_height=480)
    assert webcam._persist(claims, result)["estimated_occupancy"] == 2
    assert webcam._persist(claims, result)["frame_index"] == 0
    checkpoint = webcam._checkpoint(claims, 1)
    assert checkpoint["resume"] == dict(next_frame=1, timestamp_ms=0, in_count=1, out_count=0)
    assert webcam._checkpoint(claims, 0) == checkpoint
    with pytest.raises(HTTPException):
        webcam._checkpoint(claims, 2)
    with factory.begin() as db:
        assert db.scalar(select(func.count()).select_from(CVCountRecord)) == 1
        assert db.scalar(select(func.count()).select_from(CountEvent)) == 1
        db.get(CountingSession, 1).ended_at = now
    with pytest.raises(HTTPException) as error:
        webcam._persist(claims, result)
    assert error.value.status_code == 409
    with pytest.raises(HTTPException):
        webcam._checkpoint(claims, 1)
    engine.dispose()


def test_lost_tracker_retries_same_frame_once(context, monkeypatch):
    client, _, _, model = context
    base = "/api/v1/webcam/B301A-L1"
    token = client.post(base + "/sessions", json={"initial_count": 2}).json()["session"]
    headers = {"X-CV-Session": token, "Content-Type": "image/jpeg"}
    checkpoint = {"resume": {"next_frame": 5}}
    monkeypatch.setattr(webcam, "_checkpoint", Mock(return_value=checkpoint))
    monkeypatch.setattr(webcam, "_persist", Mock(return_value={"frame_index": 5}))
    model.side_effect = [webcam._TrackingLost(), {}, {}]
    response = client.post(base + "/frames?frame_index=5", headers=headers, content=b"jpeg")
    assert response.json() == {"frame_index": 5, "recovered": True}
    assert model.call_args_list[-1] == model.call_args_list[-3]
    assert model.call_args_list[-2].kwargs["json"] == checkpoint
    assert webcam.OccupancyService.start_counting_session.call_count == 1
    model.side_effect = [webcam._TrackingLost(), {}]
    assert client.post(base + "/frames?frame_index=4", headers=headers, content=b"jpeg").json()["already_saved"]
    webcam._persist.assert_called_once()


def test_signed_video_source_and_preset(context):
    client, _, user, model = context
    for room in webcam.ROOMS:
        base = f"/api/v1/webcam/{room}/sessions"
        options = dict(source="video", d01_floor=True, confidence=.31, line=[0, 0, 1, 1])
        response = client.post(base, json=options)
        assert response.status_code == 201
        claims = webcam._claims(response.json()["session"], room, user)
        assert claims["options"] == dict(options, d05=False)
        assert claims["camera_id"].startswith("video-web-")
        assert model.call_args.kwargs["json"]["source"] == "video"
        assert client.post(base, json=dict(options, line=[0, 0, 0, 0])).status_code == 422
