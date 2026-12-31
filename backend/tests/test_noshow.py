import asyncio
import logging
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models
import main
from app.core.config import Settings
from app.db.base import Base
from app.models.booking import Booking
from app.models.check_in import CheckIn
from app.models.room import Room
from app.models.user import User
from app.schemas.booking import BookingCreate
from app.services import noshow_service
from app.services.booking_service import BookingService
from app.services.noshow_service import (
    NoShowConfig,
    mark_no_shows,
    run_no_show_worker,
    sweep_no_shows,
)

START = (datetime.now(timezone.utc) + timedelta(days=2)).replace(
    hour=10, minute=30, second=0, microsecond=0
)


@pytest.fixture
def sessions(monkeypatch):
    engine = create_engine(
        "sqlite+pysqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    monkeypatch.setattr(noshow_service, "get_session_factory", lambda: factory)
    with factory.begin() as db:
        db.add(User(user_id=1, display_name="Test", email="test@uth.edu.vn"))
        db.add(Room(id=1, code="T201", name="Test room", capacity=12, room_type="topic_room"))
        db.flush()
        db.add(
            Booking(
                booking_id=1,
                user_id=1,
                room_id=1,
                start_time=START,
                end_time=START + timedelta(hours=2),
                status="booked",
            )
        )
    yield factory
    engine.dispose()


@pytest.fixture(autouse=True)
def config_environment(monkeypatch):
    monkeypatch.delenv("NOSHOW_TIMEOUT_MINUTES", raising=False)
    monkeypatch.delenv("NOSHOW_SCAN_INTERVAL_SECONDS", raising=False)


@pytest.mark.parametrize("seconds,expected", [(899, []), (900, [1]), (901, [1])])
def test_deadline_with_frozen_clock(sessions, monkeypatch, seconds, expected):
    now = START + timedelta(seconds=seconds)

    class FrozenDateTime:
        @staticmethod
        def now(_tz=None):
            return now

    monkeypatch.setattr(noshow_service, "datetime", FrozenDateTime)
    assert sweep_no_shows(NoShowConfig()) == expected
    with sessions() as db:
        booking = db.get(Booking, 1)
        assert booking.status == ("no_show" if expected else "booked")
        if expected:
            deadline = (START + timedelta(minutes=15)).replace(tzinfo=None)
            assert booking.no_show_at == deadline
            assert booking.updated_at == now.replace(tzinfo=None)
            assert booking.end_time == (START + timedelta(hours=2)).replace(tzinfo=None)


@pytest.mark.parametrize("status", ["checked_in", "cancelled", "completed", "no_show"])
def test_terminal_or_checked_in_booking_is_untouched(sessions, status):
    with sessions.begin() as db:
        booking = db.get(Booking, 1)
        booking.status = status
        if status == "checked_in":
            booking.checkin_at = START
    assert sweep_no_shows(NoShowConfig(), now=START + timedelta(hours=1)) == []
    with sessions() as db:
        assert db.get(Booking, 1).status == status
        assert db.get(Booking, 1).no_show_at is None


@pytest.mark.parametrize("evidence", ["timestamp", "record"])
def test_checkin_evidence_protects_even_inconsistent_booked_status(sessions, evidence):
    with sessions.begin() as db:
        if evidence == "timestamp":
            db.get(Booking, 1).checkin_at = START
        else:
            db.add(CheckIn(booking_id=1, checkin_time=START, method="manual", status="success"))
    assert sweep_no_shows(NoShowConfig(), now=START + timedelta(hours=1)) == []


def test_repeat_does_not_change_timestamp_or_duplicate_log(sessions, caplog):
    now = START + timedelta(minutes=15)
    with caplog.at_level(logging.INFO, logger=noshow_service.__name__):
        assert sweep_no_shows(NoShowConfig(), now=now) == [1]
        assert sweep_no_shows(NoShowConfig(), now=now + timedelta(minutes=1)) == []
    assert caplog.text.count("booking_no_show booking_id=1") == 1
    assert now.isoformat() in caplog.text
    with sessions() as db:
        assert db.get(Booking, 1).no_show_at == now.replace(tzinfo=None)


def test_timeout_is_fixed_at_15_minutes():
    with pytest.raises(ValueError, match="timeout_minutes must be 15"):
        NoShowConfig(timeout_minutes=20)


def test_no_show_releases_remaining_availability(sessions):
    service = BookingService(Settings())
    with sessions() as db:
        before = service.availability(db, room_id=1, day=START.date())
        assert not any(slot.starts_at <= START < slot.ends_at for slot in before)
    now = START + timedelta(minutes=15)
    sweep_no_shows(NoShowConfig(), now=now)
    with sessions() as db:
        after = service.availability(db, room_id=1, day=START.date())
        assert any(slot.starts_at <= now < slot.ends_at for slot in after)
        db.add(User(user_id=2, display_name="Replacement", email="replacement@uth.edu.vn"))
        db.commit()
        booking = service.create(
            db,
            user_id=2,
            request=BookingCreate(
                room_id=1,
                starts_at=START,
                ends_at=START + timedelta(hours=2),
                participant_count=7,
            ),
            now=now,
        )
        assert booking.status == "booked"
        assert db.get(Booking, 1).status == "no_show"


def test_sweep_transaction_rolls_back_and_does_not_log_success(sessions, monkeypatch, caplog):
    original = noshow_service.mark_no_shows

    def fail_after_update(db, **kwargs):
        original(db, **kwargs)
        raise RuntimeError("simulated failure")

    monkeypatch.setattr(noshow_service, "mark_no_shows", fail_after_update)
    with caplog.at_level(logging.INFO, logger=noshow_service.__name__):
        with pytest.raises(RuntimeError, match="simulated failure"):
            sweep_no_shows(NoShowConfig(), now=START + timedelta(minutes=15))
    with sessions() as db:
        assert db.get(Booking, 1).status == "booked"
    assert "booking_no_show" not in caplog.text


def test_stale_session_does_not_overwrite_committed_checkin(sessions):
    with sessions() as stale:
        stale.get(Booking, 1)
        with sessions.begin() as other:
            booking = other.get(Booking, 1)
            booking.status = "checked_in"
            booking.checkin_at = START
        assert mark_no_shows(stale, timeout_minutes=15, now=START + timedelta(hours=1)) == []
        stale.commit()
    with sessions() as db:
        assert db.get(Booking, 1).status == "checked_in"


def test_config_defaults_and_custom_environment(monkeypatch):
    assert NoShowConfig.from_environment(Settings()) == NoShowConfig()
    monkeypatch.setenv("NOSHOW_TIMEOUT_MINUTES", "20")
    monkeypatch.setenv("NOSHOW_SCAN_INTERVAL_SECONDS", "60")
    with pytest.raises(ValueError, match="NOSHOW_TIMEOUT_MINUTES must be 15"):
        NoShowConfig.from_environment(Settings())


@pytest.mark.parametrize(
    "name,value",
    [
        ("NOSHOW_TIMEOUT_MINUTES", "0"),
        ("NOSHOW_TIMEOUT_MINUTES", "61"),
        ("NOSHOW_TIMEOUT_MINUTES", "20"),
        ("NOSHOW_TIMEOUT_MINUTES", "invalid"),
        ("NOSHOW_SCAN_INTERVAL_SECONDS", "29"),
        ("NOSHOW_SCAN_INTERVAL_SECONDS", "61"),
        ("NOSHOW_SCAN_INTERVAL_SECONDS", "invalid"),
    ],
)
def test_invalid_config_is_rejected(monkeypatch, name, value):
    monkeypatch.setenv(name, value)
    with pytest.raises(ValueError):
        NoShowConfig.from_environment(Settings())


def test_worker_recovers_after_failed_scan_and_stops(monkeypatch, caplog):
    async def scenario():
        stop = asyncio.Event()
        calls = []

        def sweep(_config):
            calls.append(True)
            if len(calls) == 1:
                raise RuntimeError("simulated database failure")
            stop.set()

        async def immediate_thread(function, *args):
            return function(*args)

        original_wait_for = asyncio.wait_for

        async def fast_wait(awaitable, timeout):
            assert timeout == 30
            return await original_wait_for(awaitable, timeout=0.001)

        monkeypatch.setattr(noshow_service, "sweep_no_shows", sweep)
        monkeypatch.setattr(asyncio, "to_thread", immediate_thread)
        monkeypatch.setattr(asyncio, "wait_for", fast_wait)
        await run_no_show_worker(stop, NoShowConfig())
        assert len(calls) == 2

    asyncio.run(scenario())
    assert "no_show_sweep_failed" in caplog.text


def test_lifespan_starts_and_joins_worker(monkeypatch):
    async def scenario():
        started = asyncio.Event()
        stopped = asyncio.Event()

        async def worker(stop, config):
            assert config == NoShowConfig()
            started.set()
            await stop.wait()
            stopped.set()

        monkeypatch.setattr(main, "run_no_show_worker", worker)
        monkeypatch.setattr(main, "settings", Settings())
        async with main.lifespan(main.app):
            await asyncio.wait_for(started.wait(), timeout=1)
            assert not stopped.is_set()
        assert stopped.is_set()

    asyncio.run(scenario())


def test_worker_can_stop_before_first_scan(monkeypatch):
    sweep = Mock()
    monkeypatch.setattr(noshow_service, "sweep_no_shows", sweep)

    async def scenario():
        stop = asyncio.Event()
        stop.set()
        await run_no_show_worker(stop, NoShowConfig())

    asyncio.run(scenario())
    sweep.assert_not_called()


def test_lifespan_runs_real_sweep_off_event_loop(sessions, monkeypatch):
    import threading

    async def scenario():
        processed = asyncio.Event()
        loop = asyncio.get_running_loop()
        main_thread = threading.get_ident()
        original = noshow_service.sweep_no_shows

        def sweep(config):
            assert threading.get_ident() != main_thread
            result = original(config, now=START + timedelta(minutes=15))
            loop.call_soon_threadsafe(processed.set)
            return result

        monkeypatch.setattr(noshow_service, "sweep_no_shows", sweep)
        monkeypatch.setattr(main, "settings", Settings())
        async with main.lifespan(main.app):
            await asyncio.wait_for(processed.wait(), timeout=3)

    asyncio.run(scenario())
    with sessions() as db:
        assert db.get(Booking, 1).status == "no_show"


def test_sweep_completes_attended_bookings_after_the_end(sessions):
    with sessions.begin() as db:
        booking = db.get(Booking, 1)
        booking.status = "checked_in"
        booking.checkin_at = START
    assert sweep_no_shows(NoShowConfig(), now=START + timedelta(minutes=119)) == []
    with sessions() as db:
        assert db.get(Booking, 1).status == "checked_in"
    assert sweep_no_shows(NoShowConfig(), now=START + timedelta(hours=2)) == []
    with sessions() as db:
        assert db.get(Booking, 1).status == "completed"
