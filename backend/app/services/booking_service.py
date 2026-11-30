from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.booking import Booking
from app.models.room import Room
from app.models.user import User
from app.schemas.booking import AvailabilitySlot, BookingCreate

ACTIVE_STATUSES = ("booked", "checked_in")
OVERLAP_CONSTRAINT = "no_overlapping_bookings"


class BookingError(Exception):
    def __init__(self, code: str, message: str, status_code: int = 409):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


def _utc(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _constraint_name(error: IntegrityError) -> str | None:
    """Read the PostgreSQL constraint name without depending on driver text."""
    orig = error.orig
    diag = getattr(orig, "diag", None)
    name = getattr(diag, "constraint_name", None)
    if name:
        return name
    # SQLite/in-memory tests and alternate psycopg error wrappers expose only text.
    message = str(orig)
    return OVERLAP_CONSTRAINT if OVERLAP_CONSTRAINT in message else None


def mark_due_no_shows(
    db: Session, settings: Settings, *, now: datetime | None = None
) -> None:
    current_time = now or datetime.now(timezone.utc)
    due = db.scalars(
        select(Booking).where(
            Booking.status == "booked",
            Booking.start_time
            <= current_time - timedelta(minutes=settings.checkin_grace_minutes),
        )
    ).all()
    for booking in due:
        booking.status = "no_show"
        booking.no_show_at = current_time
    # Do not commit here: callers must commit no-show transitions atomically
    # with their own transaction (or explicitly commit them).


class BookingService:
    def __init__(self, settings: Settings):
        self.settings = settings

    def create(
        self,
        db: Session,
        *,
        user_id: int,
        request: BookingCreate,
        now: datetime | None = None,
    ) -> Booking:
        current_time = now or datetime.now(timezone.utc)
        starts_at = request.starts_at
        ends_at = request.ends_at
        duration = ends_at - starts_at

        if starts_at <= current_time:
            raise BookingError("invalid_booking_time", "Booking must start in the future", 422)
        if duration < timedelta(minutes=self.settings.booking_min_duration_minutes) or (
            duration > timedelta(minutes=self.settings.booking_max_duration_minutes)
        ):
            raise BookingError(
                "invalid_booking_duration",
                "Booking duration must be between "
                f"{self.settings.booking_min_duration_minutes} and "
                f"{self.settings.booking_max_duration_minutes} minutes",
                422,
            )
        if starts_at > current_time + timedelta(days=self.settings.booking_max_advance_days):
            raise BookingError(
                "booking_advance_limit",
                "Booking must start within "
                f"{self.settings.booking_max_advance_days} days",
                422,
            )

        user = db.scalar(
            select(User).where(User.user_id == user_id).with_for_update()
        )
        if user is None or not user.is_active:
            raise BookingError("account_inactive", "The account is not active", 403)

        room = db.scalar(
            select(Room)
            .where(
                Room.id == request.room_id,
                Room.is_active.is_(True),
                Room.status == "active",
            )
            .with_for_update()
        )
        if room is None:
            raise BookingError("room_not_found", "Room does not exist", 404)
        if room.room_type not in ("topic_room", "group_study_room"):
            raise BookingError(
                "room_not_bookable",
                "Only topic rooms can be booked; free study areas cannot be reserved",
                422,
            )
        if request.participant_count > room.capacity:
            raise BookingError(
                "participant_limit_exceeded",
                "The group size exceeds the room capacity",
                422,
            )

        mark_due_no_shows(db, self.settings, now=current_time)
        gap = timedelta(minutes=self.settings.booking_gap_minutes)
        conflict = db.scalar(
            select(Booking.booking_id)
            .where(
                Booking.room_id == room.id,
                Booking.status.in_(ACTIVE_STATUSES),
                Booking.start_time < ends_at + gap,
                Booking.end_time > starts_at - gap,
            )
            .limit(1)
        )
        if conflict is not None:
            raise BookingError(
                "booking_conflict",
                "This room is already booked during that time",
                409,
            )

        day_start = starts_at.replace(hour=0, minute=0, second=0, microsecond=0)
        day_end = day_start + timedelta(days=1)
        daily_count = db.scalar(
            select(func.count())
            .select_from(Booking)
            .where(
                Booking.user_id == user_id,
                Booking.start_time >= day_start,
                Booking.start_time < day_end,
                Booking.status.in_(("booked", "checked_in", "completed")),
            )
        )
        if (daily_count or 0) >= self.settings.booking_max_per_day:
            raise BookingError(
                "daily_limit_exceeded",
                "Only one booking per person per day is allowed",
                422,
            )

        booking = Booking(
            user_id=user_id,
            room_id=room.id,
            start_time=starts_at,
            end_time=ends_at,
            participant_count=request.participant_count,
            student_code=request.student_code,
            purpose=request.purpose,
            status="booked",
        )
        db.add(booking)
        try:
            db.commit()
        except IntegrityError as exc:
            db.rollback()
            if _constraint_name(exc) == OVERLAP_CONSTRAINT:
                raise BookingError(
                    "booking_conflict",
                    "This room is already booked during that time",
                    409,
                ) from None
            raise
        db.refresh(booking)
        return booking

    def list_for_user(
        self,
        db: Session,
        *,
        user_id: int,
        limit: int,
        offset: int,
        now: datetime | None = None,
    ) -> tuple[list[Booking], int]:
        mark_due_no_shows(db, self.settings, now=now)
        query = select(Booking).where(Booking.user_id == user_id)
        total = db.scalar(
            select(func.count()).select_from(Booking).where(Booking.user_id == user_id)
        ) or 0
        items = db.scalars(
            query.order_by(Booking.start_time.desc(), Booking.booking_id.desc())
            .limit(limit)
            .offset(offset)
        ).all()
        return items, total

    def availability(
        self, db: Session, *, room_id: int, day: date
    ) -> list[AvailabilitySlot]:
        room = db.scalar(
            select(Room).where(
                Room.id == room_id,
                Room.is_active.is_(True),
                Room.status == "active",
                Room.room_type.in_(("topic_room", "group_study_room")),
            )
        )
        if room is None:
            raise BookingError("room_not_found", "Topic room does not exist", 404)
        start = datetime.combine(day, time.min, tzinfo=timezone.utc)
        end = start + timedelta(days=1)
        occupied = db.scalars(
            select(Booking)
            .where(
                Booking.room_id == room_id,
                Booking.status.in_(ACTIVE_STATUSES),
                Booking.start_time < end,
                Booking.end_time > start,
            )
            .order_by(Booking.start_time)
        ).all()
        gap = timedelta(minutes=self.settings.booking_gap_minutes)
        cursor = start
        slots: list[AvailabilitySlot] = []
        for booking in occupied:
            busy_start = max(start, _utc(booking.start_time) - gap)
            busy_end = min(end, _utc(booking.end_time) + gap)
            if busy_start > cursor and busy_start - cursor >= timedelta(
                minutes=self.settings.booking_min_duration_minutes
            ):
                slots.append(AvailabilitySlot(starts_at=cursor, ends_at=busy_start))
            cursor = max(cursor, busy_end)
        if end - cursor >= timedelta(minutes=self.settings.booking_min_duration_minutes):
            slots.append(AvailabilitySlot(starts_at=cursor, ends_at=end))
        return slots

    def cancel(
        self,
        db: Session,
        *,
        user_id: int,
        booking_id: int,
        now: datetime | None = None,
    ) -> None:
        current_time = now or datetime.now(timezone.utc)
        booking = db.scalar(
            select(Booking)
            .where(Booking.booking_id == booking_id)
            .with_for_update()
        )
        if booking is None:
            raise BookingError("booking_not_found", "Booking does not exist", 404)
        if booking.user_id != user_id:
            raise BookingError("forbidden", "This booking belongs to another user", 403)
        if booking.status != "booked":
            raise BookingError("booking_not_active", "This booking cannot be cancelled", 409)
        if _utc(booking.start_time) - current_time < timedelta(
            minutes=self.settings.booking_cancel_cutoff_minutes
        ):
            raise BookingError(
                "booking_cancel_window_closed",
                "The booking can no longer be cancelled online",
                409,
            )
        booking.status = "cancelled"
        db.commit()
