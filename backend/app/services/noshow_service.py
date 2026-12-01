import asyncio
import logging
import os
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import exists, select, update
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.session import get_session_factory
from app.models.booking import Booking
from app.models.check_in import CheckIn
from app.services.booking_service import _utc

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class NoShowConfig:
    timeout_minutes: int = 10
    scan_seconds: int = 30

    @classmethod
    def from_environment(cls, settings: Settings) -> "NoShowConfig":
        timeout = int(os.getenv("NOSHOW_TIMEOUT_MINUTES", str(settings.checkin_grace_minutes)))
        interval = int(os.getenv("NOSHOW_SCAN_INTERVAL_SECONDS", "30"))
        if not 1 <= timeout <= 60:
            raise ValueError("NOSHOW_TIMEOUT_MINUTES must be between 1 and 60")
        if timeout != settings.checkin_grace_minutes:
            raise ValueError("NOSHOW_TIMEOUT_MINUTES must equal CHECKIN_GRACE_MINUTES")
        if not 30 <= interval <= 60:
            raise ValueError("NOSHOW_SCAN_INTERVAL_SECONDS must be between 30 and 60")
        return cls(timeout_minutes=timeout, scan_seconds=interval)


def mark_no_shows(
    db: Session, *, timeout_minutes: int, now: datetime | None = None
) -> list[int]:
    """Update atomically; the caller owns commit/rollback and success logging."""
    if not 1 <= timeout_minutes <= 60:
        raise ValueError("timeout_minutes must be between 1 and 60")
    current_time = _utc(now or datetime.now(timezone.utc))
    successful_checkin = exists(
        select(CheckIn.checkin_id).where(
            CheckIn.booking_id == Booking.booking_id,
            CheckIn.status == "success",
        )
    )
    # PostgreSQL rechecks this predicate after waiting on a concurrent row update.
    statement = (
        update(Booking)
        .where(
            Booking.status == "booked",
            Booking.checkin_at.is_(None),
            ~successful_checkin,
            Booking.start_time <= current_time - timedelta(minutes=timeout_minutes),
        )
        .values(status="no_show", no_show_at=current_time, updated_at=current_time)
        .returning(Booking.booking_id)
        .execution_options(synchronize_session=False)
    )
    return list(db.scalars(statement))


def sweep_no_shows(config: NoShowConfig, *, now: datetime | None = None) -> list[int]:
    current_time = _utc(now or datetime.now(timezone.utc))
    with get_session_factory()() as db:
        with db.begin():
            booking_ids = mark_no_shows(
                db, timeout_minutes=config.timeout_minutes, now=current_time
            )
            db.execute(
                update(Booking).where(
                    Booking.status == "checked_in",
                    Booking.end_time <= current_time,
                ).values(status="completed", updated_at=current_time)
            )
    for booking_id in booking_ids:
        logger.info(
            "booking_no_show booking_id=%s processed_at=%s",
            booking_id,
            current_time.isoformat(),
        )
    return booking_ids


async def run_no_show_worker(stop: asyncio.Event, config: NoShowConfig) -> None:
    logger.info("no_show_worker_started scan_seconds=%s", config.scan_seconds)
    try:
        while not stop.is_set():
            try:
                await asyncio.to_thread(sweep_no_shows, config)
            except Exception:
                # Do not expose connection strings or SQL parameters in worker logs.
                logger.error("no_show_sweep_failed; retrying on the next scan")
            try:
                await asyncio.wait_for(stop.wait(), timeout=config.scan_seconds)
            except asyncio.TimeoutError:
                pass
    finally:
        logger.info("no_show_worker_stopped")
