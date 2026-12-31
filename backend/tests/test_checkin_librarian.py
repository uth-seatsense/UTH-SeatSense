from collections.abc import Generator
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.audit_log import AuditLog
from app.models.booking import Booking
from app.models.check_in import CheckIn
from app.models.checkin_token import CheckInToken
from app.models.user import User
from test_mobile_api import _login, api as backend_api

TEST_SIGNING_KEY = "test-only-signing-key-with-32-bytes!"


@pytest.fixture
def api(backend_api, monkeypatch):
    monkeypatch.setenv("CHECKIN_QR_SECRET", TEST_SIGNING_KEY)
    return backend_api


def _booking(api, *, status="booked", expires=False, used=False):
    client, sent_codes = api
    student_token = _login(client, sent_codes, "student@uth.edu.vn")
    with Session(client.app.state.test_engine) as db:
        student = db.scalar(select(User).where(User.email == "student@uth.edu.vn"))
        librarian = User(display_name="Librarian", email="librarian@uth.edu.vn", role="librarian", is_active=True)
        db.add(librarian)
        db.flush()
        booking = Booking(user_id=student.user_id, room_id=2,
                          start_time=datetime.now(timezone.utc) - timedelta(minutes=1),
                          end_time=datetime.now(timezone.utc) + timedelta(hours=1), status=status)
        db.add(booking)
        db.flush()
        import hashlib
        from app.services.checkin_service import CheckInService

        expires_at = datetime.now(timezone.utc) + (timedelta(seconds=-1) if expires else timedelta(minutes=10))
        code = CheckInService._signed_token(
            booking.booking_id, expires_at, TEST_SIGNING_KEY.encode("utf-8")
        )
        checkin_token = CheckInToken(booking_id=booking.booking_id,
             token_hash=hashlib.sha256(code.encode()).hexdigest(),
             created_at=datetime.now(timezone.utc) - timedelta(minutes=3),
             expires_at=expires_at,
             used_at=datetime.now(timezone.utc) if used else None)
        db.add(checkin_token)
        db.commit()
        booking_id, librarian_id = booking.booking_id, librarian.user_id
    librarian_token = _login(client, sent_codes, "librarian@uth.edu.vn")
    return booking_id, code, {"Authorization": f"Bearer {librarian_token}"}, student_token, librarian_id


def test_librarian_manual_checkin_records_verifier(api):
    client, _ = api
    booking_id, code, headers, _, librarian_id = _booking(api)
    response = client.post("/api/v1/check-in/librarian", headers=headers,
                           json={"booking_id": booking_id, "manual_code": code})
    assert response.status_code == 200, response.text
    assert response.json()["verified_by_user_id"] == librarian_id
    audit_response = client.get(
        "/api/v1/admin/audit-logs",
        headers=headers,
        params={"room_id": 2},
    )
    assert audit_response.status_code == 200, audit_response.text
    visible_audits = [
        item for item in audit_response.json()["items"]
        if item["entity_type"] == "booking" and item["entity_id"] == booking_id
    ]
    assert len(visible_audits) == 1
    assert visible_audits[0]["action"] == "manual_checkin"
    assert visible_audits[0]["changes"] == {
        "status": {"old": "booked", "new": "checked_in"}
    }
    with Session(client.app.state.test_engine) as db:
        record = db.scalar(select(CheckIn).where(CheckIn.booking_id == booking_id))
        assert record.method == "manual"
        assert record.verified_by_user_id == librarian_id
        assert record.checkin_time is not None
        audit_logs = db.scalars(
            select(AuditLog).where(
                AuditLog.entity_type == "booking",
                AuditLog.entity_id == booking_id,
            )
        ).all()
        assert len(audit_logs) == 1
        assert audit_logs[0].actor_id == librarian_id
        assert audit_logs[0].action == "manual_checkin"
        assert audit_logs[0].changes == {
            "status": {"old": "booked", "new": "checked_in"}
        }


def test_admin_can_use_librarian_checkin(api):
    client, sent_codes = api
    booking_id, code, _, _, _ = _booking(api)
    with Session(client.app.state.test_engine) as db:
        booking = db.get(Booking, booking_id)
        booking.checkin_deadline = datetime.now(timezone.utc) + timedelta(minutes=15)
        db.add(User(
            display_name="Admin", email="admin@uth.edu.vn", role="admin",
            is_active=True,
        ))
        db.commit()
    admin_token = _login(client, sent_codes, "admin@uth.edu.vn")
    response = client.post(
        "/api/v1/check-in/librarian",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"booking_id": booking_id, "manual_code": code},
    )
    assert response.status_code == 200, response.text


def test_librarian_can_check_in_with_the_fallback_code(api):
    client, _ = api
    booking_id, _, headers, student_token, librarian_id = _booking(api)
    issued = client.post(
        f"/api/v1/bookings/{booking_id}/check-in-token",
        headers={"Authorization": f"Bearer {student_token}"},
    )
    assert issued.status_code == 201, issued.text
    fallback_code = issued.json()["fallback_code"]

    response = client.post(
        "/api/v1/check-in/librarian",
        headers=headers,
        json={"booking_id": booking_id, "manual_code": fallback_code},
    )

    assert response.status_code == 200, response.text
    assert response.json()["verified_by_user_id"] == librarian_id
    with Session(client.app.state.test_engine) as db:
        record = db.scalar(select(CheckIn).where(CheckIn.booking_id == booking_id))
        token = db.scalar(
            select(CheckInToken).where(
                CheckInToken.booking_id == booking_id,
                CheckInToken.fallback_code_hash.is_not(None),
                CheckInToken.revoked_at.is_(None),
            )
        )
        assert record.method == "manual"
        assert token.used_at is not None
        assert token.fallback_code_hash != fallback_code


def test_fallback_code_cannot_be_used_for_another_booking(api):
    client, _ = api
    booking_id, _, headers, student_token, _ = _booking(api)
    issued = client.post(
        f"/api/v1/bookings/{booking_id}/check-in-token",
        headers={"Authorization": f"Bearer {student_token}"},
    )
    assert issued.status_code == 201, issued.text
    with Session(client.app.state.test_engine) as db:
        student = db.scalar(select(User).where(User.email == "student@uth.edu.vn"))
        other_booking = Booking(
            user_id=student.user_id,
            room_id=1,
            start_time=datetime.now(timezone.utc) - timedelta(minutes=1),
            end_time=datetime.now(timezone.utc) + timedelta(hours=1),
        )
        db.add(other_booking)
        db.commit()
        other_booking_id = other_booking.booking_id

    response = client.post(
        "/api/v1/check-in/librarian",
        headers=headers,
        json={
            "booking_id": other_booking_id,
            "manual_code": issued.json()["fallback_code"],
        },
    )

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "invalid_manual_code"
    with Session(client.app.state.test_engine) as db:
        assert db.get(Booking, other_booking_id).status == "booked"
        assert db.scalar(
            select(CheckIn).where(CheckIn.booking_id == other_booking_id)
        ) is None


def test_librarian_fallback_code_is_limited_and_audited(api):
    client, _ = api
    booking_id, _, headers, student_token, _ = _booking(api)
    issued = client.post(
        f"/api/v1/bookings/{booking_id}/check-in-token",
        headers={"Authorization": f"Bearer {student_token}"},
    )
    assert issued.status_code == 201, issued.text
    correct_code = issued.json()["fallback_code"]
    wrong_code = "ZZZZZ" if correct_code != "ZZZZZ" else "YYYYY"

    for _ in range(4):
        response = client.post(
            "/api/v1/check-in/librarian",
            headers=headers,
            json={"booking_id": booking_id, "manual_code": wrong_code},
        )
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "invalid_manual_code"

    refreshed = client.post(
        f"/api/v1/bookings/{booking_id}/check-in-token",
        headers={"Authorization": f"Bearer {student_token}"},
    )
    assert refreshed.status_code == 201, refreshed.text
    correct_code = refreshed.json()["fallback_code"]
    wrong_code = "ZZZZZ" if correct_code != "ZZZZZ" else "YYYYY"
    response = client.post(
        "/api/v1/check-in/librarian",
        headers=headers,
        json={"booking_id": booking_id, "manual_code": wrong_code},
    )
    assert response.status_code == 429
    assert response.json()["error"]["code"] == "manual_code_locked"

    locked_response = client.post(
        "/api/v1/check-in/librarian",
        headers=headers,
        json={"booking_id": booking_id, "manual_code": correct_code},
    )
    assert locked_response.status_code == 429
    with Session(client.app.state.test_engine) as db:
        token = db.scalar(
            select(CheckInToken).where(
                CheckInToken.booking_id == booking_id,
                CheckInToken.fallback_code_hash.is_not(None),
                CheckInToken.used_at.is_(None),
                CheckInToken.revoked_at.is_(None),
            )
        )
        attempts = db.scalars(
            select(AuditLog).where(
                AuditLog.action == "manual_checkin_code_failed",
                AuditLog.entity_id == booking_id,
            )
        ).all()
        assert token.fallback_attempts == 0
        assert token.fallback_locked_until is not None
        assert len(attempts) == 5
        assert all(wrong_code not in str(item.changes) for item in attempts)


def test_librarian_rejects_an_expired_fallback_code(api):
    client, _ = api
    booking_id, _, headers, student_token, _ = _booking(api)
    issued = client.post(
        f"/api/v1/bookings/{booking_id}/check-in-token",
        headers={"Authorization": f"Bearer {student_token}"},
    )
    assert issued.status_code == 201, issued.text
    with Session(client.app.state.test_engine) as db:
        token = db.scalar(
            select(CheckInToken).where(
                CheckInToken.booking_id == booking_id,
                CheckInToken.fallback_code_hash.is_not(None),
            )
        )
        token.fallback_code_expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()

    response = client.post(
        "/api/v1/check-in/librarian",
        headers=headers,
        json={
            "booking_id": booking_id,
            "manual_code": issued.json()["fallback_code"],
        },
    )

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "manual_code_expired"


@pytest.mark.parametrize(("case", "expected_code"), [
    ("wrong", "invalid_manual_code"),
    ("expired", "checkin_token_expired"),
    ("used", "checkin_already_used"),
    ("closed", "checkin_window_closed"),
])
def test_librarian_manual_checkin_rejects_invalid_code_or_window(api, case, expected_code):
    client, _ = api
    booking_id, code, headers, _, _ = _booking(api, expires=case == "expired", used=case == "used")
    if case == "closed":
        with Session(client.app.state.test_engine) as db:
            booking = db.get(Booking, booking_id)
            booking.start_time = datetime.now(timezone.utc) - timedelta(hours=1)
            db.commit()
    submitted = "wrong-code" if case == "wrong" else code
    response = client.post("/api/v1/check-in/librarian", headers=headers,
                           json={"booking_id": booking_id, "manual_code": submitted})
    assert response.status_code in (401, 409)
    assert response.json()["error"]["code"] == expected_code
    with Session(client.app.state.test_engine) as db:
        audit_entries = db.scalars(
            select(AuditLog).where(
                AuditLog.entity_type == "booking",
                AuditLog.entity_id == booking_id,
            )
        ).all()
        if case == "closed":
            assert len(audit_entries) == 1
            assert audit_entries[0].action == "no_show"
        else:
            assert audit_entries == []


def test_student_cannot_use_librarian_checkin(api):
    client, _ = api
    booking_id, code, _, student_token, _ = _booking(api)
    response = client.post("/api/v1/check-in/librarian",
        headers={"Authorization": f"Bearer {student_token}"},
        json={"booking_id": booking_id, "manual_code": code})
    assert response.status_code == 403


def test_anonymous_cannot_use_librarian_checkin(api):
    client, _ = api
    response = client.post(
        "/api/v1/check-in/librarian",
        json={"booking_id": 1, "manual_code": "not-a-real-code"},
    )
    assert response.status_code == 401


def test_librarian_qr_checkin_updates_actual_participant_count(api):
    client, _ = api
    booking_id, code, headers, _, librarian_id = _booking(api)
    with Session(client.app.state.test_engine) as db:
        booking = db.get(Booking, booking_id)
        booking.participant_count = 10
        db.commit()

    response = client.post(
        "/api/v1/check-in/librarian",
        headers=headers,
        json={
            "booking_id": booking_id,
            "manual_code": code,
            "actual_participant_count": 8,
            "method": "qr",
        },
    )
    assert response.status_code == 200, response.text
    assert response.json()["verified_by_user_id"] == librarian_id

    with Session(client.app.state.test_engine) as db:
        booking = db.get(Booking, booking_id)
        record = db.scalar(select(CheckIn).where(CheckIn.booking_id == booking_id))
        audit = db.scalar(
            select(AuditLog).where(
                AuditLog.entity_type == "booking",
                AuditLog.entity_id == booking_id,
            )
        )
        assert booking.status == "checked_in"
        assert booking.participant_count == 8
        assert record.method == "qr"
        assert audit.action == "librarian_qr_checkin"
        assert audit.changes["participant_count"] == {"old": 10, "new": 8}


def test_librarian_checkin_rejects_participant_count_over_capacity(api):
    client, _ = api
    booking_id, code, headers, _, _ = _booking(api)
    response = client.post(
        "/api/v1/check-in/librarian",
        headers=headers,
        json={
            "booking_id": booking_id,
            "manual_code": code,
            "actual_participant_count": 500,
        },
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "participant_limit_exceeded"
