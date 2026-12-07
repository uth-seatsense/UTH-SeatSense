from datetime import datetime, time, timedelta, timezone
import os
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.deps import get_current_user
from app.core.config import Settings
from app.db.base import Base
from app.db.session import get_db
from app.models.booking import Booking
from app.models.room import Room
from app.models.user import User
from app.schemas.booking import BookingCreate
from app.services.booking_service import BookingService
from main import app


@pytest.fixture(params=["sqlite", "postgresql"])
def context(request):
    schema = None
    if request.param == "postgresql":
        database_url = os.getenv("SEAT84_TEST_DATABASE_URL")
        if not database_url:
            pytest.skip("Set SEAT84_TEST_DATABASE_URL to a disposable seat84_verify database")
        schema = f"seat84_{uuid4().hex}"
        engine = create_engine(
            database_url,
            connect_args={"options": f"-csearch_path={schema},public"},
        )
        if engine.url.database != "seat84_verify":
            engine.dispose()
            pytest.fail("SEAT84_TEST_DATABASE_URL must target disposable seat84_verify")
        with engine.begin() as connection:
            connection.exec_driver_sql(
                "CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public"
            )
            connection.exec_driver_sql(f'CREATE SCHEMA "{schema}"')
        engine = engine.execution_options(schema_translate_map={None: schema})
    else:
        engine = create_engine(
            "sqlite+pysqlite://", connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
    Base.metadata.create_all(engine)
    if request.param == "postgresql":
        migration = (
            Path(__file__).resolve().parents[2] / "database/init/04_booking.sql"
        ).read_text(encoding="utf-8")
        with engine.begin() as connection:
            connection.exec_driver_sql(
                migration.replace("BEGIN;", "").replace("COMMIT;", "")
            )
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    with factory() as db:
        user = User(email="seat84@example.edu", display_name="Student",
                    password_hash="x", role="student", is_active=True)
        db.add(user)
        db.add(User(user_id=2, email="other84@example.edu", display_name="Other",
                    password_hash="x", role="student", is_active=True))
        db.add_all([
            Room(id=1, code="T1", name="Topic", room_type="topic_room", capacity=12),
            Room(id=2, code="F1", name="Free", room_type="free_area", capacity=30),
            Room(id=3, code="T2", name="Other", room_type="topic_room", capacity=12),
        ])
        db.commit()
        user_id = user.user_id

    def override_db():
        with factory() as db:
            yield db

    saved_overrides = app.dependency_overrides.copy()
    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = lambda: User(
        user_id=user_id, email="seat84@example.edu", role="student", is_active=True
    )
    day = (datetime.now(timezone.utc) + timedelta(days=2)).date()
    start = datetime.combine(day, time(10), tzinfo=timezone.utc)
    client = TestClient(app)
    try:
        yield client, factory, user_id, start
    finally:
        client.close()
        app.dependency_overrides.clear()
        app.dependency_overrides.update(saved_overrides)
        Base.metadata.drop_all(engine)
        if schema is not None:
            with engine.begin() as connection:
                connection.exec_driver_sql(f'DROP SCHEMA "{schema}"')
        engine.dispose()


def get_busy(context, *, room_id=1, day=None):
    client, _, _, start = context
    return client.get(
        f"/api/v1/rooms/{room_id}/availability",
        params={"date": str(day or start.date())},
    )


def seed(context, start, end, *, status="booked", room_id=1):
    _, factory, _, _ = context
    with factory() as db:
        db.add(Booking(user_id=2, room_id=room_id, start_time=start,
                       end_time=end, status=status, participant_count=2))
        db.commit()


def parse(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def test_empty_room(context):
    response = get_busy(context)
    assert response.status_code == 200
    assert response.json() == {
        "room_id": 1, "date": str(context[3].date()), "busy_slots": [],
    }


@pytest.mark.parametrize("status", ["booked", "checked_in"])
def test_active_booking_includes_buffer(context, status):
    start = context[3]
    seed(context, start, start + timedelta(hours=1), status=status)
    response = get_busy(context)
    assert response.status_code == 200
    slots = response.json()["busy_slots"]
    assert len(slots) == 1
    assert parse(slots[0]["starts_at"]) == start - timedelta(minutes=15)
    assert parse(slots[0]["ends_at"]) == start + timedelta(minutes=75)


@pytest.mark.parametrize("status", ["cancelled", "completed", "no_show"])
def test_inactive_booking_does_not_block(context, status):
    start = context[3]
    seed(context, start, start + timedelta(hours=1), status=status)
    assert get_busy(context).json()["busy_slots"] == []


def test_other_room_does_not_block(context):
    start = context[3]
    seed(context, start, start + timedelta(hours=1), room_id=3)
    assert get_busy(context).json()["busy_slots"] == []


@pytest.mark.parametrize("offset", [-1, 8])
def test_invalid_date_range(context, offset):
    day = datetime.now(timezone.utc).date() + timedelta(days=offset)
    response = get_busy(context, day=day)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == (
        "invalid_booking_date" if offset < 0 else "booking_advance_limit"
    )


@pytest.mark.parametrize("offset", [0, 7])
def test_date_boundaries(context, offset):
    day = datetime.now(timezone.utc).date() + timedelta(days=offset)
    assert get_busy(context, day=day).status_code == 200


@pytest.mark.parametrize("room_id,code,status", [
    (2, "room_not_bookable", 422), (999, "room_not_found", 404),
])
def test_room_errors(context, room_id, code, status):
    response = get_busy(context, room_id=room_id)
    assert response.status_code == status
    assert response.json()["error"]["code"] == code


def test_invalid_query(context):
    client = context[0]
    for query in ("", "?date=bad", "?date=2026-02-30"):
        assert client.get(f"/api/v1/rooms/1/availability{query}").status_code == 422
    assert get_busy(context, room_id=0).status_code == 422


def test_cross_day_buffers_and_merge(context):
    midnight = context[3].replace(hour=0)
    seed(context, midnight - timedelta(hours=1), midnight - timedelta(minutes=5))
    seed(context, midnight + timedelta(minutes=20), midnight + timedelta(hours=1))
    seed(context, midnight + timedelta(days=1, minutes=5),
         midnight + timedelta(days=1, hours=1))
    slots = get_busy(context).json()["busy_slots"]
    assert len(slots) == 2
    assert parse(slots[0]["starts_at"]) == midnight
    assert parse(slots[0]["ends_at"]) == midnight + timedelta(minutes=75)
    assert parse(slots[1]["starts_at"]) == midnight + timedelta(hours=23, minutes=50)
    assert parse(slots[1]["ends_at"]) == midnight + timedelta(days=1)


def test_create_cancel_roundtrip(context):
    client, _, _, start = context
    payload = {"room_id": 1, "starts_at": start.isoformat(),
               "ends_at": (start + timedelta(hours=1)).isoformat(),
               "participant_count": 7}
    created = client.post("/api/v1/bookings", json=payload)
    assert created.status_code == 201, created.text
    assert len(get_busy(context).json()["busy_slots"]) == 1
    assert client.delete(f"/api/v1/bookings/{created.json()['id']}").status_code == 204
    assert get_busy(context).json()["busy_slots"] == []


@pytest.mark.parametrize("minutes,expected", [(74, 409), (75, 201)])
def test_post_agrees_with_buffer_boundary(context, minutes, expected):
    client, _, _, start = context
    seed(context, start, start + timedelta(hours=1))
    busy_end = parse(get_busy(context).json()["busy_slots"][0]["ends_at"])
    candidate = start + timedelta(minutes=minutes)
    assert (candidate >= busy_end) == (expected == 201)
    response = client.post("/api/v1/bookings", json={
        "room_id": 1, "starts_at": candidate.isoformat(),
        "ends_at": (candidate + timedelta(minutes=30)).isoformat(),
        "participant_count": 7,
    })
    assert response.status_code == expected, response.text
    if expected == 409:
        assert response.json()["error"]["code"] == "booking_conflict"


@pytest.mark.parametrize("minutes,expected", [(15, 201), (14, 409)])
def test_post_agrees_before_busy_start(context, minutes, expected):
    client, _, _, start = context
    seed(context, start, start + timedelta(hours=1))
    busy_start = parse(get_busy(context).json()["busy_slots"][0]["starts_at"])
    candidate_end = start - timedelta(minutes=minutes)
    assert (candidate_end <= busy_start) == (expected == 201)
    response = client.post("/api/v1/bookings", json={
        "room_id": 1,
        "starts_at": (candidate_end - timedelta(minutes=30)).isoformat(),
        "ends_at": candidate_end.isoformat(), "participant_count": 7,
    })
    assert response.status_code == expected, response.text


@pytest.mark.parametrize("room_type", ["reading_room", "group_study_room"])
def test_legacy_room_types(context, room_type):
    with context[1]() as db:
        db.get(Room, 1).room_type = room_type
        db.commit()
    assert get_busy(context).status_code == (
        200 if room_type == "group_study_room" else 422
    )


@pytest.mark.parametrize("attribute,value", [
    ("is_active", False), ("status", "maintenance"),
])
def test_inactive_room(context, attribute, value):
    with context[1]() as db:
        setattr(db.get(Room, 1), attribute, value)
        db.commit()
    response = get_busy(context)
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "room_not_found"


def test_named_gap_setting_and_expired_no_show(context):
    _, factory, _, start = context
    seed(context, start, start + timedelta(hours=1))
    service = BookingService(Settings(booking_gap_minutes=20))
    with factory() as db:
        slots = service.occupied_intervals(
            db, room_id=1, day=start.date(), now=start - timedelta(hours=1)
        )
        assert slots[0].starts_at == start - timedelta(minutes=20)
        assert slots[0].ends_at == start + timedelta(minutes=80)
        assert service.occupied_intervals(
            db, room_id=1, day=start.date(), now=start + timedelta(minutes=15)
        ) == []
        assert db.query(Booking).one().status == "booked"


def test_expired_no_show_can_be_rebooked_after_empty_availability(context):
    _, factory, user_id, start = context
    seed(context, start, start + timedelta(hours=2))
    current_time = start + timedelta(minutes=15)
    service = BookingService(Settings())
    with factory() as db:
        assert service.occupied_intervals(
            db, room_id=1, day=start.date(), now=current_time
        ) == []
        assert db.query(Booking).one().status == "booked"
        booking = service.create(
            db, user_id=user_id, now=current_time,
            request=BookingCreate(
                room_id=1, starts_at=start + timedelta(minutes=20),
                ends_at=start + timedelta(minutes=50), participant_count=7,
            ),
        )
        assert booking.status == "booked"
        assert db.query(Booking).filter(Booking.status == "no_show").count() == 1


def test_checked_in_booking_keeps_blocking_after_grace_deadline(context):
    _, factory, _, start = context
    seed(context, start, start + timedelta(hours=2), status="checked_in")
    with factory() as db:
        slots = BookingService(Settings()).occupied_intervals(
            db, room_id=1, day=start.date(), now=start + timedelta(minutes=15)
        )
        assert len(slots) == 1
        assert slots[0].ends_at == start + timedelta(hours=2, minutes=15)


def test_openapi_matches_error_envelope(context):
    response = context[0].get("/openapi.json")
    assert response.status_code == 200
    operation = response.json()["paths"][
        "/api/v1/rooms/{room_id}/availability"
    ]["get"]
    for status in ("404", "422", "503"):
        assert operation["responses"][status]["content"]["application/json"][
            "schema"
        ]["$ref"].endswith("/ErrorEnvelope")
    assert response.json()["components"]["schemas"]["RoomAvailabilityRead"][
        "properties"
    ]["busy_slots"]["maxItems"] == 100


@pytest.mark.parametrize("count", [100, 101])
def test_response_limit_does_not_silently_hide_bookings(context, count):
    _, factory, user_id, start = context
    with factory() as db:
        if db.bind.dialect.name == "postgresql":
            pytest.skip("Synthetic overlapping rows intentionally violate the GiST constraint")
        db.add_all([
            Booking(user_id=user_id, room_id=1, start_time=start,
                    end_time=start + timedelta(hours=1), status="booked",
                    participant_count=2)
            for _ in range(count)
        ])
        db.commit()
    response = get_busy(context)
    if count == 100:
        assert response.status_code == 200
        assert len(response.json()["busy_slots"]) == 1
    else:
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "availability_limit_exceeded"
