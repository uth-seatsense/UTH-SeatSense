"""
Tests for Occupancy API endpoints - SEAT-56
Tests GET /api/v1/occupancy/rooms/{room_id}/latest and GET /api/v1/occupancy/current
"""
import pytest
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import sys
from pathlib import Path

# Add parent directory to path
sys.path.insert(0, str(Path(__file__).parent.parent))

from main import app
from app.db.base import Base
from app.db.session import get_db
from app.models.booking import Booking
from app.models.campus import Campus
from app.models.room import Room
from app.models.cv_count_record import CVCountRecord
from app.models.counting_session import CountingSession
from app.models.user import User


# Test database setup
TEST_DATABASE_URL = "sqlite:///:memory:"
engine = create_engine(
    TEST_DATABASE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


client = TestClient(app)


@pytest.fixture(autouse=True)
def setup_database(monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, get_db, override_get_db)
    """Create tables and seed test data before each test"""
    # Drop all tables first to ensure clean state
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)

    db = TestingSessionLocal()

    # Create test campus
    cs1 = Campus(code="CS1", name="Cơ sở 1", is_active=True)
    db.add(cs1)
    db.commit()
    db.refresh(cs1)

    # Create test rooms
    room_with_data = Room(
        code="A101",
        name="Phòng A101",
        room_type="free_area",
        capacity=50,
        campus_id=cs1.campus_id,
        building="Cơ sở 1",
        status="active",
        is_active=True,
    )
    room_without_data = Room(
        code="A102",
        name="Phòng A102",
        room_type="free_area",
        capacity=40,
        campus_id=cs1.campus_id,
        building="Cơ sở 1",
        status="active",
        is_active=True,
    )
    db.add_all([room_with_data, room_without_data])
    db.commit()
    db.refresh(room_with_data)
    db.refresh(room_without_data)

    db.execute(text("ALTER TABLE rooms ADD COLUMN capacity_confirmed BOOLEAN NOT NULL DEFAULT FALSE"))
    db.execute(text("UPDATE rooms SET capacity_confirmed = TRUE"))
    db.add(User(user_id=1, email="staff@example.test", display_name="Staff", role="librarian"))
    db.flush()
    db.add(CountingSession(room_id=room_with_data.id, initial_count=25,
        started_by=1, started_at=datetime.now(timezone.utc) - timedelta(seconds=1)))

    # Create CV count record for room_with_data (webcam source)
    now = datetime.now(timezone.utc)
    cv_record = CVCountRecord(
        schema_version="1.0",
        session_id=uuid4(),
        camera_id="cam-01",
        room_code="A101",
        room_id=room_with_data.id,
        source_type="webcam",
        frame_index=100,
        timestamp_ms=10000.0,
        recorded_at=now,
        received_at=now,
        people_count=25,
        tracked_count=20,
        line_enabled=True,
        in_count=30,
        out_count=5,
        initial_occupancy=0,
        estimated_occupancy=25,
        occupancy_underflow=False,
    )
    db.add(cv_record)
    db.commit()

    yield {
        "room_with_data_id": room_with_data.id,
        "room_without_data_id": room_without_data.id,
    }

    Base.metadata.drop_all(bind=engine)
    db.close()


def test_get_latest_occupancy_success(setup_database):
    """Test GET /api/v1/occupancy/rooms/{room_id}/latest - with data"""
    room_id = setup_database["room_with_data_id"]
    response = client.get(f"/api/v1/occupancy/rooms/{room_id}/latest")

    assert response.status_code == 200
    data = response.json()

    # Check required fields
    assert data["room_id"] == room_id
    assert data["room_code"] == "A101"
    assert data["camera_id"] == "cam-01"
    assert data["source_type"] == "webcam"
    assert data["people_count"] == 25
    assert data["tracked_count"] == 20
    assert data["estimated_occupancy"] == 25
    assert data["occupancy_underflow"] is False
    assert "recorded_at" in data
    assert "received_at" in data
    assert "is_stale" in data


def test_get_latest_occupancy_without_session_returns_insufficient(setup_database):
    room_id = setup_database["room_without_data_id"]
    response = client.get(f"/api/v1/occupancy/rooms/{room_id}/latest")
    assert response.status_code == 200
    data = response.json()
    assert data["data_status"] == "insufficient"
    assert data["estimated_occupancy"] is None
    assert data["available_seats"] is None
    assert data["crowd_level"] is None


def test_get_latest_occupancy_room_not_found():
    """Test GET /api/v1/occupancy/rooms/999999/latest - room does not exist (404)"""
    response = client.get("/api/v1/occupancy/rooms/999999/latest")

    assert response.status_code == 404
    data = response.json()

    assert "error" in data
    assert data["error"]["code"] == "room_not_found"


def test_get_latest_occupancy_invalid_room_id():
    """Test GET /api/v1/occupancy/rooms/0/latest - invalid room_id (422)"""
    response = client.get("/api/v1/occupancy/rooms/0/latest")

    assert response.status_code == 422  # Validation error


def test_get_latest_occupancy_negative_room_id():
    """Test GET /api/v1/occupancy/rooms/-1/latest - negative room_id (422)"""
    response = client.get("/api/v1/occupancy/rooms/-1/latest")

    assert response.status_code == 422  # Validation error


def test_get_current_occupancy_aggregated():
    """Test GET /api/v1/occupancy/current - aggregated occupancy"""
    response = client.get("/api/v1/occupancy/current")

    assert response.status_code == 200
    data = response.json()
    assert data["current_count"] is None
    assert data["data_status"] == "insufficient"
    assert data["active_room_count"] == 1
    assert data["web_logged_in_count"] == 0


def test_get_latest_occupancy_is_stale_field(setup_database):
    """Test that is_stale field is present and boolean"""
    room_id = setup_database["room_with_data_id"]
    response = client.get(f"/api/v1/occupancy/rooms/{room_id}/latest")

    assert response.status_code == 200
    data = response.json()

    assert "is_stale" in data
    assert isinstance(data["is_stale"], bool)


def test_get_latest_occupancy_datetime_format(setup_database):
    """Test that datetime fields are in ISO 8601 format with Z suffix"""
    room_id = setup_database["room_with_data_id"]
    response = client.get(f"/api/v1/occupancy/rooms/{room_id}/latest")

    assert response.status_code == 200
    data = response.json()

    # Check datetime format
    assert data["recorded_at"].endswith("Z")
    assert data["received_at"].endswith("Z")

    # Should be parseable as ISO 8601
    datetime.fromisoformat(data["recorded_at"].replace("Z", "+00:00"))
    datetime.fromisoformat(data["received_at"].replace("Z", "+00:00"))


def test_topic_room_occupancy_tracks_active_booking_lifecycle(setup_database):
    db = TestingSessionLocal()
    try:
        cs1 = db.scalar(select(Campus).where(Campus.code == "CS1"))
        topic_room = Room(
            code="PCD1",
            name="Phòng Chuyên Đề 1",
            room_type="topic_room",
            capacity=12,
            campus_id=cs1.campus_id,
            building="Cơ sở 1",
            status="active",
            is_active=True,
        )
        db.add(topic_room)
        db.commit()
        db.refresh(topic_room)
        db.execute(text("UPDATE rooms SET capacity_confirmed = 1 WHERE id = :id"), {"id": topic_room.id})
        db.commit()
        topic_id = topic_room.id
    finally:
        db.close()

    # 1. No active booking -> available with 0 people
    res_empty = client.get("/api/v1/occupancy/rooms/status?campus=CS1")
    assert res_empty.status_code == 200
    pcd1 = next(r for r in res_empty.json()["rooms"] if r["room_code"] == "PCD1")
    assert pcd1["current_count"] == 0
    assert pcd1["available_seats"] == 12
    assert pcd1["booking_status"] == "available"
    assert pcd1["count_source"] == "booking"
    assert pcd1["occupancy_status"] == "fresh"

    # 2. Active booked (awaiting check-in) -> 0 people, 0 available seats
    now = datetime.now(timezone.utc)
    db = TestingSessionLocal()
    try:
        booking = Booking(
            user_id=1,
            room_id=topic_id,
            start_time=now - timedelta(minutes=3),
            checkin_deadline=now + timedelta(minutes=12),
            end_time=now + timedelta(minutes=57),
            participant_count=9,
            status="booked",
        )
        db.add(booking)
        db.commit()
        db.refresh(booking)
        booking_id = booking.booking_id
    finally:
        db.close()

    res_booked = client.get("/api/v1/occupancy/rooms/status?campus=CS1")
    pcd1_booked = next(r for r in res_booked.json()["rooms"] if r["room_code"] == "PCD1")
    assert pcd1_booked["current_count"] == 0
    assert pcd1_booked["available_seats"] == 0
    assert pcd1_booked["booking_status"] == "awaiting_checkin"

    # 3. Checked in -> participant_count people, in_use
    db = TestingSessionLocal()
    try:
        booking = db.get(Booking, booking_id)
        booking.status = "checked_in"
        booking.checkin_at = now
        db.commit()
    finally:
        db.close()

    res_checked_in = client.get("/api/v1/occupancy/rooms/status?campus=CS1")
    pcd1_in_use = next(r for r in res_checked_in.json()["rooms"] if r["room_code"] == "PCD1")
    assert pcd1_in_use["current_count"] == 9
    assert pcd1_in_use["available_seats"] == 0
    assert pcd1_in_use["booking_status"] == "in_use"
    assert pcd1_in_use["active_booking_ends_at"] is not None
