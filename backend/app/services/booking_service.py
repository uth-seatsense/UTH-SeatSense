from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import Select, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.audit_log import AuditLog
from app.models.booking import Booking
from app.models.campus import Campus
from app.models.room import Room
from app.models.user import User
from app.schemas.booking import AvailabilitySlot, BookingCreate

ACTIVE_STATUSES = ("booked", "checked_in")
OVERLAP_CONSTRAINT = "no_overlapping_bookings"
MAX_AVAILABILITY_INTERVALS = 100


def _overlapping_bookings(
    room_id: int, starts_at: datetime, ends_at: datetime, *, gap_minutes: int
) -> Select[tuple[Booking]]:
    gap = timedelta(minutes=gap_minutes)
    return select(Booking).where(
        Booking.room_id == room_id,
        Booking.status.in_(ACTIVE_STATUSES),
        Booking.start_time < ends_at + gap,
        Booking.end_time > starts_at - gap,
    )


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


def staff_cancellation_reasons(
    db: Session, booking_ids: list[int]
) -> dict[int, str]:
    if not booking_ids:
        return {}
    entries = db.execute(
        select(AuditLog.entity_id, AuditLog.detail)
        .where(
            AuditLog.entity_type == "booking",
            AuditLog.entity_id.in_(booking_ids),
            AuditLog.action == "staff_cancel_booking",
        )
        .order_by(AuditLog.created_at.asc(), AuditLog.log_id.asc())
    ).all()
    return {
        entity_id: detail
        for entity_id, detail in entries
        if entity_id is not None and detail is not None
    }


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
        conflict = db.scalar(
            _overlapping_bookings(
                room.id, starts_at, ends_at,
                gap_minutes=self.settings.booking_gap_minutes,
            )
            .with_only_columns(Booking.booking_id)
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
        refresh_no_shows: bool = True,
    ) -> tuple[list[Booking], int]:
        if refresh_no_shows:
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

    def list_for_admin(
        self,
        db: Session,
        *,
        campus_code: str | None,
        room_id: int | None,
        booking_date: date | None,
        status: str | None,
        limit: int,
        offset: int,
    ) -> tuple[list[tuple], int]:
        query = (
            select(
                Booking.booking_id,
                Booking.room_id,
                Booking.participant_count,
                Booking.status,
                Booking.start_time,
                Booking.end_time,
                Booking.checkin_at,
                Room.code,
                Room.name,
                Campus.code,
                User.display_name,
                User.email,
            )
            .join(Room, Room.id == Booking.room_id)
            .join(User, User.user_id == Booking.user_id)
            .outerjoin(Campus, Campus.campus_id == Room.campus_id)
        )
        count_query = (
            select(func.count(Booking.booking_id))
            .join(Room, Room.id == Booking.room_id)
            .join(User, User.user_id == Booking.user_id)
            .outerjoin(Campus, Campus.campus_id == Room.campus_id)
        )
        filters = []
        if campus_code is not None:
            filters.append(Campus.code == campus_code)
        if room_id is not None:
            filters.append(Booking.room_id == room_id)
        if booking_date is not None:
            day_start = datetime.combine(booking_date, time.min, tzinfo=timezone.utc)
            day_end = day_start + timedelta(days=1)
            filters.extend(
                (Booking.start_time >= day_start, Booking.start_time < day_end)
            )
        if status is not None:
            filters.append(Booking.status == status)
        if filters:
            query = query.where(*filters)
            count_query = count_query.where(*filters)
        total = db.scalar(count_query) or 0
        rows = db.execute(
            query.order_by(Booking.start_time.asc(), Booking.booking_id.asc())
            .limit(limit)
            .offset(offset)
        ).all()
        return list(rows), total

    def cancel_by_staff(
        self,
        db: Session,
        *,
        booking_id: int,
        actor_id: int,
        reason: str,
        now: datetime | None = None,
    ) -> Booking:
        current_time = _utc(now or datetime.now(timezone.utc))
        normalized_reason = reason.strip()
        if not normalized_reason:
            raise BookingError(
                "invalid_cancel_reason", "A cancellation reason is required", 422
            )
        booking = db.scalar(
            select(Booking)
            .where(Booking.booking_id == booking_id)
            .with_for_update()
        )
        if booking is None:
            raise BookingError("booking_not_found", "Booking does not exist", 404)
        if booking.checkin_at is not None or booking.status == "checked_in":
            raise BookingError(
                "booking_already_checked_in",
                "A booking that has checked in cannot be cancelled by staff",
                409,
            )
        if booking.no_show_at is not None or booking.status == "no_show":
            raise BookingError(
                "booking_already_no_show",
                "A no-show booking cannot be cancelled by staff",
                409,
            )
        if booking.status != "booked":
            raise BookingError(
                "booking_not_cancellable",
                "Only an active, not-yet-checked-in booking can be cancelled",
                409,
            )

        booking.status = "cancelled"
        booking.updated_at = current_time
        db.add(
            AuditLog(
                actor_id=actor_id,
                action="staff_cancel_booking",
                entity_type="booking",
                entity_id=booking.booking_id,
                changes={
                    "status": {"old": "booked", "new": "cancelled"},
                    "reason": normalized_reason,
                },
                created_at=current_time,
                detail=normalized_reason,
            )
        )
        try:
            db.commit()
        except Exception:
            db.rollback()
            raise
        db.refresh(booking)
        return booking

    def complete_by_staff(
        self,
        db: Session,
        *,
        booking_id: int,
        actor_id: int,
        now: datetime | None = None,
    ) -> Booking:
        current_time = _utc(now or datetime.now(timezone.utc))
        booking = db.scalar(
            select(Booking)
            .where(Booking.booking_id == booking_id)
            .with_for_update()
        )
        if booking is None:
            raise BookingError("booking_not_found", "Booking does not exist", 404)
        if booking.status != "checked_in":
            raise BookingError(
                "booking_not_checked_in",
                "Only checked-in bookings can be completed early",
                409,
            )

        previous_end_time = _utc(booking.end_time)
        start_time = _utc(booking.start_time)
        booking.status = "completed"
        booking.updated_at = current_time
        if start_time < current_time < previous_end_time:
            booking.end_time = current_time

        db.add(
            AuditLog(
                actor_id=actor_id,
                action="staff_complete_booking",
                entity_type="booking",
                entity_id=booking.booking_id,
                changes={"status": {"old": "checked_in", "new": "completed"}},
                created_at=current_time,
            )
        )
        try:
            db.commit()
        except Exception:
            db.rollback()
            raise
        db.refresh(booking)
        return booking

    def occupied_intervals(
        self, db: Session, *, room_id: int, day: date,
        now: datetime | None = None,
    ) -> list[AvailabilitySlot]:
        current_time = _utc(now or datetime.now(timezone.utc))
        room = db.scalar(select(Room).where(
            Room.id == room_id, Room.is_active.is_(True), Room.status == "active"
        ))
        if room is None:
            raise BookingError("room_not_found", "Room does not exist", 404)
        if room.room_type not in ("topic_room", "group_study_room"):
            raise BookingError("room_not_bookable", "This room cannot be reserved", 422)
        if day < current_time.date():
            raise BookingError("invalid_booking_date", "Date must not be in the past", 422)
        if day > (current_time + timedelta(
            days=self.settings.booking_max_advance_days
        )).date():
            raise BookingError("booking_advance_limit", "Date exceeds booking advance limit", 422)

        start = datetime.combine(day, time.min, tzinfo=timezone.utc)
        end = start + timedelta(days=1)
        occupied = db.scalars(
            _overlapping_bookings(
                room_id, start, end, gap_minutes=self.settings.booking_gap_minutes
            )
            # Match create()'s no-show expiry without writing during a GET.
            .where(
                (Booking.status != "booked")
                | (Booking.start_time > current_time - timedelta(
                    minutes=self.settings.checkin_grace_minutes
                ))
            )
            .order_by(Booking.start_time, Booking.booking_id)
            .limit(MAX_AVAILABILITY_INTERVALS + 1)
        ).all()
        if len(occupied) > MAX_AVAILABILITY_INTERVALS:
            raise BookingError(
                "availability_limit_exceeded",
                "Too many occupied intervals; availability cannot be safely returned",
                422,
            )
        gap = timedelta(minutes=self.settings.booking_gap_minutes)
        slots: list[AvailabilitySlot] = []
        for booking in occupied:
            busy_start = max(start, _utc(booking.start_time) - gap)
            busy_end = min(end, _utc(booking.end_time) + gap)
            if slots and busy_start <= slots[-1].ends_at:
                slots[-1].ends_at = max(slots[-1].ends_at, busy_end)
            else:
                slots.append(AvailabilitySlot(starts_at=busy_start, ends_at=busy_end))
        return slots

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
