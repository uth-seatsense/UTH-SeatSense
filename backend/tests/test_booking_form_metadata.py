from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.deps import get_current_user, get_db
from app.db.base import Base
from app.models.booking import Booking
from app.models.campus import Campus
from app.models.room import Room
from app.models.user import User
from main import app


@pytest.fixture
def booking_api(monkeypatch):
    monkeypatch.setenv("CHECKIN_QR_SECRET", "test-booking-metadata-qr-secret-at-least-32-bytes")
    engine = create_engine("sqlite+pysqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine, expire_on_commit=False)
    with sessions() as db:
        user = User(user_id=1, email="2151050089@ut.edu.vn", display_name="Student", password_hash="unused", role="student", is_active=True)
        campus = Campus(code="CS1", name="Campus 1")
        db.add_all([user, campus])
        db.flush()
        db.add(Room(id=1, code="T1", name="Topic 1", room_type="topic_room", capacity=12, campus_id=campus.campus_id))
        db.commit()
    def override_db():
        with sessions() as db:
            yield db
    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = lambda: user
    start = (datetime.now(timezone.utc) + timedelta(days=2)).replace(hour=8, minute=0, second=0, microsecond=0)
    payload = {"room_id": 1, "starts_at": start.isoformat(), "ends_at": (start + timedelta(hours=1)).isoformat(), "participant_count": 2, "student_code": "00123456789", "purpose": "research"}
    try:
        with TestClient(app) as client:
            yield client, sessions, payload
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


def test_form_metadata_round_trip_and_qr_cancellation(booking_api):
    client, sessions, payload = booking_api
    response = client.post("/api/v1/bookings", json=payload)
    assert response.status_code == 201, response.text
    item = response.json()
    assert item["student_code"] == "00123456789"
    assert item["purpose"] == "research"
    booking_id = item["id"]
    assert item["user_id"] == 1
    with sessions() as db:
        stored = db.scalar(select(Booking).where(Booking.booking_id == booking_id))
        assert stored.student_code == payload["student_code"]
        assert stored.purpose == payload["purpose"]
    assert client.get(f"/api/v1/bookings/{booking_id}").json()["student_code"] == payload["student_code"]
    assert client.get("/api/v1/bookings").json()["items"][0]["purpose"] == "research"
    token = client.post(f"/api/v1/bookings/{booking_id}/check-in-token")
    assert token.status_code == 201, token.text
    assert token.json()["qr_token"]
    assert client.delete(f"/api/v1/bookings/{booking_id}").status_code == 204
    assert client.get(f"/api/v1/bookings/{booking_id}").json()["status"] == "cancelled"
    assert client.post(f"/api/v1/bookings/{booking_id}/check-in-token").status_code == 409


@pytest.mark.parametrize("code", ["", "abc", "123-456", "12 34", "123\n", "\uff11\uff12\uff13"])
def test_rejects_non_numeric_student_codes(booking_api, code):
    client, _sessions, payload = booking_api
    assert client.post("/api/v1/bookings", json={**payload, "student_code": code}).status_code == 422


def test_legacy_booking_clients_remain_compatible(booking_api):
    client, _sessions, payload = booking_api
    payload.pop("student_code")
    payload.pop("purpose")
    response = client.post("/api/v1/bookings", json=payload)
    assert response.status_code == 201
    assert response.json()["student_code"] is None
    assert response.json()["purpose"] is None


def test_rejects_unknown_purpose(booking_api):
    client, _sessions, payload = booking_api
    assert client.post("/api/v1/bookings", json={**payload, "purpose": "unknown"}).status_code == 422
