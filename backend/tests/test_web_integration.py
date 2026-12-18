"""Exercise the web contract against a real SQL database and HTTP routes."""
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models
from app.api import auth
from app.api.deps import get_db
from app.api.v1.endpoints import checkin
from app.core.config import Settings
from app.db.base import Base
from app.models.booking import Booking
from app.models.campus import Campus
from app.models.room import Room
from app.models.user import User
from main import app


@pytest.fixture
def web(monkeypatch):
    engine = create_engine(
        "sqlite+pysqlite://", connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    config = Settings(
        allowed_email_domains="ut.edu.vn",
        otp_hash_secret=SecretStr("web-integration-test-secret-32-characters"),
        smtp_host="smtp.test", smtp_from_email="test@ut.edu.vn",
        smtp_starttls=False,
    )
    inbox = {}

    def database():
        with factory() as db:
            yield db

    def mailer(_settings, email, otp, display_name):
        inbox[email] = otp

    app.dependency_overrides[get_db] = database
    app.dependency_overrides[auth.get_settings] = lambda: config
    monkeypatch.setattr(auth, "send_otp_email", mailer)
    monkeypatch.setenv("CHECKIN_QR_SECRET", "web-qr-secret-at-least-32-characters")
    with factory() as db:
        campus = Campus(code="CS1", name="Campus 1")
        db.add(campus)
        db.flush()
        db.add(Room(id=1, code="PCD1", name="Topic room", room_type="topic_room",
                    capacity=12, campus_id=campus.campus_id))
        db.commit()
    client = TestClient(app)

    def login(email):
        response = client.post("/api/v1/auth/register", json={"email": email})
        assert response.status_code == 202
        response = client.post("/api/v1/auth/login", json={"email": email, "otp": inbox[email]})
        assert response.status_code == 200
        return {"Authorization": f"Bearer {response.json()['access_token']}"}

    try:
        yield client, factory, login
    finally:
        app.dependency_overrides.clear()
        client.close()
        engine.dispose()


def test_full_student_journey(web, monkeypatch):
    client, factory, login = web
    headers = login("2151010245@ut.edu.vn")
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 200
    updated = client.patch("/api/v1/auth/me", headers=headers, json={
        "display_name": "  Nguyen Van An  ", "student_code": "2151010245",
    })
    assert updated.status_code == 200
    assert updated.json()["display_name"] == "Nguyen Van An"
    assert updated.json()["student_code"] == "2151010245"
    assert client.patch("/api/v1/auth/me", headers=headers, json={
        "display_name": "An", "role": "librarian",
    }).status_code == 422
    assert client.patch("/api/v1/auth/me", headers=headers, json={
        "display_name": "   ",
    }).status_code == 422
    preferences = {"reminder": True, "release": False}
    assert client.patch("/api/v1/auth/me/preferences", headers=headers,
                        json=preferences).json() == preferences
    assert client.get("/api/v1/auth/me/preferences", headers=headers).json() == preferences

    start = datetime.now(timezone.utc) + timedelta(minutes=2)
    response = client.post("/api/v1/bookings", headers=headers, json={
        "room_id": 1, "starts_at": start.isoformat(),
        "ends_at": (start + timedelta(hours=1)).isoformat(),
        "participant_count": 7, "student_code": "2151010245", "purpose": "group",
    })
    assert response.status_code == 201, response.text
    booking_id = response.json()["id"]
    dashboard = client.get("/api/v1/dashboard/me", headers=headers).json()
    assert dashboard["total_bookings"] == 1
    assert dashboard["upcoming"][0]["id"] == booking_id
    assert dashboard["notifications"][0]["booking_id"] == booking_id
    assert dashboard["attendance_rate"] is None

    token = client.post(f"/api/v1/bookings/{booking_id}/check-in-token", headers=headers)
    assert token.status_code == 201
    original_service = checkin.CheckInService

    class ClockedCheckInService(original_service):
        def check_in(self, *args, **kwargs):
            return super().check_in(*args, **kwargs, now=start + timedelta(seconds=10))

    monkeypatch.setattr(checkin, "CheckInService", ClockedCheckInService)
    response = client.post("/api/v1/check-in", headers=headers, json={
        "booking_id": booking_id, "qr_token": token.json()["qr_token"],
    })
    assert response.status_code == 200, response.text
    assert client.get("/api/v1/bookings", headers=headers).json()["items"][0]["status"] == "checked_in"
    assert client.get("/api/v1/dashboard/me", headers=headers).json()["attendance_rate"] == 100
    with factory() as db:
        user = db.scalar(select(User).where(User.email == "2151010245@ut.edu.vn"))
        assert user.display_name == "Nguyen Van An"
        assert user.notify_release is False
    assert client.post("/api/v1/auth/logout", headers=headers).status_code == 204
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401


def test_profile_and_dashboard_are_scoped_to_current_user(web):
    client, factory, login = web
    first = login("first@ut.edu.vn")
    second = login("second@ut.edu.vn")
    client.patch("/api/v1/auth/me", headers=first, json={"display_name": "First"})
    with factory() as db:
        user = db.scalar(select(User).where(User.email == "first@ut.edu.vn"))
        now = datetime.now(timezone.utc)
        db.add(Booking(user_id=user.user_id, room_id=1, participant_count=2,
                       start_time=now - timedelta(hours=2), end_time=now - timedelta(hours=1),
                       status="no_show", no_show_at=now, updated_at=now))
        db.commit()
    own = client.get("/api/v1/dashboard/me", headers=first).json()
    assert own["no_shows"] == 1
    assert len(own["notifications"]) == 1
    other = client.get("/api/v1/dashboard/me", headers=second).json()
    assert other["total_bookings"] == 0
    assert other["notifications"] == []
    assert client.get("/api/v1/auth/me/preferences").status_code == 401
    assert client.get("/api/v1/dashboard/me").status_code == 401
    assert client.get("/api/v1/auth/me", headers=second).json()["display_name"] != "First"
    client.patch("/api/v1/auth/me/preferences", headers=first,
                 json={"reminder": False, "release": False})
    assert client.get("/api/v1/dashboard/me", headers=first).json()["notifications"] == []
