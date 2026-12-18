from fastapi import APIRouter, Depends, Query
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import LIBRARY_ROLES, require_roles
from app.db.session import get_db
from app.models.audit_log import AuditLog
from app.models.booking import Booking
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
    room_id: int | None = Query(default=None, gt=0),
    user_id: int | None = Query(default=None, gt=0),
    user: User = Depends(require_roles(*LIBRARY_ROLES)),
    db: Session = Depends(get_db),
) -> AuditLogListResponse:
    filters = [AuditLog.action != "login_otp_requested"]
    if room_id is not None:
        room_booking_ids = select(Booking.booking_id).where(Booking.room_id == room_id)
        filters = [
            or_(
                and_(AuditLog.entity_type == "room", AuditLog.entity_id == room_id),
                and_(
                    AuditLog.entity_type == "booking",
                    AuditLog.entity_id.in_(room_booking_ids),
                ),
            )
        ]
    if user_id is not None:
        filters.append(AuditLog.actor_id == user_id)
    total = db.scalar(select(func.count()).select_from(AuditLog).where(*filters)) or 0
    logs = db.execute(
        select(AuditLog, User.display_name)
        .outerjoin(User, AuditLog.actor_id == User.user_id)
        .where(*filters)
        .order_by(AuditLog.created_at.desc(), AuditLog.log_id.desc())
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
