from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import Select, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.audit_log import AuditLog
from app.models.booking import Booking
from app.models.campus import Campus
from app.models.room import Room
from app.models.notification import Notification
from app.models.user import User
from app.services.notification_service import add_booking_notification
from app.schemas.booking import AvailabilitySlot, BookingCreate

ACTIVE_STATUSES = ("booked", "checked_in")
OVERLAP_CONSTRAINT = "no_overlapping_bookings"
LIBRARY_TZ = ZoneInfo("Asia/Ho_Chi_Minh")
SHIFT_STARTS = (time(7, 30), time(9, 30), time(11, 30), time(13, 30), time(15, 30), time(17, 30))
SHIFT_LENGTH = timedelta(hours=2)
CHECKIN_GRACE_MINUTES = 15
MAX_ADVANCE_DAYS = 7


def _checkin_deadline(booking: Booking, settings: Settings) -> datetime:
    """Return the first instant at which this booking's check-in window is closed."""
    start = _utc(booking.start_time)
    created = _utc(booking.created_at)
    if booking.booking_kind != "follow_up":
        # Pre-bookings always start their grace period at the session start.
        # Recompute this to correct legacy rows saved with the former deadline.
        return min(start + timedelta(minutes=CHECKIN_GRACE_MINUTES), _utc(booking.end_time))

    persisted_deadline = getattr(booking, "checkin_deadline", None)
    if persisted_deadline is not None:
        return _utc(persisted_deadline)
    checkin_started = _utc(booking.checkin_open_at or created)
    return min(checkin_started + timedelta(minutes=CHECKIN_GRACE_MINUTES), _utc(booking.end_time))


def _checkin_open_at(booking: Booking) -> datetime:
    """Pre-bookings open at session start; in-session bookings open immediately."""
    if booking.booking_kind != "follow_up":
        return _utc(booking.start_time)
    return _utc(booking.checkin_open_at or booking.created_at)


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


def _booking_local_date(booking: Booking) -> str:
    return _utc(booking.start_time).astimezone(LIBRARY_TZ).strftime("%d/%m/%Y")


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
        select(Booking).where(Booking.status == "booked").with_for_update()
    ).all()
    for booking in due:
        if current_time < _checkin_deadline(booking, settings):
            continue
        mark_booking_no_show(db, booking, current_time, settings)
    # Do not commit here: callers must commit no-show transitions atomically
    # with their own transaction (or explicitly commit them).


def mark_booking_no_show(
    db: Session, booking: Booking, now: datetime, settings: Settings
) -> None:
    """Apply the no-show transition and its audit/notification atomically."""
    if booking.status != "booked":
        return
    booking.status = "no_show"
    booking.no_show_at = _checkin_deadline(booking, settings)
    booking.updated_at = now
    db.add(AuditLog(actor_id=None, action="no_show", entity_type="booking", entity_id=booking.booking_id,
        changes={"status": {"old": "booked", "new": "no_show"}}, created_at=now))
    booking_date = _booking_local_date(booking)
    add_booking_notification(db, booking, notification_type="no_show",
        title="Lượt đặt chuyển thành vắng mặt",
        message=(f"Bạn đã quá hạn check-in. Lượt đặt ngày {booking_date} chuyển thành vắng mặt "
                 f"và phòng đã được giải phóng. Lượt đặt này vẫn tính vào quota trong ngày, "
                 f"nên bạn không thể đặt lượt khác cho ngày {booking_date}."),
        created_at=now, notify_staff=True,
        staff_title=f"No-show · Booking #{booking.booking_id}",
        staff_message="Quá hạn check-in; phòng đã được giải phóng.")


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
        requested_start = request.starts_at
        requested_end = request.ends_at
        local_start = requested_start.astimezone(LIBRARY_TZ)
        shift_start_local = datetime.combine(local_start.date(), local_start.timetz().replace(tzinfo=None), tzinfo=LIBRARY_TZ)
        if local_start.timetz().replace(tzinfo=None) not in SHIFT_STARTS or requested_end - requested_start != SHIFT_LENGTH:
            raise BookingError("invalid_booking_time", "Bookings must use one of the six fixed two-hour shifts", 422)
        shift_end_local = shift_start_local + SHIFT_LENGTH
        if local_start.date() > current_time.astimezone(LIBRARY_TZ).date() + timedelta(days=MAX_ADVANCE_DAYS):
            raise BookingError(
                "booking_advance_limit",
                "Booking must start within "
                f"{MAX_ADVANCE_DAYS} days",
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
        shift_start = shift_start_local.astimezone(timezone.utc)
        shift_end = shift_end_local.astimezone(timezone.utc)
        if current_time >= shift_end:
            raise BookingError("invalid_booking_time", "The selected shift has ended", 422)
        follow_up = current_time >= shift_start
        if follow_up:
            if shift_end - current_time < timedelta(minutes=5):
                raise BookingError("booking_too_late", "Bookings are closed within five minutes of shift end", 422)
            starts_at, ends_at = current_time, shift_end
        else:
            starts_at, ends_at = shift_start, shift_end
            if shift_start - current_time < timedelta(minutes=30):
                # Allowed; the response message is surfaced by the booking page.
                pass
        if request.participant_count > room.capacity:
            raise BookingError(
                "participant_limit_exceeded",
                "The group size exceeds the room capacity",
                422,
            )

        mark_due_no_shows(db, self.settings, now=current_time)
        conflict = db.scalar(
            _overlapping_bookings(
                room.id, starts_at, ends_at, gap_minutes=0,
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

        day_start = datetime.combine(local_start.date(), time.min, tzinfo=LIBRARY_TZ).astimezone(timezone.utc)
        day_end = day_start + timedelta(days=1)
        daily_count = db.scalar(
            select(func.count())
            .select_from(Booking)
            .where(
                Booking.user_id == user_id,
                Booking.start_time >= day_start,
                Booking.start_time < day_end,
                # A cancelled booking no longer consumes the student's daily
                # allowance; no-shows and completed/checked-in bookings do.
                Booking.status != "cancelled",
            )
        )
        if (daily_count or 0) >= 1:
            raise BookingError("daily_limit_exceeded", "Each student may book only once per day", 422)

        booking = Booking(
            user_id=user_id,
            room_id=room.id,
            start_time=starts_at,
            end_time=ends_at,
            participant_count=request.participant_count,
            student_code=request.student_code,
            purpose=request.purpose,
            status="booked",
            booking_kind="follow_up" if follow_up else "first",
            checkin_open_at=current_time if follow_up else shift_start,
            checkin_deadline=min(current_time + timedelta(minutes=CHECKIN_GRACE_MINUTES), shift_end)
            if follow_up
            else min(shift_start + timedelta(minutes=CHECKIN_GRACE_MINUTES), shift_end),
        )
        db.add(booking)
        try:
            db.flush()
            db.add(AuditLog(actor_id=user_id, action="create_booking", entity_type="booking", entity_id=booking.booking_id,
                changes={"status": {"old": None, "new": "booked"}, "kind": booking.booking_kind}, created_at=current_time))
            db.add(Notification(user_id=user_id, booking_id=booking.booking_id, notification_type="booking_created",
                title="Đặt phòng thành công", message=f"Hạn check-in: {booking.checkin_deadline.astimezone(LIBRARY_TZ):%H:%M}.", created_at=current_time))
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
            db.commit()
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
        booking_id: int | None,
        room_id: int | None,
        booking_date: date | None,
        status: str | None,
        limit: int,
        offset: int,
        start_time: datetime | None = None,
        end_time: datetime | None = None,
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
        if booking_id is not None:
            filters.append(Booking.booking_id == booking_id)
        if room_id is not None:
            filters.append(Booking.room_id == room_id)
        if booking_date is not None:
            day_start = datetime.combine(booking_date, time.min, tzinfo=LIBRARY_TZ).astimezone(timezone.utc)
            day_end = day_start + timedelta(days=1)
            filters.extend(
                (Booking.start_time >= day_start, Booking.start_time < day_end)
            )
        if start_time is not None:
            filters.append(Booking.start_time >= start_time)
        if end_time is not None:
            filters.append(Booking.start_time < end_time)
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
        booking_date = _booking_local_date(booking)
        add_booking_notification(db, booking, notification_type="staff_cancel",
            title="Thủ thư đã hủy lịch đặt của bạn",
            message=(f"Thủ thư đã hủy lịch đặt ngày {booking_date}. Lý do: {normalized_reason}. "
                     f"Lượt đặt ngày {booking_date} đã được hoàn trả; bạn có thể đặt lượt khác trong ngày này."),
            created_at=current_time, notify_staff=True,
            staff_title=f"Đã hủy · Booking #{booking.booking_id}",
            staff_message=f"Lý do: {normalized_reason}")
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
        booking.released_at = current_time
        booking.released_by = "staff"
        if start_time < current_time < previous_end_time:
            booking.end_time = current_time

        db.add(
            AuditLog(
                actor_id=actor_id,
                action="staff_early_release",
                entity_type="booking",
                entity_id=booking.booking_id,
                changes={"status": {"old": "checked_in", "new": "completed"}},
                created_at=current_time,
            )
        )
        add_booking_notification(db, booking, notification_type="staff_early_release",
            title="Thủ thư đã xác nhận trả phòng",
            message="Lượt sử dụng đã kết thúc; phòng hiện có thể được đặt lại.",
            created_at=current_time, notify_staff=True,
            staff_title=f"Đã xác nhận trả · Booking #{booking.booking_id}",
            staff_message="Phòng đã sẵn sàng cho lượt tiếp theo.")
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
        current_day = current_time.astimezone(LIBRARY_TZ).date()
        if day < current_day:
            raise BookingError("invalid_booking_date", "Date must not be in the past", 422)
        if day > current_day + timedelta(days=MAX_ADVANCE_DAYS):
            raise BookingError("booking_advance_limit", "Date exceeds booking advance limit", 422)
        slots: list[AvailabilitySlot] = []
        for shift_time in SHIFT_STARTS:
            shift_start = datetime.combine(day, shift_time, tzinfo=LIBRARY_TZ).astimezone(timezone.utc)
            shift_end = shift_start + SHIFT_LENGTH
            if shift_end <= current_time:
                continue
            active = db.scalars(select(Booking).where(
                Booking.room_id == room_id,
                Booking.status.in_(ACTIVE_STATUSES),
                Booking.start_time < shift_end,
                Booking.end_time > shift_start,
            )).all()
            occupying = [booking for booking in active if
                booking.status == "checked_in" or current_time <= _checkin_deadline(booking, self.settings)]
            for booking in occupying:
                slots.append(AvailabilitySlot(
                    starts_at=max(shift_start, _utc(booking.start_time)),
                    ends_at=min(shift_end, _utc(booking.end_time)),
                ))
            if not occupying and shift_end > current_time:
                # No busy interval is returned for a bright shift.
                continue
        return slots

    def availability(
        self, db: Session, *, room_id: int, day: date,
        now: datetime | None = None,
        refresh_no_shows: bool = True,
    ) -> list[AvailabilitySlot]:
        current_time = _utc(now or datetime.now(timezone.utc))
        current_day = current_time.astimezone(LIBRARY_TZ).date()
        if day < current_day:
            raise BookingError("invalid_booking_date", "Date must not be in the past", 422)
        if day > current_day + timedelta(days=MAX_ADVANCE_DAYS):
            raise BookingError("booking_advance_limit", "Date exceeds booking advance limit", 422)
        if refresh_no_shows:
            mark_due_no_shows(db, self.settings, now=current_time)
            db.commit()
        room = db.scalar(select(Room).where(
            Room.id == room_id, Room.is_active.is_(True), Room.status == "active",
            Room.room_type.in_(("topic_room", "group_study_room")),
        ))
        if room is None:
            raise BookingError("room_not_found", "Topic room does not exist", 404)
        slots: list[AvailabilitySlot] = []
        for shift_time in SHIFT_STARTS:
            shift_start = datetime.combine(day, shift_time, tzinfo=LIBRARY_TZ).astimezone(timezone.utc)
            shift_end = shift_start + SHIFT_LENGTH
            if shift_end <= current_time or shift_end - current_time < timedelta(minutes=5):
                continue
            active = db.scalars(select(Booking).where(
                Booking.room_id == room_id,
                Booking.status.in_(ACTIVE_STATUSES),
                Booking.start_time < shift_end,
                Booking.end_time > shift_start,
            )).all()
            occupied = any(
                booking.status == "checked_in" or current_time <= _checkin_deadline(booking, self.settings)
                for booking in active
            )
            if not occupied:
                slots.append(AvailabilitySlot(starts_at=shift_start, ends_at=shift_end))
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
        early_checked_in = booking.status == "checked_in" and current_time < _utc(booking.start_time)
        if booking.status != "booked" and not early_checked_in:
            raise BookingError("booking_not_active", "This booking cannot be cancelled", 409)
        cancel_deadline = _checkin_deadline(booking, self.settings) - timedelta(microseconds=1)
        if current_time >= cancel_deadline or (booking.status == "checked_in" and not early_checked_in):
            raise BookingError(
                "booking_cancel_window_closed",
                "The booking can no longer be cancelled online",
                409,
            )
        booking.status = "cancelled"
        if early_checked_in:
            booking.checkin_at = None
        booking.updated_at = current_time
        db.add(AuditLog(actor_id=user_id, action="cancel_booking", entity_type="booking", entity_id=booking_id,
            changes={"status": {"old": "checked_in" if early_checked_in else "booked", "new": "cancelled"}}, created_at=current_time))
        booking_date = _booking_local_date(booking)
        add_booking_notification(
            db,
            booking,
            notification_type="booking_cancelled",
            title="Bạn đã hủy lượt đặt phòng thành công",
            message=(f"Lượt đặt ngày {booking_date} đã được hủy và phòng đã được giải phóng. "
                     f"Quota đặt phòng ngày {booking_date} đã được hoàn trả; bạn có thể đặt lượt khác trong ngày này."),
            created_at=current_time,
            notify_staff=True,
            staff_title=f"Sinh viên đã hủy · Booking #{booking.booking_id}",
            staff_message=(f"Sinh viên đã chủ động hủy lượt đặt ngày {booking_date}; "
                           f"quota trong ngày đã được hoàn trả."),
        )
        db.commit()

    def complete_by_student(self, db: Session, *, user_id: int, booking_id: int,
                            now: datetime | None = None) -> Booking:
        current_time = _utc(now or datetime.now(timezone.utc))
        booking = db.scalar(select(Booking).where(
            Booking.booking_id == booking_id).with_for_update())
        if booking is None:
            raise BookingError("booking_not_found", "Booking does not exist", 404)
        if booking.user_id != user_id:
            raise BookingError("forbidden", "This booking belongs to another user", 403)
        if booking.status != "checked_in":
            raise BookingError("booking_not_checked_in", "Only checked-in bookings can be returned", 409)
        booking.status = "completed"
        before_shift = current_time < _utc(booking.start_time)
        if before_shift:
            booking.status = "cancelled"
        elif current_time > _utc(booking.start_time):
            booking.end_time = min(current_time, _utc(booking.end_time))
        booking.updated_at = current_time
        booking.released_at = current_time
        booking.released_by = "student"
        db.add(AuditLog(actor_id=user_id, action="cancel_booking" if before_shift else "early_release", entity_type="booking", entity_id=booking_id,
            changes={"status": {"old": "checked_in", "new": booking.status}, "released_by": "student"}, created_at=current_time))
        add_booking_notification(db, booking, notification_type="early_release",
            title="Phòng đã được trả", message="Lượt đặt đã kết thúc và phòng hiện có thể được đặt lại.",
            created_at=current_time, notify_staff=True,
            staff_title=f"Đã trả phòng · Booking #{booking.booking_id}",
            staff_message="Phòng đã sẵn sàng cho lượt tiếp theo.")
        db.commit()
        db.refresh(booking)
        return booking
