from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Path, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import LIBRARY_ROLES, require_roles
from app.api.errors import api_error
from app.core.config import settings
from app.db.session import get_db
from app.models.campus import Campus
from app.models.room import Room
from app.models.occupancy_record import OccupancyRecord
from app.models.user import User
from app.schemas.booking import RoomAvailabilityRead
from app.schemas.dashboard import OccupancyHistory, OccupancyHistoryRecord
from app.schemas.cv_count import ErrorEnvelope
from app.schemas.room import (
    RoomAdminRead,
    RoomCreate,
    RoomListResponse,
    RoomRead,
    RoomUpdate,
)
from app.services.booking_service import BookingError, BookingService
from app.services.room_service import RoomService

router = APIRouter()


@router.get("/{room_id}/occupancy/history", response_model=OccupancyHistory)
def occupancy_history(
    room_id: int = Path(gt=0),
    start_time: datetime = Query(),
    end_time: datetime = Query(),
    interval: int = Query(default=15, ge=1, le=1440),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    _user: User = Depends(require_roles(*LIBRARY_ROLES)),
    db: Session = Depends(get_db),
) -> OccupancyHistory:
    if any(value.tzinfo is None or value.utcoffset() is None for value in (start_time, end_time)):
        raise api_error(422, "validation_error", "start_time and end_time must include a timezone")
    start_time = start_time.astimezone(timezone.utc)
    end_time = end_time.astimezone(timezone.utc)
    if start_time >= end_time or end_time - start_time > timedelta(days=90):
        raise api_error(422, "invalid_time_range", "The time range must be positive and at most 90 days")
    room = db.scalar(select(Room).where(Room.id == room_id))
    if room is None:
        raise api_error(404, "room_not_found", "Room does not exist")
    filters = (
        OccupancyRecord.room_id == room_id,
        OccupancyRecord.recorded_at >= start_time,
        OccupancyRecord.recorded_at < end_time,
    )
    records = db.scalars(
        select(OccupancyRecord).where(*filters)
        .order_by(OccupancyRecord.recorded_at, OccupancyRecord.id)
        .limit(50001)
    ).all()
    if len(records) > 50000:
        raise api_error(422, "history_too_large", "Narrow the time range or increase interval")
    averages = db.execute(
        select(func.avg(OccupancyRecord.current_count), func.avg(OccupancyRecord.density_ratio))
        .where(*filters)
    ).one()
    # Keep the latest observation in each chart bucket; interval is in minutes.
    buckets: dict[int, OccupancyRecord] = {}
    for record in records:
        recorded_at = record.recorded_at
        if recorded_at.tzinfo is None or recorded_at.utcoffset() is None:
            recorded_at = recorded_at.replace(tzinfo=timezone.utc)
        bucket = int((recorded_at - start_time).total_seconds() // (interval * 60))
        buckets[bucket] = record
    points = [buckets[key] for key in sorted(buckets)]
    return OccupancyHistory(
        room_id=room_id, room_code=room.code, start_time=start_time, end_time=end_time,
        records=[OccupancyHistoryRecord.model_validate(record) for record in points[offset:offset + limit]],
        limit=limit, offset=offset, total=len(points),
        average_count=float(averages[0]) if averages[0] is not None else None,
        average_density_ratio=float(averages[1]) if averages[1] is not None else None,
    )


@router.post(
    "",
    response_model=RoomAdminRead,
    status_code=201,
    summary="Create a room (staff only)",
    responses={
        400: {"model": ErrorEnvelope, "description": "Malformed JSON"},
        401: {"model": ErrorEnvelope, "description": "Invalid bearer token"},
        403: {"model": ErrorEnvelope, "description": "Staff role required"},
        409: {"model": ErrorEnvelope, "description": "Room code already exists"},
        422: {"model": ErrorEnvelope, "description": "Invalid room or campus"},
        503: {"model": ErrorEnvelope, "description": "Database unavailable"},
    },
)
def create_room(
    payload: RoomCreate,
    user: User = Depends(require_roles(*LIBRARY_ROLES)),
    db: Session = Depends(get_db),
) -> RoomAdminRead:
    return RoomService.create(db, payload, actor_id=user.user_id)


@router.patch(
    "/{room_id}",
    response_model=RoomAdminRead,
    summary="Update or deactivate a room (staff only)",
    responses={
        400: {"model": ErrorEnvelope, "description": "Malformed JSON"},
        401: {"model": ErrorEnvelope, "description": "Invalid bearer token"},
        403: {"model": ErrorEnvelope, "description": "Staff role required"},
        404: {"model": ErrorEnvelope, "description": "Room not found"},
        422: {"model": ErrorEnvelope, "description": "Invalid room update"},
        503: {"model": ErrorEnvelope, "description": "Database unavailable"},
    },
)
def update_room(
    payload: RoomUpdate,
    room_id: int = Path(gt=0),
    user: User = Depends(require_roles(*LIBRARY_ROLES)),
    db: Session = Depends(get_db),
) -> RoomAdminRead:
    return RoomService.update(db, room_id, payload, actor_id=user.user_id)


def _room_type(room_type: str) -> str:
    return {
        "reading_room": "free_area",
        "group_study_room": "topic_room",
    }.get(room_type, room_type)


def _room_read(room: Room, campus_code: str | None) -> RoomRead:
    return RoomRead(
        id=room.id,
        code=room.code,
        name=room.name,
        room_type=_room_type(room.room_type),
        capacity=room.capacity,
        campus_code=campus_code,
        building=room.building,
        location=room.location,
        is_active=room.is_active and room.status == "active",
    )


@router.get("", response_model=RoomListResponse)
def list_rooms(
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    campus_code: str | None = Query(default=None, pattern=r"^(CS1|CS3)$"),
    room_type: str | None = Query(default=None, pattern=r"^(free_area|topic_room)$"),
    topic_rooms_only: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> RoomListResponse:
    query = (
        select(Room, Campus.code)
        .outerjoin(Campus, Campus.campus_id == Room.campus_id)
        .where(Room.is_active.is_(True), Room.status == "active")
    )
    count_query = (
        select(func.count())
        .select_from(Room)
        .outerjoin(Campus, Campus.campus_id == Room.campus_id)
        .where(Room.is_active.is_(True), Room.status == "active")
    )
    if campus_code is not None:
        query = query.where(Campus.code == campus_code)
        count_query = count_query.where(Campus.code == campus_code)
    if room_type is not None:
        legacy_types = {
            "free_area": ("free_area", "reading_room"),
            "topic_room": ("topic_room", "group_study_room"),
        }[room_type]
        query = query.where(Room.room_type.in_(legacy_types))
        count_query = count_query.where(Room.room_type.in_(legacy_types))
    if topic_rooms_only:
        query = query.where(Room.room_type.in_(("topic_room", "group_study_room")))
        count_query = count_query.where(
            Room.room_type.in_(("topic_room", "group_study_room"))
        )
    elif room_type == "topic_room":
        # The public booking catalog only exposes rooms marked as topic rooms.
        query = query.where(Room.room_type.in_(("topic_room", "group_study_room")))
        count_query = count_query.where(
            Room.room_type.in_(("topic_room", "group_study_room"))
        )

    total = db.scalar(count_query) or 0
    rows = db.execute(
        query.order_by(Room.id).limit(limit).offset(offset)
    ).all()
    return RoomListResponse(
        items=[_room_read(room, code) for room, code in rows],
        limit=limit,
        offset=offset,
        total=total,
    )


@router.get(
    "/{room_id}/availability",
    response_model=RoomAvailabilityRead,
    summary="Get occupied room intervals (UTC)",
    description=(
        "Return merged busy intervals for a UTC calendar day. Active bookings "
        "include BOOKING_GAP_MINUTES on both sides (default 15), clipped to "
        "the day. This endpoint does not return free slots or booking owners."
    ),
    responses={
        404: {"model": ErrorEnvelope, "description": "Room not found or inactive"},
        422: {
            "model": ErrorEnvelope,
            "description": "Invalid query, non-bookable room, date or interval limit",
        },
        503: {"model": ErrorEnvelope, "description": "Database unavailable"},
    },
)
def get_room_availability(
    room_id: int = Path(gt=0),
    day: date = Query(alias="date"),
    db: Session = Depends(get_db),
) -> RoomAvailabilityRead:
    try:
        slots = BookingService(settings).occupied_intervals(
            db, room_id=room_id, day=day
        )
    except BookingError as error:
        raise api_error(error.status_code, error.code, error.message) from None
    return RoomAvailabilityRead(room_id=room_id, date=day, busy_slots=slots)


@router.get("/{room_id}", response_model=RoomRead)
def get_room(
    room_id: int = Path(gt=0),
    db: Session = Depends(get_db),
) -> RoomRead:
    row = db.execute(
        select(Room, Campus.code)
        .outerjoin(Campus, Campus.campus_id == Room.campus_id)
        .where(
            Room.id == room_id,
            Room.is_active.is_(True),
            Room.status == "active",
        )
    ).one_or_none()
    if row is None:
        raise api_error(404, "room_not_found", "Room does not exist")
    room, campus_code = row
    return _room_read(room, campus_code)
