from collections.abc import Generator
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

import app.models
from app.api.deps import get_current_user, get_db
from app.api.v1.endpoints import bookings, checkin
from app.core.config import Settings
from app.db.base import Base
from app.models.booking import Booking
from app.models.check_in import CheckIn
from app.models.checkin_token import CheckInToken
from app.models.room import Room
from app.models.user import User
from app.services import checkin_service
from main import app


@pytest.fixture
def checkin_api(monkeypatch: pytest.MonkeyPatch) -> Generator:
    engine = create_engine(
        "sqlite+pysqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine, expire_on_commit=False)
    start = datetime(2030, 1, 1, 10, tzinfo=timezone.utc)
    clock = {"now": start + timedelta(minutes=5)}

    class FrozenDateTime:
        @staticmethod
        def now(_tz=None):
            return clock["now"]

    monkeypatch.setattr(checkin_service, "datetime", FrozenDateTime)
    monkeypatch.setenv("CHECKIN_QR_SECRET", "test-checkin-secret-at-least-32-bytes")
    settings = Settings(checkin_grace_minutes=15)
    monkeypatch.setattr(bookings, "settings", settings)
    monkeypatch.setattr(checkin, "settings", settings)

    user = User(user_id=1, display_name="Test", email="test@uth.edu.vn")
    with sessions() as db:
        db.add(user)
        db.flush()
        db.add(Room(id=1, code="T201", name="Phòng thử", capacity=6))
        db.flush()
        db.add(Booking(user_id=1, room_id=1, start_time=start, end_time=start + timedelta(hours=1)))
        db.commit()

    def override_db() -> Generator[Session, None, None]:
        with sessions() as db:
            yield db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        with TestClient(app) as client:
            yield client, sessions, clock
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


def _issue_qr(client: TestClient) -> str:
    response = client.post("/api/v1/bookings/1/check-in-token")
    assert response.status_code == 201
    return response.json()["qr_token"]


def test_valid_qr_records_checkin_and_changes_booking(checkin_api) -> None:
    client, sessions, _clock = checkin_api
    qr_token = _issue_qr(client)
    response = client.post("/api/v1/check-in", json={"booking_id": 1, "qr_token": qr_token})

    assert response.status_code == 200
    assert response.json()["status"] == "checked_in"
    with sessions() as db:
        assert db.scalar(select(CheckIn).where(CheckIn.booking_id == 1)) is not None
        assert db.get(Booking, 1).status == "checked_in"


def test_issued_qr_includes_a_hashed_five_character_fallback(checkin_api) -> None:
    client, sessions, clock = checkin_api
    response = client.post("/api/v1/bookings/1/check-in-token")

    assert response.status_code == 201
    body = response.json()
    assert len(body["fallback_code"]) == 5
    assert all(char in checkin_service.FALLBACK_CODE_ALPHABET for char in body["fallback_code"])
    assert datetime.fromisoformat(body["fallback_code_expires_at"]) == (
        clock["now"] + timedelta(minutes=5)
    )
    with sessions() as db:
        token = db.scalar(select(CheckInToken).where(CheckInToken.booking_id == 1))
        assert token.fallback_code_hash != body["fallback_code"]
        assert token.fallback_attempts == 0


def test_fallback_expiry_never_exceeds_the_qr_checkin_window(checkin_api) -> None:
    client, _sessions, clock = checkin_api
    clock["now"] = datetime(2030, 1, 1, 10, 14, tzinfo=timezone.utc)

    response = client.post("/api/v1/bookings/1/check-in-token")

    assert response.status_code == 201
    assert datetime.fromisoformat(response.json()["fallback_code_expires_at"]) == (
        datetime(2030, 1, 1, 10, 15, tzinfo=timezone.utc)
    )


def test_fallback_code_is_not_issued_before_the_checkin_window(checkin_api) -> None:
    client, _sessions, clock = checkin_api
    clock["now"] = datetime(2030, 1, 1, 9, 59, tzinfo=timezone.utc)

    response = client.post("/api/v1/bookings/1/check-in-token")

    assert response.status_code == 201
    assert response.json()["fallback_code"] is None
    assert response.json()["fallback_code_expires_at"] is None


def test_fallback_code_can_be_issued_only_during_the_checkin_window(checkin_api) -> None:
    client, _sessions, clock = checkin_api
    clock["now"] = datetime(2030, 1, 1, 9, 59, tzinfo=timezone.utc)
    assert client.post("/api/v1/bookings/1/check-in-token").status_code == 201

    response = client.post("/api/v1/bookings/1/check-in-code")

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "checkin_window_not_open"


def test_invalid_or_tampered_qr_is_rejected(checkin_api) -> None:
    client, _sessions, _clock = checkin_api
    qr_token = _issue_qr(client)
    replacement = "1" if qr_token[-1] != "1" else "2"
    response = client.post(
        "/api/v1/check-in",
        json={"booking_id": 1, "qr_token": qr_token[:-1] + replacement},
    )

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "invalid_qr_token"


def test_checkin_before_start_is_rejected(checkin_api) -> None:
    client, _sessions, clock = checkin_api
    qr_token = _issue_qr(client)
    clock["now"] = datetime(2030, 1, 1, 9, 59, 59, tzinfo=timezone.utc)
    response = client.post("/api/v1/check-in", json={"booking_id": 1, "qr_token": qr_token})

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "checkin_window_not_open"


def test_checkin_after_grace_period_is_rejected(checkin_api) -> None:
    client, _sessions, clock = checkin_api
    qr_token = _issue_qr(client)
    clock["now"] = datetime(2030, 1, 1, 10, 15, tzinfo=timezone.utc)
    response = client.post("/api/v1/check-in", json={"booking_id": 1, "qr_token": qr_token})

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "checkin_window_closed"


def test_qr_can_only_be_used_once(checkin_api) -> None:
    client, _sessions, _clock = checkin_api
    qr_token = _issue_qr(client)
    payload = {"booking_id": 1, "qr_token": qr_token}
    assert client.post("/api/v1/check-in", json=payload).status_code == 200
    response = client.post("/api/v1/check-in", json=payload)

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "booking_not_active"
