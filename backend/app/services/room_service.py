from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.api.errors import api_error
from app.models.audit_log import AuditLog
from app.models.campus import Campus
from app.models.room import Room
from app.schemas.room import RoomAdminRead, RoomCreate, RoomUpdate


def _room_read(room: Room, campus_code: str | None) -> RoomAdminRead:
    room_type = {
        "reading_room": "free_area",
        "group_study_room": "topic_room",
    }.get(room.room_type, room.room_type)
    return RoomAdminRead(
        id=room.id,
        code=room.code,
        name=room.name,
        room_type=room_type,
        capacity=room.capacity,
        campus_code=campus_code,
        building=room.building,
        location=room.location,
        is_active=room.is_active and room.status == "active",
        status=room.status,
    )


def _is_duplicate_code(error: IntegrityError) -> bool:
    diag = getattr(error.orig, "diag", None)
    constraint = getattr(diag, "constraint_name", None)
    return (
        constraint == "rooms_code_key"
        or "UNIQUE constraint failed: rooms.code" in str(error.orig)
    )


def _snapshot(room: Room, campus_code: str | None) -> dict:
    snapshot = _room_read(room, campus_code).model_dump()
    # Preserve the stored flag even for legacy maintenance/closed rows.
    snapshot["is_active"] = room.is_active
    snapshot["room_type"] = room.room_type
    return snapshot


class RoomService:
    @staticmethod
    def create(db: Session, payload: RoomCreate, *, actor_id: int) -> RoomAdminRead:
        campus = db.scalar(
            select(Campus).where(
                Campus.code == payload.campus_code, Campus.is_active.is_(True)
            )
        )
        if campus is None:
            raise api_error(422, "campus_unavailable", "Campus does not exist or is inactive")
        if db.scalar(select(Room.id).where(Room.code == payload.code)) is not None:
            raise api_error(409, "room_code_conflict", "Room code already exists")

        room = Room(
            code=payload.code,
            name=payload.name,
            room_type=payload.room_type,
            capacity=payload.capacity,
            campus_id=campus.campus_id,
            status="active",
            is_active=True,
        )
        try:
            db.add(room)
            db.flush()
            result = _room_read(room, campus.code)
            db.add(AuditLog(
                actor_id=actor_id,
                action="create_room",
                entity_type="room",
                entity_id=room.id,
                changes={"before": None, "after": _snapshot(room, campus.code)},
                created_at=datetime.now(timezone.utc),
            ))
            db.commit()
        except IntegrityError as error:
            db.rollback()
            if _is_duplicate_code(error):
                raise api_error(409, "room_code_conflict", "Room code already exists") from None
            raise
        except SQLAlchemyError:
            db.rollback()
            raise
        return result

    @staticmethod
    def update(
        db: Session, room_id: int, payload: RoomUpdate, *, actor_id: int
    ) -> RoomAdminRead:
        try:
            # Serialize admin changes with other room updates and booking creation.
            room = db.scalar(
                select(Room)
                .where(Room.id == room_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            if room is None:
                raise api_error(404, "room_not_found", "Room does not exist")
            campus_code = db.scalar(
                select(Campus.code).where(Campus.campus_id == room.campus_id)
            )
            before = _snapshot(room, campus_code)
            for field, value in payload.model_dump(exclude_unset=True).items():
                setattr(room, field, value)
            if "status" in payload.model_fields_set:
                room.is_active = room.status == "active"
            result = _room_read(room, campus_code)
            after = _snapshot(room, campus_code)
            if before != after:
                db.add(AuditLog(
                    actor_id=actor_id,
                    action="update_room",
                    entity_type="room",
                    entity_id=room.id,
                    changes={"before": before, "after": after},
                    created_at=datetime.now(timezone.utc),
                ))
            # Occupancy snapshots and bookings are historical data, never rewritten here.
            db.commit()
        except SQLAlchemyError:
            db.rollback()
            raise
        return result
