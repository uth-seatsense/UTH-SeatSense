from collections.abc import Generator
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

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


def _booking(api, *, status="booked", expires=False, used=False, staff_role="librarian"):
    client, sent_codes = api
    student_token = _login(client, sent_codes, "student@uth.edu.vn")
    with Session(client.app.state.test_engine) as db:
        student = db.scalar(select(User).where(User.email == "student@uth.edu.vn"))
        librarian = User(display_name="Librarian", email="librarian@uth.edu.vn", role=staff_role, is_active=True)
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


@pytest.mark.parametrize("staff_role", ["librarian", "admin"])
def test_librarian_manual_checkin_records_verifier(api, staff_role):
    client, _ = api
    booking_id, code, headers, _, librarian_id = _booking(api, staff_role=staff_role)
    response = client.post("/api/v1/check-in/librarian", headers=headers,
                           json={"booking_id": booking_id, "manual_code": code})
    assert response.status_code == 200, response.text
    assert response.json()["verified_by_user_id"] == librarian_id
    with Session(client.app.state.test_engine) as db:
        record = db.scalar(select(CheckIn).where(CheckIn.booking_id == booking_id))
        assert record.method == "manual"
        assert record.verified_by_user_id == librarian_id
        assert record.checkin_time is not None


@pytest.mark.parametrize(("case", "expected_code"), [
    ("wrong", "invalid_qr_token"),
    ("expired", "checkin_token_expired"),
    ("used", "checkin_already_used"),
    ("closed", "checkin_window_closed"),
])
@pytest.mark.parametrize("staff_role", ["librarian", "admin"])
def test_librarian_manual_checkin_rejects_invalid_code_or_window(api, case, expected_code, staff_role):
    client, _ = api
    booking_id, code, headers, _, _ = _booking(api, expires=case == "expired", used=case == "used", staff_role=staff_role)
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
