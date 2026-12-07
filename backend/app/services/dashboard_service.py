from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.booking import Booking
from app.models.campus import Campus
from app.models.room import Room
from app.services.occupancy_service import OccupancyService

MAX_DASHBOARD_RANGE = timedelta(days=90)


class DashboardService:
    @staticmethod
    def summary(
        db: Session, *, start: datetime, end: datetime, campus_code: str | None
    ) -> dict:
        current_rooms = OccupancyService.current_room_counts(db, campus=campus_code)
        confirmed = [
            row for row in current_rooms
            if row["current_count"] is not None and row["capacity_confirmed"]
        ]
        people = sum(row["current_count"] for row in confirmed)
        capacity = sum(row["capacity"] for row in confirmed)

        booking_query = (
            select(Booking.status, func.count(Booking.booking_id))
            .join(Room, Room.id == Booking.room_id)
            .outerjoin(Campus, Campus.campus_id == Room.campus_id)
            .where(Booking.start_time >= start, Booking.start_time < end)
        )
        if campus_code:
            booking_query = booking_query.where(Campus.code == campus_code)
        counts = dict(db.execute(booking_query.group_by(Booking.status)).all())

        active_rooms = select(func.count(Room.id)).outerjoin(
            Campus, Campus.campus_id == Room.campus_id
        ).where(Room.is_active.is_(True), Room.status == "active")
        if campus_code:
            active_rooms = active_rooms.where(Campus.code == campus_code)
        room_count = db.scalar(active_rooms) or 0

        # Compute clipped room time in Python so SQLite and PostgreSQL agree.
        used_query = select(Booking.start_time, Booking.end_time).select_from(Booking).join(
            Room, Room.id == Booking.room_id
        ).outerjoin(Campus, Campus.campus_id == Room.campus_id).where(
            Booking.status.in_(("booked", "checked_in", "completed")),
            Booking.start_time < end,
            Booking.end_time > start,
            Room.is_active.is_(True),
            Room.status == "active",
        )
        if campus_code:
            used_query = used_query.where(Campus.code == campus_code)
        intervals = db.execute(used_query).all()
        used_seconds = sum(
            (
                min(_as_utc(booking_end), end)
                - max(_as_utc(booking_start), start)
            ).total_seconds()
            for booking_start, booking_end in intervals
        )
        denominator = room_count * (end - start).total_seconds()

        return {
            "from_time": start,
            "to_time": end,
            "campus_code": campus_code,
            "current_people": people,
            "confirmed_capacity": capacity,
            "current_utilization_rate": round(people / capacity * 100, 1) if capacity else None,
            "booking_count": sum(counts.values()),
            "checkin_count": counts.get("checked_in", 0) + counts.get("completed", 0),
            "no_show_count": counts.get("no_show", 0),
            "utilization_rate": round(used_seconds / denominator * 100, 1)
            if denominator else None,
        }


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)
