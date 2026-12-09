from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.deps import get_current_user, get_db
from app.db.base import Base
from app.models.audit_log import AuditLog
from app.models.booking import Booking
from app.models.campus import Campus
from app.models.room import Room
from app.models.user import User
from main import app


@pytest.fixture
def admin_booking_context():
    engine = create_engine(
        "sqlite+pysqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)

    def db_override():
        with factory() as db:
            yield db

    with factory() as db:
        cs1 = Campus(code="CS1", name="Campus 1")
        cs3 = Campus(code="CS3", name="Campus 3")
        student = User(
            email="student@example.edu.vn",
            display_name="Student One",
            role="student",
            is_active=True,
        )
        librarian = User(
            email="librarian@example.edu.vn",
            display_name="Librarian One",
            role="librarian",
            is_active=True,
        )
        db.add_all([cs1, cs3, student, librarian])
        db.flush()
        room1 = Room(
            id=101,
            code="PCD1",
            name="Topic Room 1",
            room_type="topic_room",
            capacity=12,
            campus_id=cs1.campus_id,
        )
        room3 = Room(
            id=301,
            code="PCD3",
            name="Topic Room 3",
            room_type="topic_room",
            capacity=12,
            campus_id=cs3.campus_id,
        )
        now = datetime.now(timezone.utc)
        day = (now + timedelta(days=2)).date()
        day_start = datetime.combine(day, datetime.min.time(), tzinfo=timezone.utc)
        cutoff_start = now + timedelta(minutes=5)
        bookings = [
            Booking(
                booking_id=501,
                user_id=student.user_id,
                room_id=101,
                start_time=day_start + timedelta(hours=9),
                end_time=day_start + timedelta(hours=10),
                participant_count=4,
                status="booked",
            ),
            Booking(
                booking_id=502,
                user_id=student.user_id,
                room_id=101,
                start_time=day_start + timedelta(hours=11),
                end_time=day_start + timedelta(hours=12),
                participant_count=3,
                status="booked",
            ),
            Booking(
                booking_id=503,
                user_id=student.user_id,
                room_id=301,
                start_time=day_start + timedelta(hours=13),
                end_time=day_start + timedelta(hours=14),
                participant_count=2,
                status="checked_in",
                checkin_at=day_start + timedelta(hours=13, minutes=2),
            ),
            Booking(
                booking_id=504,
                user_id=student.user_id,
                room_id=301,
                start_time=day_start + timedelta(hours=15),
                end_time=day_start + timedelta(hours=16),
                participant_count=2,
                status="no_show",
                no_show_at=day_start + timedelta(hours=15, minutes=15),
            ),
            Booking(
                booking_id=505,
                user_id=student.user_id,
                room_id=101,
                start_time=cutoff_start,
                end_time=cutoff_start + timedelta(hours=1),
                participant_count=2,
                status="booked",
            ),
        ]
        db.add_all([room1, room3, *bookings])
        db.commit()
        ids = {
            "student": student.user_id,
            "librarian": librarian.user_id,
            "day": day.isoformat(),
            "cutoff_day": cutoff_start.date().isoformat(),
        }

    current_actor = {"user": None}
    app.dependency_overrides[get_db] = db_override
    app.dependency_overrides[get_current_user] = lambda: current_actor["user"]
    client = TestClient(app)
    try:
        yield client, factory, ids, current_actor
    finally:
        app.dependency_overrides.clear()
        client.close()
        Base.metadata.drop_all(engine)
        engine.dispose()


def actor(factory, user_id: int, role: str) -> User:
    with factory() as db:
        user = db.get(User, user_id)
        assert user is not None
        return User(
            user_id=user.user_id,
            email=user.email,
            display_name=user.display_name,
            role=role,
            is_active=True,
        )


def test_librarian_can_filter_and_page_all_bookings(admin_booking_context):
    client, factory, ids, current_actor = admin_booking_context
    current_actor["user"] = actor(factory, ids["librarian"], "librarian")

    response = client.get(
        "/api/v1/admin/bookings",
        params={
            "campus_code": "CS1",
            "room_id": 101,
            "date": ids["day"],
            "status": "booked",
            "limit": 1,
            "offset": 0,
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["total"] == 2
    assert len(payload["items"]) == 1
    assert payload["items"][0]["id"] == 501
    assert payload["items"][0]["user_email"] == "student@example.edu.vn"
    assert payload["items"][0]["user_display_name"] == "Student One"
    assert set(payload["items"][0]) == {
        "id",
        "room_id",
        "room_code",
        "room_name",
        "campus_code",
        "user_display_name",
        "user_email",
        "participant_count",
        "status",
        "starts_at",
        "ends_at",
        "checkin_at",
        "cancellation_reason",
    }

    next_page = client.get(
        "/api/v1/admin/bookings",
        params={
            "campus_code": "CS1",
            "room_id": 101,
            "date": ids["day"],
            "status": "booked",
            "limit": 1,
            "offset": 1,
        },
    )
    assert next_page.status_code == 200
    assert [item["id"] for item in next_page.json()["items"]] == [502]
    assert next_page.json()["total"] == 2


def test_librarian_can_list_and_student_is_forbidden(admin_booking_context):
    client, factory, ids, current_actor = admin_booking_context
    current_actor["user"] = actor(factory, ids["librarian"], "librarian")
    assert client.get("/api/v1/admin/bookings").status_code == 200

    current_actor["user"] = actor(factory, ids["student"], "student")
    assert client.get("/api/v1/admin/bookings").status_code == 403
    denied = client.post(
        "/api/v1/admin/bookings/501/cancel",
        json={"reason": "Student cannot cancel another booking"},
    )
    assert denied.status_code == 403


def test_librarian_can_cancel_a_booking(admin_booking_context):
    client, factory, ids, current_actor = admin_booking_context
    current_actor["user"] = actor(factory, ids["librarian"], "librarian")

    response = client.post(
        "/api/v1/admin/bookings/502/cancel",
        json={"reason": "Staff exception"},
    )

    assert response.status_code == 200
    assert response.json()["handled_by_user_id"] == ids["librarian"]


def test_librarian_cancels_after_student_cutoff_and_audits_reason(admin_booking_context):
    client, factory, ids, current_actor = admin_booking_context
    current_actor["user"] = actor(factory, ids["student"], "student")
    assert client.delete("/api/v1/bookings/505").status_code == 409

    current_actor["user"] = actor(factory, ids["librarian"], "librarian")
    reason = "Student requested cancellation after the self-service cutoff"
    response = client.post(
        "/api/v1/admin/bookings/505/cancel", json={"reason": reason}
    )
    assert response.status_code == 200
    assert response.json()["status"] == "cancelled"
    assert response.json()["handled_by_user_id"] == ids["librarian"]
    assert response.json()["reason"] == reason

    current_actor["user"] = actor(factory, ids["student"], "student")
    student_view = client.get("/api/v1/bookings/505")
    assert student_view.status_code == 200
    assert student_view.json()["cancellation_reason"] == reason
    student_list = client.get("/api/v1/bookings")
    listed_cancellation = next(
        item for item in student_list.json()["items"] if item["id"] == 505
    )
    assert listed_cancellation["cancellation_reason"] == reason

    current_actor["user"] = actor(factory, ids["librarian"], "librarian")
    staff_view = client.get(
        "/api/v1/admin/bookings", params={"status": "cancelled"}
    )
    cancelled = next(
        item for item in staff_view.json()["items"] if item["id"] == 505
    )
    assert cancelled["cancellation_reason"] == reason

    with factory() as db:
        booking = db.get(Booking, 505)
        audit = db.scalar(
            select(AuditLog).where(
                AuditLog.entity_type == "booking",
                AuditLog.entity_id == 505,
            )
        )
        assert booking is not None and booking.status == "cancelled"
        assert audit is not None
        assert audit.actor_id == ids["librarian"]
        assert audit.action == "staff_cancel_booking"
        assert audit.detail == reason
        assert audit.changes == {
            "status": {"old": "booked", "new": "cancelled"},
            "reason": reason,
        }
        assert audit.created_at is not None

    availability = client.get(
        "/api/v1/bookings/availability",
        params={"room_id": 101, "date": ids["cutoff_day"]},
    )
    assert availability.status_code == 200
    assert len(availability.json()["slots"]) == 1


@pytest.mark.parametrize(
    ("booking_id", "expected_code"),
    [(503, "booking_already_checked_in"), (504, "booking_already_no_show")],
)
def test_librarian_cannot_cancel_checked_in_or_no_show(
    admin_booking_context, booking_id, expected_code
):
    client, factory, ids, current_actor = admin_booking_context
    current_actor["user"] = actor(factory, ids["librarian"], "librarian")

    response = client.post(
        f"/api/v1/admin/bookings/{booking_id}/cancel",
        json={"reason": "Operational cleanup"},
    )

    assert response.status_code == 409
    assert response.json()["error"]["code"] == expected_code


def test_librarian_can_complete_checked_in_booking_early(admin_booking_context):
    client, factory, ids, current_actor = admin_booking_context
    current_actor["user"] = actor(factory, ids["librarian"], "librarian")

    response = client.post("/api/v1/admin/bookings/503/complete")
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["booking_id"] == 503
    assert payload["status"] == "completed"
    assert payload["handled_by_user_id"] == ids["librarian"]

    with factory() as db:
        booking = db.get(Booking, 503)
        audit = db.scalar(
            select(AuditLog).where(
                AuditLog.entity_type == "booking",
                AuditLog.entity_id == 503,
                AuditLog.action == "staff_complete_booking",
            )
        )
        assert booking is not None and booking.status == "completed"
        assert audit is not None
        assert audit.changes == {"status": {"old": "checked_in", "new": "completed"}}

    # Cannot complete a booking that is not checked_in
    conflict = client.post("/api/v1/admin/bookings/501/complete")
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "booking_not_checked_in"
