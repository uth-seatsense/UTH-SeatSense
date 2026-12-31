"""SEAT-74 QR/no-show on the live backend; time fixtures use the disposable DB."""
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from test_otp_booking_flow import api, expect  # shared live fixture within four-file scope


def issue(api, token, booking_id):
    return expect(api.request("POST", f"/bookings/{booking_id}/check-in-token", token=token), 201)["qr_token"]


def check_in(api, token, booking_id, qr):
    return api.request("POST", "/check-in", token=token,
                       json={"booking_id": booking_id, "qr_token": qr})


def move_window(api, booking_id, *, minutes_ago):
    """Age only our booking; keep the original issued QR to exercise the real API."""
    from app.models.booking import Booking

    with Session(api.engine) as db, db.begin():
        booking = db.get(Booking, booking_id)
        booking.start_time = datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)
        booking.end_time = booking.start_time + timedelta(hours=2)


def test_valid_qr_and_replay_have_one_checkin(api):
    from app.models.check_in import CheckIn

    token, _ = api.login("qr")
    booking = api.book(token)
    qr = issue(api, token, booking["id"])
    move_window(api, booking["id"], minutes_ago=1)
    assert expect(check_in(api, token, booking["id"], qr), 200)["status"] == "checked_in"
    expect(check_in(api, token, booking["id"], qr), 409)
    saved = expect(api.request("GET", f"/bookings/{booking['id']}", token=token), 200)
    assert saved["checkin_at"] and saved["status"] == "checked_in"
    with Session(api.engine) as db:
        assert db.scalar(select(func.count()).select_from(CheckIn).where(
            CheckIn.booking_id == booking["id"]
        )) == 1


@pytest.mark.parametrize("case", ["wrong", "expired", "early", "late", "revoked", "other-user"])
def test_rejected_qr_never_creates_checkin(api, case):
    from app.models.check_in import CheckIn
    from app.models.checkin_token import CheckInToken

    token, _ = api.login("qr-negative")
    booking = api.book(token)
    qr = issue(api, token, booking["id"])
    if case != "early":
        move_window(api, booking["id"], minutes_ago=16 if case == "late" else 1)
    expected, code = {
        "wrong": (401, "invalid_qr_token"),
        "expired": (401, "checkin_token_expired"),
        "early": (409, "checkin_before_booking_date"),
        "late": (409, "checkin_window_closed"),
        "revoked": (401, "invalid_qr_token"),
        "other-user": (403, "forbidden"),
    }[case]
    if case == "wrong":
        qr = qr[:-1] + ("0" if qr[-1] != "0" else "1")
    elif case == "expired":
        with Session(api.engine) as db, db.begin():
            row = db.scalar(select(CheckInToken).where(CheckInToken.booking_id == booking["id"]))
            row.created_at = datetime.now(timezone.utc) - timedelta(minutes=2)
            row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    elif case == "revoked":
        issue(api, token, booking["id"])
    elif case == "other-user":
        token, _ = api.login("stranger")
    response = check_in(api, token, booking["id"], qr)
    if case == "late":
        # The live worker may win the race after the time fixture is aged.
        expect(response, expected)
        assert response.json()["error"]["code"] in {"checkin_window_closed", "booking_not_active"}
    else:
        expect(response, expected, code)
    with Session(api.engine) as db:
        assert db.scalar(select(func.count()).select_from(CheckIn).where(
            CheckIn.booking_id == booking["id"]
        )) == 0


def test_noshow_boundary_releases_remaining_slot(api):
    from app.models.booking import Booking
    from app.services.noshow_service import mark_no_shows

    owner, _ = api.login("absent")
    replacement, _ = api.login("replacement")
    start = datetime.now(timezone.utc) + timedelta(days=1)
    booking = api.book(owner, start=start, minutes=120)
    with Session(api.engine) as db, db.begin():
        assert booking["id"] not in mark_no_shows(db, timeout_minutes=15,
                                                   now=start + timedelta(minutes=15) - timedelta(microseconds=1))
    with Session(api.engine) as db, db.begin():
        assert booking["id"] in mark_no_shows(db, timeout_minutes=15, now=start + timedelta(minutes=15))
    with Session(api.engine) as db:
        row = db.get(Booking, booking["id"])
        assert row.status == "no_show" and row.no_show_at == start + timedelta(minutes=15)
    remaining = api.book(replacement, start=start + timedelta(minutes=20), minutes=30)
    assert remaining["status"] == "booked"


def test_checked_in_booking_survives_noshow_sweep(api):
    from app.models.booking import Booking
    from app.services.noshow_service import mark_no_shows

    token, _ = api.login("present")
    booking = api.book(token)
    qr = issue(api, token, booking["id"])
    move_window(api, booking["id"], minutes_ago=1)
    expect(check_in(api, token, booking["id"], qr), 200)
    with Session(api.engine) as db, db.begin():
        assert booking["id"] not in mark_no_shows(db, timeout_minutes=15,
                                                   now=datetime.now(timezone.utc) + timedelta(minutes=16))
    with Session(api.engine) as db:
        row = db.get(Booking, booking["id"])
        assert row.status == "checked_in" and row.no_show_at is None


def test_background_worker_marks_due_booking(api):
    import time

    token, _ = api.login("worker")
    booking = api.book(token)
    move_window(api, booking["id"], minutes_ago=16)
    deadline = time.monotonic() + 40
    while time.monotonic() < deadline:
        saved = expect(api.request("GET", f"/bookings/{booking['id']}", token=token), 200)
        if saved["status"] == "no_show":
            assert saved["no_show_at"]
            return
        time.sleep(1)
    pytest.fail("The real background worker did not mark no-show within 40 seconds")
