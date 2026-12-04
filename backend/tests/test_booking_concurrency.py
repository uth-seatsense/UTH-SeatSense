"""PostgreSQL integration coverage for SEAT-59.

Run against a disposable PostgreSQL database after the booking migrations. The
fixture database must contain two active users and one active topic room.
SQLite cannot exercise the GiST exclusion constraint.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import os
from threading import Barrier
from contextlib import contextmanager

import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from fastapi import Depends, Header
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError

from app.core.config import Settings
from app.api.deps import get_current_user, get_db
from app.models.user import User
from app.models.booking import Booking
from main import app
from app.services.booking_service import mark_due_no_shows


DATABASE_URL = os.getenv("BOOKING_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(
    not DATABASE_URL,
    reason="Set BOOKING_TEST_DATABASE_URL to a disposable PostgreSQL database",
)


def _settings() -> Settings:
    return Settings(
        booking_min_duration_minutes=30,
        booking_max_duration_minutes=120,
        booking_max_advance_days=7,
        booking_max_per_day=1,
        booking_gap_minutes=15,
        booking_cancel_cutoff_minutes=30,
        checkin_grace_minutes=15,
    )


def _request(room_id: int, starts_at: datetime, minutes: int = 60) -> dict:
    return {
        "room_id": room_id,
        "starts_at": starts_at.isoformat(),
        "ends_at": (starts_at + timedelta(minutes=minutes)).isoformat(),
        "participant_count": 7,
    }


@contextmanager
def _api_with_test_accounts(engine, user_ids):
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    previous_db = app.dependency_overrides.get(get_db)
    previous_user = app.dependency_overrides.get(get_current_user)
    user_tokens = {f"seat59-account-{i + 1}": user_id for i, user_id in enumerate(user_ids)}

    def override_db():
        with factory() as db:
            yield db

    def override_user(
        authorization: str | None = Header(default=None),
        db: Session = Depends(get_db),
    ):
        token = authorization.removeprefix("Bearer ") if authorization else ""
        user_id = user_tokens.get(token)
        return db.get(User, user_id) if user_id is not None else None

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = override_user
    try:
        yield user_tokens
    finally:
        if previous_db is None:
            app.dependency_overrides.pop(get_db, None)
        else:
            app.dependency_overrides[get_db] = previous_db
        if previous_user is None:
            app.dependency_overrides.pop(get_current_user, None)
        else:
            app.dependency_overrides[get_current_user] = previous_user


def test_only_one_of_two_accounts_can_book_the_same_slot_concurrently():
    engine = create_engine(DATABASE_URL, pool_size=8, max_overflow=0)
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    user_ids = [
        int(os.getenv("BOOKING_TEST_USER_ID", "1")),
        int(os.getenv("BOOKING_TEST_OTHER_USER_ID", "2")),
    ]
    room_id = int(os.getenv("BOOKING_TEST_ROOM_ID", "1"))
    start = (datetime.now(timezone.utc) + timedelta(days=1)).replace(
        minute=0, second=0, microsecond=0
    )
    with Session.begin() as db:
        db.query(Booking).filter(
            Booking.room_id == room_id, Booking.start_time == start
        ).delete(synchronize_session=False)
    try:
        barrier = Barrier(8)
        with _api_with_test_accounts(engine, user_ids) as tokens:
            def post_booking(index: int):
                barrier.wait()
                with TestClient(app) as client:
                    token = list(tokens)[index % len(tokens)]
                    return client.post(
                        "/api/v1/bookings",
                        json=_request(room_id, start),
                        headers={"Authorization": f"Bearer {token}"},
                    )

            with ThreadPoolExecutor(max_workers=8) as pool:
                responses = list(pool.map(post_booking, range(8)))
        print(
            "Concurrent POST /api/v1/bookings statuses:",
            [response.status_code for response in responses],
        )
        assert sum(response.status_code == 201 for response in responses) == 1
        conflicts = [
            response for response in responses if response.status_code == 409
        ]
        assert len(conflicts) == 7
        assert all(
            response.json()["error"]["code"] == "booking_conflict"
            for response in conflicts
        )
        with Session() as db:
            saved = db.scalars(
                select(Booking).where(
                    Booking.room_id == room_id, Booking.start_time == start
                )
            ).all()
            assert len(saved) == 1
            assert saved[0].user_id in user_ids
    finally:
        with Session.begin() as db:
            db.query(Booking).filter(
                Booking.room_id == room_id, Booking.start_time == start
            ).delete(synchronize_session=False)
        engine.dispose()


def test_cancelled_and_no_show_bookings_release_time():
    engine = create_engine(DATABASE_URL)
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    user_ids = [
        int(os.getenv("BOOKING_TEST_USER_ID", "1")),
        int(os.getenv("BOOKING_TEST_OTHER_USER_ID", "2")),
    ]
    room_id = int(os.getenv("BOOKING_TEST_ROOM_ID", "1"))
    settings = _settings()
    cancel_start = (datetime.now(timezone.utc) + timedelta(days=2)).replace(
        minute=0, second=0, microsecond=0
    )
    no_show_start = (datetime.now(timezone.utc) + timedelta(days=3)).replace(
        minute=0, second=0, microsecond=0
    )

    try:
        with Session.begin() as db:
            db.query(Booking).filter(
                Booking.room_id == room_id,
                Booking.start_time >= cancel_start,
                Booking.start_time < no_show_start + timedelta(hours=2),
            ).delete(synchronize_session=False)

        with _api_with_test_accounts(engine, user_ids) as tokens:
            with TestClient(app) as client:
                headers_a = {"Authorization": f"Bearer {list(tokens)[0]}"}
                headers_b = {"Authorization": f"Bearer {list(tokens)[1]}"}
                cancelled_response = client.post(
                    "/api/v1/bookings",
                    json=_request(room_id, cancel_start),
                    headers=headers_a,
                )
                assert cancelled_response.status_code == 201
                cancelled_id = cancelled_response.json()["id"]
                cancelled_status = client.delete(
                    f"/api/v1/bookings/{cancelled_id}", headers=headers_a
                ).status_code
                assert cancelled_status == 204
                reused_cancelled_slot = client.post(
                    "/api/v1/bookings",
                    json=_request(room_id, cancel_start),
                    headers=headers_b,
                )
                assert reused_cancelled_slot.status_code == 201
                print(
                    "Cancel/rebook statuses:",
                    cancelled_status,
                    reused_cancelled_slot.status_code,
                )
                with pytest.raises(IntegrityError):
                    with Session.begin() as db:
                        cancelled_row = db.get(Booking, cancelled_id)
                        assert cancelled_row is not None
                        cancelled_row.status = "booked"
                print("Cancelled -> booked while overlapping: rejected")

                no_show_response = client.post(
                    "/api/v1/bookings",
                    json=_request(room_id, no_show_start, 120),
                    headers=headers_a,
                )
                assert no_show_response.status_code == 201
                no_show_id = no_show_response.json()["id"]
        simulated_no_show_time = no_show_start + timedelta(
            minutes=settings.checkin_grace_minutes
        )
        with Session.begin() as db:
            mark_due_no_shows(db, settings, now=simulated_no_show_time)
        with Session() as db:
            saved_no_show = db.get(Booking, no_show_id)
            assert saved_no_show is not None
            assert saved_no_show.status == "no_show"

        # Rebook inside the original no-show interval after its grace period.
        remaining_start = simulated_no_show_time + timedelta(minutes=5)
        with _api_with_test_accounts(engine, user_ids) as tokens:
            with TestClient(app) as client:
                headers_b = {"Authorization": f"Bearer {list(tokens)[1]}"}
                rebooked_remaining_time = client.post(
                    "/api/v1/bookings",
                    json=_request(room_id, remaining_start, 30),
                    headers=headers_b,
                )
                assert rebooked_remaining_time.status_code == 201
                print(
                    "No-show/rebook remaining-time status:",
                    saved_no_show.status,
                    rebooked_remaining_time.status_code,
                )

        # A no-show releases time, but transitioning it back to booked while
        # a replacement is active must still hit the exclusion constraint.
        with pytest.raises(IntegrityError):
            with Session.begin() as db:
                no_show_row = db.get(Booking, no_show_id)
                assert no_show_row is not None
                no_show_row.status = "booked"
        print("no_show -> booked while overlapping: rejected by PostgreSQL")

    finally:
        with Session.begin() as db:
            db.query(Booking).filter(
                Booking.room_id == room_id,
                Booking.start_time >= cancel_start,
                Booking.start_time < no_show_start + timedelta(hours=3),
            ).delete(synchronize_session=False)
        engine.dispose()
