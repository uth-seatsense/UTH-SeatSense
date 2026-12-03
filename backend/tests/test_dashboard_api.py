from datetime import datetime, timedelta, timezone
from hashlib import sha256
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.base import Base
from app.db.session import get_db
from app.models.auth_session import AuthSession
from app.models.campus import Campus
from app.models.room import Room
from app.models.occupancy_record import OccupancyRecord
from app.models.user import User
from main import app


def test_dashboard_and_history_access_and_empty_range():
    engine = create_engine("sqlite+pysqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine, expire_on_commit=False)
    now = datetime.now(timezone.utc)
    with factory.begin() as db:
        db.execute(text("ALTER TABLE rooms ADD COLUMN capacity_confirmed BOOLEAN NOT NULL DEFAULT FALSE"))
        db.add_all([
            Campus(campus_id=1, code="CS1", name="Campus 1"),
            User(user_id=1, email="lib@example.test", display_name="Librarian", role="librarian", is_active=True),
            User(user_id=2, email="student@example.test", display_name="Student", role="student", is_active=True),
        ])
        db.flush()
        db.add(Room(id=1, code="R1", name="Room", room_type="topic_room", capacity=20, campus_id=1, status="active", is_active=True))
        db.add_all([
            OccupancyRecord(observation_id=uuid4(), room_id=1, current_count=4,
                            available_seats=16, recorded_at=datetime(2026, 12, 1, 0, 5, tzinfo=timezone.utc)),
            OccupancyRecord(observation_id=uuid4(), room_id=1, current_count=7,
                            available_seats=13, recorded_at=datetime(2026, 12, 1, 0, 10, tzinfo=timezone.utc)),
            OccupancyRecord(observation_id=uuid4(), room_id=1, current_count=9,
                            available_seats=11, recorded_at=datetime(2026, 12, 1, 0, 20, tzinfo=timezone.utc)),
        ])
        for user_id, token in ((1, "librarian"), (2, "student")):
            db.add(AuthSession(user_id=user_id, token_hash=sha256(token.encode()).hexdigest(), created_at=now, expires_at=now + timedelta(hours=1)))
    def override_db():
        with factory() as db:
            yield db
    test_app = FastAPI(exception_handlers=app.exception_handlers.copy())
    from app.api.v1.router import api_router
    test_app.include_router(api_router, prefix="/api/v1")
    test_app.dependency_overrides[get_db] = override_db
    try:
        with TestClient(test_app) as client:
            no_auth = client.get("/api/v1/dashboard/summary")
            assert no_auth.status_code == 401
            student = client.get("/api/v1/dashboard/summary", headers={"Authorization": "Bearer student"})
            assert student.status_code == 403
            headers = {"Authorization": "Bearer librarian"}
            summary = client.get("/api/v1/dashboard/summary?from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z&campus_code=CS1", headers=headers)
            assert summary.status_code == 200, summary.text
            assert summary.json()["booking_count"] == 0
            assert summary.json()["current_people"] == 0
            history = client.get("/api/v1/rooms/1/occupancy/history?start_time=2026-12-01T00:00:00Z&end_time=2026-12-02T00:00:00Z&interval=15", headers=headers)
            assert history.status_code == 200, history.text
            assert history.json()["total"] == 2
            assert [point["current_count"] for point in history.json()["records"]] == [7, 9]
            empty_history = client.get("/api/v1/rooms/1/occupancy/history?start_time=2026-11-30T00:00:00Z&end_time=2026-12-01T00:00:00Z", headers=headers)
            assert empty_history.status_code == 200
            assert empty_history.json()["records"] == []
            assert empty_history.json()["total"] == 0
            invalid_range = client.get("/api/v1/rooms/1/occupancy/history?start_time=2026-12-02T00:00:00Z&end_time=2026-12-01T00:00:00Z", headers=headers)
            assert invalid_range.status_code == 422
    finally:
        test_app.dependency_overrides.clear()
        engine.dispose()
