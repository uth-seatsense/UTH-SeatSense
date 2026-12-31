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
from app.models.audit_log import AuditLog
from app.models.check_in import CheckIn
from app.services.booking_service import CHECKIN_GRACE_MINUTES, _checkin_deadline, _utc, mark_booking_no_show
from app.services.notification_service import add_booking_notification

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class NoShowConfig:
    timeout_minutes: int = 15
    scan_seconds: int = 30

    def __post_init__(self) -> None:
        if self.timeout_minutes != CHECKIN_GRACE_MINUTES:
            raise ValueError("timeout_minutes must be 15")
        if not 30 <= self.scan_seconds <= 60:
            raise ValueError("scan_seconds must be between 30 and 60")

    @classmethod
    def from_environment(cls, settings: Settings) -> "NoShowConfig":
        timeout = int(os.getenv("NOSHOW_TIMEOUT_MINUTES", str(CHECKIN_GRACE_MINUTES)))
        interval = int(os.getenv("NOSHOW_SCAN_INTERVAL_SECONDS", "30"))
        if not 1 <= timeout <= 60:
            raise ValueError("NOSHOW_TIMEOUT_MINUTES must be between 1 and 60")
        if timeout != CHECKIN_GRACE_MINUTES:
            raise ValueError("NOSHOW_TIMEOUT_MINUTES must be 15")
        if not 30 <= interval <= 60:
            raise ValueError("NOSHOW_SCAN_INTERVAL_SECONDS must be between 30 and 60")
        return cls(timeout_minutes=timeout, scan_seconds=interval)


def mark_no_shows(
    db: Session, *, timeout_minutes: int, now: datetime | None = None
) -> list[int]:
    """Update atomically; the caller owns commit/rollback and success logging."""
    if timeout_minutes != CHECKIN_GRACE_MINUTES:
        raise ValueError("timeout_minutes must be 15")
    current_time = _utc(now or datetime.now(timezone.utc))
    successful_checkin_exists = exists().where(
        CheckIn.booking_id == Booking.booking_id,
        CheckIn.status == "success",
    )
    due = db.scalars(select(Booking).where(
        Booking.status == "booked",
        Booking.checkin_at.is_(None),
        ~successful_checkin_exists,
    ).with_for_update()).all()
    ids = []
    for booking in due:
        deadline = _checkin_deadline(booking, Settings(checkin_grace_minutes=CHECKIN_GRACE_MINUTES))
        if current_time >= deadline:
            mark_booking_no_show(db, booking, current_time,
                Settings(checkin_grace_minutes=CHECKIN_GRACE_MINUTES))
            ids.append(booking.booking_id)
    return ids


def sweep_no_shows(config: NoShowConfig, *, now: datetime | None = None) -> list[int]:
    current_time = _utc(now or datetime.now(timezone.utc))
    with get_session_factory()() as db:
        with db.begin():
            booking_ids = mark_no_shows(
                db, timeout_minutes=config.timeout_minutes, now=current_time
            )
            completed = db.scalars(select(Booking).where(
                Booking.status == "checked_in", Booking.end_time <= current_time
            ).with_for_update()).all()
            for booking in completed:
                booking.status = "completed"
                booking.updated_at = current_time
                db.add(AuditLog(actor_id=None, action="auto_complete", entity_type="booking",
                    entity_id=booking.booking_id,
                    changes={"status": {"old": "checked_in", "new": "completed"}},
                    created_at=current_time))
                add_booking_notification(db, booking, notification_type="auto_complete",
                    title="Ca đặt đã kết thúc", message="Ca sử dụng phòng đã tự động kết thúc.",
                    created_at=current_time, notify_staff=True,
                    staff_title=f"Ca kết thúc · Booking #{booking.booking_id}",
                    staff_message="Ca tự kết thúc theo giờ đóng cửa.")
            reminder_candidates = db.scalars(select(Booking).where(
                Booking.status == "booked", Booking.reminder_sent.is_(False)
            ).with_for_update()).all()
            reminders = [
                booking for booking in reminder_candidates
                if current_time < _checkin_deadline(
                    booking, Settings(checkin_grace_minutes=CHECKIN_GRACE_MINUTES)
                ) <= current_time + timedelta(minutes=5)
            ]
            for booking in reminders:
                booking.reminder_sent = True
                add_booking_notification(db, booking, notification_type="checkin_reminder",
                    title="Sắp hết hạn check-in", message="Lượt đặt sắp hết hạn check-in; vui lòng xử lý theo quy trình.",
                    created_at=current_time, notify_staff=True,
                    staff_title=f"Sắp đến hạn check-in · Booking #{booking.booking_id}",
                    staff_message="Theo dõi check-in; hệ thống tự chuyển no-show khi hết hạn.")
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
