from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.api.errors import api_error
from app.api.v1.endpoints.bookings import _booking_read
from app.core.config import settings
from app.db.session import get_db
from app.models.booking import Booking
from app.models.user import User
from app.schemas.booking import BookingRead
from app.schemas.dashboard import DashboardSummary
from app.services.dashboard_service import DashboardService, MAX_DASHBOARD_RANGE
from app.services.booking_service import _utc

router = APIRouter()


@router.get("/summary", response_model=DashboardSummary)
def dashboard_summary(
    from_time: datetime | None = Query(default=None, alias="from"),
    to_time: datetime | None = Query(default=None, alias="to"),
    campus_code: str | None = Query(default=None, pattern=r"^(CS1|CS3)$"),
    _user: User = Depends(require_roles("librarian", "admin")),
    db: Session = Depends(get_db),
) -> DashboardSummary:
    end = to_time or datetime.now(timezone.utc)
    start = from_time or end - timedelta(days=7)
    if start.tzinfo is None or start.utcoffset() is None or end.tzinfo is None or end.utcoffset() is None:
        raise api_error(422, "validation_error", "from and to must include a timezone")
    start = start.astimezone(timezone.utc)
    end = end.astimezone(timezone.utc)
    if start >= end or end - start > MAX_DASHBOARD_RANGE:
        raise api_error(422, "invalid_time_range", "The time range must be positive and at most 90 days")
    return DashboardSummary.model_validate(
        DashboardService.summary(db, start=start, end=end, campus_code=campus_code)
    )


class BookingNotice(BaseModel):
    id: str
    booking_id: int
    title: str
    message: str
    created_at: datetime


class PersonalDashboard(BaseModel):
    total_bookings: int
    completed: int
    no_shows: int
    attendance_rate: float | None
    upcoming: list[BookingRead]
    notifications: list[BookingNotice]


@router.get("/me", response_model=PersonalDashboard)
def personal_dashboard(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PersonalDashboard:
    now = datetime.now(timezone.utc)
    counts = dict(db.execute(
        select(Booking.status, func.count()).where(Booking.user_id == user.user_id)
        .group_by(Booking.status)
    ).all())
    completed = counts.get("completed", 0)
    attended = completed + counts.get("checked_in", 0)
    no_shows = counts.get("no_show", 0)
    upcoming = db.scalars(
        select(Booking).where(
            Booking.user_id == user.user_id,
            Booking.status.in_(["booked", "checked_in"]),
            Booking.end_time > now,
        ).order_by(Booking.start_time).limit(3)
    ).all()
    notifications = []
    recent = db.scalars(
        select(Booking).where(
            Booking.user_id == user.user_id,
            Booking.updated_at >= now - timedelta(days=7),
        ).order_by(Booking.updated_at.desc()).limit(50)
    ).all()
    for booking in recent:
        title = message = None
        if (user.notify_reminder and booking.status == "booked"
                and now - timedelta(minutes=settings.checkin_grace_minutes)
                < _utc(booking.start_time) <= now + timedelta(minutes=15)):
            title = "Nhắc lịch check-in"
            message = f"Lượt đặt #{booking.booking_id} sắp bắt đầu hoặc đang trong thời gian check-in."
        elif user.notify_release and booking.status == "no_show":
            title = "Lượt đặt đã được giải phóng"
            message = f"Lượt đặt #{booking.booking_id} không được check-in đúng hạn."
        if title:
            notifications.append(BookingNotice(
                id=f"{booking.booking_id}:{booking.status}",
                booking_id=booking.booking_id, title=title, message=message,
                created_at=_utc(booking.updated_at),
            ))
    return PersonalDashboard(
        total_bookings=sum(counts.values()), completed=completed, no_shows=no_shows,
        attendance_rate=round(attended / (attended + no_shows) * 100, 1)
        if attended + no_shows else None,
        upcoming=[_booking_read(db, booking) for booking in upcoming],
        notifications=notifications,
    )
