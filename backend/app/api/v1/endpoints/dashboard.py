from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import LIBRARY_ROLES, get_current_user, require_roles
from app.api.errors import api_error
from app.api.v1.endpoints.bookings import _booking_read
from app.core.config import settings
from app.db.session import get_db
from app.models.booking import Booking
from app.models.campus import Campus
from app.models.count_event import CountEvent
from app.models.room import Room
from app.models.user import User
from app.schemas.booking import BookingRead
from app.schemas.dashboard import DashboardSummary
from app.services.dashboard_service import DashboardService, MAX_DASHBOARD_RANGE
from app.services.booking_service import _utc
from app.services.retention_service import RETENTION_DAYS

router = APIRouter()
LIBRARY_TIME_ZONE = ZoneInfo("Asia/Ho_Chi_Minh")


class PeopleFlowCampus(BaseModel):
    campus_code: str
    in_count: int
    out_count: int
    net_count: int


class PeopleFlowSummary(BaseModel):
    start_date: date
    end_date: date
    coverage_start_date: date | None
    coverage_end_date: date | None
    campus_code: str | None
    in_count: int
    out_count: int
    net_count: int
    by_campus: list[PeopleFlowCampus]


@router.get("/people-flow", response_model=PeopleFlowSummary)
def people_flow_summary(
    start_date: date = Query(),
    end_date: date = Query(),
    campus_code: str | None = Query(default=None, pattern=r"^(CS1|CS3)$"),
    _user: User = Depends(require_roles(*LIBRARY_ROLES)),
    db: Session = Depends(get_db),
) -> PeopleFlowSummary:
    if start_date > end_date or end_date - start_date >= timedelta(days=366):
        raise api_error(422, "invalid_time_range", "The time range must be positive and at most one year")
    start = datetime.combine(start_date, time.min, tzinfo=LIBRARY_TIME_ZONE).astimezone(timezone.utc)
    end = datetime.combine(end_date + timedelta(days=1), time.min, tzinfo=LIBRARY_TIME_ZONE).astimezone(timezone.utc)
    now = datetime.now(timezone.utc)
    coverage_start = max(start, now - timedelta(days=RETENTION_DAYS))
    coverage_end = min(end, now)
    has_coverage = coverage_start < coverage_end
    query = (
        select(Campus.code, CountEvent.direction, func.count(CountEvent.event_id))
        .select_from(CountEvent)
        .join(Room, Room.id == CountEvent.room_id)
        .outerjoin(Campus, Campus.campus_id == Room.campus_id)
        .where(CountEvent.event_time >= coverage_start, CountEvent.event_time < coverage_end)
        .group_by(Campus.code, CountEvent.direction)
    )
    if campus_code:
        query = query.where(Campus.code == campus_code)

    by_campus = {
        code: {"campus_code": code, "in_count": 0, "out_count": 0}
        for code in ((campus_code,) if campus_code else ("CS1", "CS3", "other"))
    }
    for code, direction, count in db.execute(query):
        key = code or "other"
        campus = by_campus.setdefault(key, {"campus_code": key, "in_count": 0, "out_count": 0})
        campus[f"{direction}_count"] = int(count)

    campuses = [
        PeopleFlowCampus(**values, net_count=values["in_count"] - values["out_count"])
        for values in by_campus.values()
    ]
    in_count = sum(item.in_count for item in campuses)
    out_count = sum(item.out_count for item in campuses)
    return PeopleFlowSummary(
        start_date=start_date,
        end_date=end_date,
        coverage_start_date=coverage_start.astimezone(LIBRARY_TIME_ZONE).date() if has_coverage else None,
        coverage_end_date=(coverage_end - timedelta(microseconds=1)).astimezone(LIBRARY_TIME_ZONE).date() if has_coverage else None,
        campus_code=campus_code,
        in_count=in_count,
        out_count=out_count,
        net_count=in_count - out_count,
        by_campus=campuses,
    )


@router.get("/summary", response_model=DashboardSummary)
def dashboard_summary(
    from_time: datetime | None = Query(default=None, alias="from"),
    to_time: datetime | None = Query(default=None, alias="to"),
    campus_code: str | None = Query(default=None, pattern=r"^(CS1|CS3)$"),
    _user: User = Depends(require_roles(*LIBRARY_ROLES)),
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
                and now - timedelta(minutes=15)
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
