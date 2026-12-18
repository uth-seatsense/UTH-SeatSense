from datetime import date, datetime, time, timedelta, timezone
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Path, Query
from sqlalchemy.orm import Session

from app.api.deps import LIBRARY_ROLES, require_roles
from app.api.errors import api_error
from app.core.config import settings
from app.db.session import get_db
from app.models.user import User
from app.schemas.booking import (
    AdminBookingCancelRead,
    AdminBookingCancelRequest,
    AdminBookingCompleteRead,
    AdminBookingListResponse,
    AdminBookingRead,
)
from app.services.booking_service import (
    BookingError,
    BookingService,
    staff_cancellation_reasons,
)

router = APIRouter()
LIBRARY_TIME_ZONE = ZoneInfo("Asia/Ho_Chi_Minh")


@router.get(
    "",
    response_model=AdminBookingListResponse,
    summary="List bookings for librarians",
)
def list_all_bookings(
    campus_code: str | None = Query(default=None, pattern=r"^(CS1|CS3)$"),
    booking_id: int | None = Query(default=None, gt=0),
    room_id: int | None = Query(default=None, gt=0),
    booking_date: date | None = Query(default=None, alias="date"),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    booking_status: Literal[
        "booked", "checked_in", "completed", "cancelled", "no_show"
    ] | None = Query(default=None, alias="status"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _user: User = Depends(require_roles(*LIBRARY_ROLES)),
    db: Session = Depends(get_db),
) -> AdminBookingListResponse:
    if (start_date is None) != (end_date is None):
        raise api_error(422, "invalid_time_range", "start_date and end_date must be supplied together")
    range_start = range_end = None
    if start_date is not None and end_date is not None:
        if start_date > end_date or end_date - start_date >= timedelta(days=366):
            raise api_error(422, "invalid_time_range", "The booking range must be positive and at most one year")
        range_start = datetime.combine(start_date, time.min, tzinfo=LIBRARY_TIME_ZONE).astimezone(timezone.utc)
        range_end = datetime.combine(end_date + timedelta(days=1), time.min, tzinfo=LIBRARY_TIME_ZONE).astimezone(timezone.utc)
    rows, total = BookingService(settings).list_for_admin(
        db,
        campus_code=campus_code,
        booking_id=booking_id,
        room_id=room_id,
        booking_date=booking_date,
        start_time=range_start,
        end_time=range_end,
        status=booking_status,
        limit=limit,
        offset=offset,
    )
    cancellation_reasons = staff_cancellation_reasons(
        db,
        [booking_id for booking_id, *_ in rows],
    )
    return AdminBookingListResponse(
        items=[
            AdminBookingRead(
                id=booking_id,
                room_id=room_id_value,
                room_code=room_code,
                room_name=room_name,
                campus_code=campus_code_value,
                user_display_name=user_display_name,
                user_email=user_email,
                participant_count=participant_count,
                status=booking_status,
                starts_at=starts_at,
                ends_at=ends_at,
                checkin_at=checkin_at,
                cancellation_reason=cancellation_reasons.get(booking_id),
            )
            for (
                booking_id,
                room_id_value,
                participant_count,
                booking_status,
                starts_at,
                ends_at,
                checkin_at,
                room_code,
                room_name,
                campus_code_value,
                user_display_name,
                user_email,
            ) in rows
        ],
        limit=limit,
        offset=offset,
        total=total,
    )


@router.post(
    "/{booking_id}/cancel",
    response_model=AdminBookingCancelRead,
    summary="Cancel a booking as staff",
    description=(
        "Bypasses the self-service cancellation cutoff. Only bookings that have "
        "not checked in or become no-show can be cancelled; the reason and actor "
        "are written to the audit log in the same transaction."
    ),
)
def cancel_booking_as_staff(
    payload: AdminBookingCancelRequest,
    booking_id: int = Path(gt=0),
    user: User = Depends(require_roles(*LIBRARY_ROLES)),
    db: Session = Depends(get_db),
) -> AdminBookingCancelRead:
    try:
        booking = BookingService(settings).cancel_by_staff(
            db,
            booking_id=booking_id,
            actor_id=user.user_id,
            reason=payload.reason,
        )
    except BookingError as error:
        raise api_error(error.status_code, error.code, error.message) from None
    return AdminBookingCancelRead(
        booking_id=booking.booking_id,
        status="cancelled",
        cancelled_at=booking.updated_at,
        handled_by_user_id=user.user_id,
        reason=payload.reason,
    )


@router.post(
    "/{booking_id}/complete",
    response_model=AdminBookingCompleteRead,
    summary="Complete a checked-in booking early as staff",
)
def complete_booking_as_staff(
    booking_id: int = Path(gt=0),
    user: User = Depends(require_roles(*LIBRARY_ROLES)),
    db: Session = Depends(get_db),
) -> AdminBookingCompleteRead:
    try:
        booking = BookingService(settings).complete_by_staff(
            db,
            booking_id=booking_id,
            actor_id=user.user_id,
        )
    except BookingError as error:
        raise api_error(error.status_code, error.code, error.message) from None
    return AdminBookingCompleteRead(
        booking_id=booking.booking_id,
        status="completed",
        completed_at=booking.updated_at,
        handled_by_user_id=user.user_id,
    )
