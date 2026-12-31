from fastapi import APIRouter, Depends, Query
from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import LIBRARY_ROLES, require_roles
from app.db.session import get_db
from app.models.audit_log import AuditLog
from app.models.booking import Booking
from app.models.campus import Campus
from app.models.room import Room
from app.models.user import User
from app.schemas.audit_log import AuditLogListResponse, AuditLogRead
from app.schemas.cv_count import ErrorEnvelope

router = APIRouter()


@router.get(
    "/audit-logs",
    response_model=AuditLogListResponse,
    summary="Read the audit trail (librarian)",
    responses={
        401: {"model": ErrorEnvelope, "description": "Invalid bearer token"},
        403: {"model": ErrorEnvelope, "description": "Staff role required"},
        422: {"model": ErrorEnvelope, "description": "Invalid filter or pagination"},
        503: {"model": ErrorEnvelope, "description": "Database unavailable"},
    },
)
def list_audit_logs(
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    campus_code: str | None = Query(default=None, pattern=r"^(CS1|CS3)$"),
    room_id: int | None = Query(default=None, gt=0),
    action: str | None = Query(default=None, min_length=1, max_length=80),
    entity_type: str | None = Query(
        default=None,
        pattern=r"^(booking|room|user|auth_session|notification)$",
    ),
    booking_id: int | None = Query(default=None, gt=0),
    sort_by: str | None = Query(
        default=None,
        pattern=r"^(booking|notification|room|user|auth_session)$",
    ),
    sort_order: str | None = Query(default=None, pattern=r"^(asc|desc)$"),
    booking_order: str | None = Query(default=None, pattern=r"^(asc|desc)$"),
    notification_order: str | None = Query(default=None, pattern=r"^(asc|desc)$"),
    user_id: int | None = Query(default=None, gt=0),
    user: User = Depends(require_roles(*LIBRARY_ROLES)),
    db: Session = Depends(get_db),
) -> AuditLogListResponse:
    filters = [AuditLog.action != "login_otp_requested"]
    if action is not None:
        filters.append(AuditLog.action == action)
    if entity_type is not None:
        filters.append(AuditLog.entity_type == entity_type)
    if campus_code is not None or room_id is not None:
        room_filters = []
        if campus_code is not None:
            room_filters.append(Campus.code == campus_code)
        if room_id is not None:
            room_filters.append(Room.id == room_id)
        room_ids = select(Room.id).outerjoin(
            Campus, Campus.campus_id == Room.campus_id
        ).where(*room_filters)
        room_booking_ids = select(Booking.booking_id).where(
            Booking.room_id.in_(room_ids)
        )
        filters.append(
            or_(
                and_(AuditLog.entity_type == "room", AuditLog.entity_id.in_(room_ids)),
                and_(
                    AuditLog.entity_type == "booking",
                    AuditLog.entity_id.in_(room_booking_ids),
                ),
            )
        )
    if booking_id is not None:
        filters.append(or_(
            and_(AuditLog.entity_type == "booking", AuditLog.entity_id == booking_id),
            AuditLog.changes["booking_id"].as_integer() == booking_id,
        ))
    if user_id is not None:
        filters.append(AuditLog.actor_id == user_id)
    total = db.scalar(select(func.count()).select_from(AuditLog).where(*filters)) or 0
    order_by = [AuditLog.created_at.desc(), AuditLog.log_id.desc()]
    # Keep the older query parameters working for callers that have not moved
    # to the generic entity sort yet.
    legacy_sort = (
        ("booking", booking_order)
        if booking_order is not None
        else ("notification", notification_order)
        if notification_order is not None
        else None
    )
    effective_sort_by = sort_by or (legacy_sort[0] if legacy_sort else None)
    effective_sort_order = sort_order or (legacy_sort[1] if legacy_sort else None)
    if effective_sort_by and effective_sort_order:
        sort_key = case(
            (AuditLog.entity_type == effective_sort_by, AuditLog.entity_id),
            else_=(
                AuditLog.changes[f"{effective_sort_by}_id"].as_integer()
                if effective_sort_by in {"booking", "notification"}
                else None
            ),
        )
        entity_sort = (
            sort_key.asc().nulls_last()
            if effective_sort_order == "asc"
            else sort_key.desc().nulls_last()
        )
        order_by = [entity_sort, *order_by]
    logs = db.execute(
        select(AuditLog, User.display_name)
        .outerjoin(User, AuditLog.actor_id == User.user_id)
        .where(*filters)
        .order_by(*order_by)
        .limit(limit).offset(offset)
    ).all()
    return AuditLogListResponse(
        items=[
            AuditLogRead.model_validate(log).model_copy(
                update={"actor_name": actor_name}
            )
            for log, actor_name in logs
        ],
        limit=limit,
        offset=offset,
        total=total,
    )
