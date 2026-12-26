"""Live librarian operations against the disposable SEAT-74 PostgreSQL stack.

Run with SEAT74_ALLOW_TEST_DATA=1 and the SEAT74_* connection variables from
tests/test_otp_booking_flow.py. All rows created here use a random room and are
removed by that fixture; count-session rows are removed before its room cleanup.
"""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
import sys
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
import httpx
from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from test_otp_booking_flow import api as live_api, expect as _expect


def expect(response, status, code=None):
    assert response.status_code == status, f"{response.request.method} {response.request.url.path}: {response.status_code} {response.text}"
    return _expect(response, status, code)


@pytest.fixture
def ops(live_api):
    """Add a database-backed librarian token to the disposable live fixture."""
    from app.models.auth_session import AuthSession
    from app.models.audit_log import AuditLog
    from app.models.calibration import Calibration
    from app.models.campus import Campus
    from app.models.count_event import CountEvent
    from app.models.counting_session import CountingSession
    from app.models.booking import Booking
    from app.models.room import Room
    from app.models.user import User

    token = uuid4().hex + uuid4().hex
    email = f"seat74-{live_api.tag}-librarian@ut.edu.vn"
    with Session(live_api.engine) as db, db.begin():
        librarian = User(email=email, display_name="E2E Librarian", role="librarian", is_active=True)
        db.add(librarian)
        db.flush()
        db.add(AuthSession(
            user_id=librarian.user_id,
            token_hash=sha256(token.encode()).hexdigest(),
            created_at=datetime.now(timezone.utc),
            expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
        ))
        for room_id in live_api.rooms.values():
            db.execute(text("UPDATE rooms SET capacity_confirmed = TRUE WHERE id = :room_id"),
                       {"room_id": room_id})
        cs1 = db.scalar(select(Campus).where(Campus.code == "CS1"))
        count_room = Room(
            code=f"SEAT74-{live_api.tag}-COUNT", name="SEAT74 count room",
            campus_id=cs1.campus_id, room_type="free_area", capacity=20,
            status="active", is_active=True,
        )
        db.add(count_room)
        db.flush()
        db.execute(text("UPDATE rooms SET capacity_confirmed = TRUE WHERE id = :room_id"),
                   {"room_id": count_room.id})
        live_api.rooms["COUNT"] = count_room.id
        librarian_id = librarian.user_id
    live_api.staff_token = token
    live_api.staff_id = librarian_id
    try:
        yield live_api
    finally:
        # The parent fixture removes the room next, so clear its counting FKs first.
        with Session(live_api.engine) as db, db.begin():
            session_ids = select(CountingSession.id).where(
                CountingSession.room_id.in_(live_api.rooms.values())
            )
            booking_ids = select(Booking.booking_id).where(
                Booking.room_id.in_(live_api.rooms.values())
            )
            db.execute(delete(AuditLog).where(
                AuditLog.entity_type == "booking", AuditLog.entity_id.in_(booking_ids)
            ))
            db.execute(delete(Calibration).where(Calibration.session_id.in_(session_ids)))
            db.execute(delete(CountEvent).where(CountEvent.room_id.in_(live_api.rooms.values())))
            db.execute(delete(CountingSession).where(CountingSession.id.in_(session_ids)))
            db.execute(delete(AuthSession).where(AuthSession.user_id == librarian_id))
            db.execute(delete(User).where(User.user_id == librarian_id))


def _staff(ops, method, path, **kwargs):
    return ops.request(method, path, token=ops.staff_token, **kwargs)


def _cv_event(room_id, *, direction="in", event_time=None):
    return {
        "event_id": str(uuid4()), "session_id": str(uuid4()),
        "room_id": room_id, "device_id": "e2e-cv-camera", "device_status": "online",
        "direction": direction,
        "event_time": (event_time or datetime.now(timezone.utc)).isoformat(),
    }


def _shift_booking(ops, student_token, *, minutes_ahead=60):
    """Create via HTTP, then age only our row to exercise check-in/cutoff paths."""
    from app.models.booking import Booking

    local_start = datetime.now(ZoneInfo("Asia/Ho_Chi_Minh")).date() + timedelta(days=1)
    start = datetime.combine(local_start, datetime.min.time(), tzinfo=ZoneInfo("Asia/Ho_Chi_Minh"))
    start = start.replace(hour=9, minute=30).astimezone(timezone.utc)
    booking = ops.book(student_token, start=start, minutes=120)
    with Session(ops.engine) as db, db.begin():
        row = db.get(Booking, booking["id"])
        row.start_time = datetime.now(timezone.utc) + timedelta(minutes=minutes_ahead)
        row.end_time = row.start_time + timedelta(hours=2)
        row.checkin_open_at = row.start_time - timedelta(minutes=15)
        row.checkin_deadline = row.start_time
    return booking["id"]


def _seed_booking(ops, user_id, *, room_key, minutes_ahead):
    from app.models.booking import Booking

    start = datetime.now(timezone.utc) + timedelta(minutes=minutes_ahead)
    with Session(ops.engine) as db, db.begin():
        row = Booking(
            user_id=user_id, room_id=ops.rooms[room_key], start_time=start,
            end_time=start + timedelta(hours=2), participant_count=7,
            status="booked", booking_kind="first",
            checkin_open_at=start - timedelta(minutes=15), checkin_deadline=start,
        )
        db.add(row)
        db.flush()
        return row.booking_id


def test_counting_session_calibration_and_cv_auto_session(ops):
    from app.models.calibration import Calibration
    from app.models.count_event import CountEvent
    from app.models.counting_session import CountingSession

    room_id = ops.rooms["COUNT"]
    student_token, _ = ops.login("counting-student")
    denied = ops.request("POST", f"/occupancy/rooms/{room_id}/counting-sessions",
                         token=student_token, json={"initial_count": 3})
    expect(denied, 403)

    started = expect(_staff(ops, "POST", f"/occupancy/rooms/{room_id}/counting-sessions",
                           json={"initial_count": 10}), 201)
    event = _cv_event(room_id)
    from app.core.config import settings
    cv_key = settings.cv_ingest_api_key.get_secret_value() if settings.cv_ingest_api_key else None
    assert cv_key, "SEAT74_CV_API_KEY must match the disposable backend CV_INGEST_API_KEY"
    with httpx.Client(base_url=ops.base_url, timeout=20) as client:
        cv_response = client.post("/api/v1/cv/events", json=event,
                                  headers={"X-API-Key": cv_key})
    expect(cv_response, 201)
    occupancy = expect(ops.request("GET", f"/occupancy/rooms/{room_id}/latest"), 200)
    assert occupancy["estimated_occupancy"] == 11, occupancy

    with Session(ops.engine) as db:
        raw_before = db.scalar(select(func.count()).select_from(CountEvent).where(
            CountEvent.room_id == room_id
        ))
    reason = "E2E manual headcount reconciliation"
    calibrated = expect(_staff(ops, "POST", f"/occupancy/rooms/{room_id}/calibrations",
                               json={"new_count": 8, "reason": reason}), 201)
    assert calibrated["previous_count"] == 11 and calibrated["new_count"] == 8
    assert calibrated["reason"] == reason
    assert expect(ops.request("GET", f"/occupancy/rooms/{room_id}/latest"), 200)["estimated_occupancy"] == 8
    with Session(ops.engine) as db:
        assert db.scalar(select(func.count()).select_from(CountEvent).where(
            CountEvent.room_id == room_id
        )) == raw_before
        saved = db.scalar(select(Calibration).where(Calibration.session_id == started["id"]))
        assert saved.reason == reason and saved.performed_by == ops.staff_id
    audit = expect(_staff(ops, "GET", "/admin/audit-logs",
                         params={"room_id": room_id}), 200)
    adjustment = next(item for item in audit["items"]
                      if item["action"] == "manual_count_adjustment"
                      and item["entity_id"] == room_id)
    assert adjustment["changes"]["reason"] == reason

    closed = expect(_staff(ops, "POST",
        f"/occupancy/rooms/{room_id}/counting-sessions/{started['id']}/end"), 200)
    assert closed["status"] == "closed"
    # TC-23: with no open session, the first online CV event creates N0=0.
    # Replaying the same event is idempotent and must not change the count twice.
    auto_time = datetime.now(timezone.utc) + timedelta(seconds=1)
    headers = {"X-API-Key": cv_key}
    with httpx.Client(base_url=ops.base_url, timeout=20) as client:
        old_event = _cv_event(
            room_id, direction="in",
            event_time=datetime.now(timezone.utc) - timedelta(minutes=1),
        )
        rejected_old = client.post("/api/v1/cv/events", json=old_event, headers=headers)
        expect(rejected_old, 409, "session_not_open")
        auto_event = _cv_event(room_id, direction="in", event_time=auto_time)
        first_auto = expect(client.post("/api/v1/cv/events", json=auto_event, headers=headers), 201)
        retry_auto = expect(client.post("/api/v1/cv/events", json=auto_event, headers=headers), 201)
    assert first_auto["duplicate"] is False
    assert retry_auto["duplicate"] is True
    with Session(ops.engine) as db:
        auto_sessions = list(db.scalars(select(CountingSession).where(
            CountingSession.room_id == room_id,
            CountingSession.started_by.is_(None),
        )))
        assert len(auto_sessions) == 1
        assert auto_sessions[0].initial_count == 0
        assert abs((auto_sessions[0].started_at - auto_time).total_seconds()) < 1
        assert db.scalar(select(func.count()).select_from(CountEvent).where(
            CountEvent.room_id == room_id,
            CountEvent.event_id == auto_event["event_id"],
        )) == 1
        auto_events = list(db.scalars(select(CountEvent).where(
            CountEvent.room_id == room_id,
            CountEvent.event_time >= auto_sessions[0].started_at,
        )))
        assert sum(1 if item.direction == "in" else -1 for item in auto_events) == 1


def test_manual_fallback_checkin_staff_cancellation_and_audit(ops):
    from app.models.audit_log import AuditLog
    from app.models.booking import Booking
    from app.models.check_in import CheckIn

    student_token, student_id = ops.login("manual-checkin-student")
    booking_id = _seed_booking(ops, student_id, room_key="CS1", minutes_ahead=5)
    issued = expect(ops.request("POST", f"/bookings/{booking_id}/check-in-token",
                                token=student_token), 201)
    result = expect(_staff(ops, "POST", "/check-in/librarian", json={
        "booking_id": booking_id, "manual_code": issued["fallback_code"],
    }), 200)
    assert result["verified_by_user_id"] == ops.staff_id
    with Session(ops.engine) as db:
        assert db.get(Booking, booking_id).status == "checked_in"
        record = db.scalar(select(CheckIn).where(CheckIn.booking_id == booking_id))
        assert record.method == "manual" and record.verified_by_user_id == ops.staff_id
    checkin_audits = expect(_staff(ops, "GET", "/admin/audit-logs",
                                   params={"room_id": ops.rooms["CS1"]}), 200)
    assert any(item["entity_id"] == booking_id and item["action"] == "manual_checkin"
               for item in checkin_audits["items"])

    overdue_id = _seed_booking(ops, student_id, room_key="CS3", minutes_ahead=29)
    reason = "Student requested cancellation inside the 30-minute cutoff"
    cancelled = expect(_staff(ops, "POST", f"/admin/bookings/{overdue_id}/cancel",
                              json={"reason": reason}), 200)
    assert cancelled["status"] == "cancelled" and cancelled["reason"] == reason
    logs = expect(_staff(ops, "GET", "/admin/audit-logs", params={"room_id": ops.rooms["CS3"]}), 200)
    matching = [item for item in logs["items"] if item["entity_id"] == overdue_id]
    assert len(matching) == 1
    assert matching[0]["action"] == "staff_cancel_booking"
    assert reason in str(matching[0]["changes"])
    with Session(ops.engine) as db:
        stored = db.scalar(select(AuditLog).where(
            AuditLog.entity_type == "booking", AuditLog.entity_id == overdue_id
        ))
        assert stored.actor_id == ops.staff_id
        assert reason in str(stored.changes)


def test_no_show_job_changes_status_and_releases_availability(ops):
    from app.models.booking import Booking
    from app.services.noshow_service import mark_no_shows

    student_token, _ = ops.login("no-show-student")
    local_day = datetime.now(ZoneInfo("Asia/Ho_Chi_Minh")).date() + timedelta(days=1)
    start = datetime.combine(local_day, datetime.min.time(), tzinfo=ZoneInfo("Asia/Ho_Chi_Minh"))
    start = start.replace(hour=9, minute=30).astimezone(timezone.utc)
    booking = ops.book(student_token, start=start, minutes=120)
    with Session(ops.engine) as db, db.begin():
        row = db.get(Booking, booking["id"])
        row.checkin_deadline = start + timedelta(minutes=15)
    deadline = start + timedelta(minutes=15, microseconds=1)
    with Session(ops.engine) as db, db.begin():
        marked = mark_no_shows(db, timeout_minutes=15, now=deadline)
        assert booking["id"] in marked
    with Session(ops.engine) as db:
        row = db.get(Booking, booking["id"])
        assert row.status == "no_show" and row.no_show_at == deadline
    available = expect(ops.request("GET", f"/rooms/{ops.rooms['CS1']}/availability",
                                   params={"date": start.date().isoformat()}), 200)
    assert not any(
        datetime.fromisoformat(slot["starts_at"]) < start + timedelta(minutes=120)
        and datetime.fromisoformat(slot["ends_at"]) > start
        for slot in available["busy_slots"]
    )
