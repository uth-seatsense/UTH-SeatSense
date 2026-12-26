"""Live dashboard totals, role denial, and staff audit visibility.

Requires the disposable SEAT-74 stack described in tests/test_otp_booking_flow.py.
Each booking, user, and audit assertion is scoped to this run's random rooms.
"""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
import sys
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from test_otp_booking_flow import api as live_api, expect as _expect


def expect(response, status, code=None):
    assert response.status_code == status, f"{response.request.method} {response.request.url.path}: {response.status_code} {response.text}"
    return _expect(response, status, code)


@pytest.fixture
def dashboard_env(live_api):
    from app.models.auth_session import AuthSession
    from app.models.audit_log import AuditLog
    from app.models.booking import Booking
    from app.models.user import User

    now = datetime.now(timezone.utc)
    librarian_token = uuid4().hex + uuid4().hex
    student_token = uuid4().hex + uuid4().hex
    with Session(live_api.engine) as db, db.begin():
        accounts = [
            User(email=f"seat74-{live_api.tag}-dashboard-librarian@ut.edu.vn",
                 display_name="E2E Dashboard Librarian", role="librarian", is_active=True),
            User(email=f"seat74-{live_api.tag}-dashboard-student@ut.edu.vn",
                 display_name="E2E Dashboard Student", role="student", is_active=True),
        ]
        db.add_all(accounts)
        db.flush()
        db.add_all([
            AuthSession(user_id=accounts[0].user_id,
                        token_hash=sha256(librarian_token.encode()).hexdigest(),
                        created_at=now, expires_at=now + timedelta(hours=1)),
            AuthSession(user_id=accounts[1].user_id,
                        token_hash=sha256(student_token.encode()).hexdigest(),
                        created_at=now, expires_at=now + timedelta(hours=1)),
        ])
        for room_id in live_api.rooms.values():
            db.execute(text("UPDATE rooms SET capacity_confirmed = TRUE WHERE id = :room_id"),
                       {"room_id": room_id})
        librarian_id = accounts[0].user_id
    live_api.staff_token = librarian_token
    live_api.staff_id = librarian_id
    live_api.student_token = student_token
    try:
        yield live_api
    finally:
        with Session(live_api.engine) as db, db.begin():
            booking_ids = select(Booking.booking_id).where(
                Booking.room_id.in_(live_api.rooms.values())
            )
            db.execute(delete(AuditLog).where(
                AuditLog.entity_type == "booking", AuditLog.entity_id.in_(booking_ids)
            ))


def _staff(env, method, path, **kwargs):
    return env.request(method, path, token=env.staff_token, **kwargs)


def _add_dashboard_booking(env, suffix, campus, status, *, shift_hour):
    """Create the booking through HTTP and set the lifecycle state in our DB row."""
    from app.models.booking import Booking

    token = env.student_token
    # Create a uniquely owned student for each booking because the API enforces
    # one reservation per user per day.
    from app.models.auth_session import AuthSession
    from app.models.user import User
    user_token = uuid4().hex + uuid4().hex
    now = datetime.now(timezone.utc)
    with Session(env.engine) as db, db.begin():
        student = User(email=f"seat74-{env.tag}-{suffix}@ut.edu.vn",
                       display_name=f"E2E {suffix}", role="student", is_active=True)
        db.add(student)
        db.flush()
        db.add(AuthSession(user_id=student.user_id,
                           token_hash=sha256(user_token.encode()).hexdigest(),
                           created_at=now, expires_at=now + timedelta(hours=1)))
    local_day = now.astimezone(ZoneInfo("Asia/Ho_Chi_Minh")).date() + timedelta(days=1)
    start = datetime.combine(local_day, datetime.min.time(), tzinfo=ZoneInfo("Asia/Ho_Chi_Minh"))
    start = start.replace(hour=shift_hour, minute=30).astimezone(timezone.utc)
    result = expect(env.request(
        "POST", "/bookings", token=user_token,
        json=env.payload(room=campus, start=start, minutes=120),
    ), 201)
    with Session(env.engine) as db, db.begin():
        row = db.get(Booking, result["id"])
        row.status = status
        row.checkin_at = start + timedelta(minutes=3) if status == "checked_in" else None
        row.no_show_at = start + timedelta(minutes=15) if status == "no_show" else None
    return result["id"]


def test_dashboard_campus_filters_match_database_and_students_get_403(dashboard_env):
    from app.models.booking import Booking
    from app.models.campus import Campus
    from app.models.room import Room

    env = dashboard_env
    created = {}
    for campus in ("CS1", "CS3"):
        created[campus] = [
            _add_dashboard_booking(env, f"{campus.lower()}-booked", campus, "booked", shift_hour=9),
            _add_dashboard_booking(env, f"{campus.lower()}-checked", campus, "checked_in", shift_hour=11),
            _add_dashboard_booking(env, f"{campus.lower()}-no-show", campus, "no_show", shift_hour=13),
        ]

    start = datetime.now(timezone.utc) - timedelta(hours=1)
    end = datetime.now(timezone.utc) + timedelta(days=2)
    params = {"from": start.isoformat(), "to": end.isoformat()}
    for path in ("/dashboard/summary", "/admin/bookings", "/admin/audit-logs"):
        response = env.request("GET", path, token=env.student_token)
        expect(response, 403)

    snapshots = {}
    for campus in ("CS1", "CS3"):
        response = expect(_staff(env, "GET", "/dashboard/summary",
                                 params={**params, "campus_code": campus}), 200)
        with Session(env.engine) as db:
            expected = dict(db.execute(
                select(Booking.status, func.count(Booking.booking_id))
                .join(Room, Room.id == Booking.room_id)
                .join(Campus, Campus.campus_id == Room.campus_id)
                .where(Campus.code == campus,
                       Booking.start_time >= start, Booking.start_time < end)
                .group_by(Booking.status)
            ).all())
        assert response["campus_code"] == campus
        assert response["booking_count"] == sum(expected.values()) == 3
        assert response["checkin_count"] == expected.get("checked_in", 0) + expected.get("completed", 0) == 1
        assert response["no_show_count"] == expected.get("no_show", 0) == 1
        snapshots[campus] = response
    assert snapshots["CS1"]["booking_count"] == snapshots["CS3"]["booking_count"]


def test_staff_audit_log_is_visible_in_web_api_and_database(dashboard_env):
    from app.models.audit_log import AuditLog
    from app.models.booking import Booking

    env = dashboard_env
    booking_id = _add_dashboard_booking(env, "audit-cancel", "CS1", "booked", shift_hour=9)
    reason = "E2E librarian cancellation after the self-service cutoff"
    cancelled = expect(_staff(env, "POST", f"/admin/bookings/{booking_id}/cancel",
                              json={"reason": reason}), 200)
    assert cancelled["status"] == "cancelled"

    response = expect(_staff(env, "GET", "/admin/audit-logs",
                             params={"room_id": env.rooms["CS1"]}), 200)
    entry = next(item for item in response["items"] if item["entity_id"] == booking_id)
    assert entry["action"] == "staff_cancel_booking"
    assert reason in str(entry["changes"])
    with Session(env.engine) as db:
        booking = db.get(Booking, booking_id)
        saved = db.scalar(select(AuditLog).where(
            AuditLog.entity_type == "booking", AuditLog.entity_id == booking_id,
            AuditLog.action == "staff_cancel_booking",
        ))
        assert booking.status == "cancelled"
        assert saved.actor_id == env.staff_id
        assert saved.action == entry["action"]
        assert reason in str(saved.changes)
