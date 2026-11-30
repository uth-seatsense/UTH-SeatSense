from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.models.audit_log import AuditLog
from app.models.user import User
from app.schemas.audit_log import AuditLogListResponse, AuditLogRead
from app.schemas.cv_count import ErrorEnvelope

router = APIRouter()


@router.get(
    "/audit-logs",
    response_model=AuditLogListResponse,
    summary="Read the audit trail (librarian or admin)",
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
    user: User = Depends(require_roles("librarian", "admin")),
    db: Session = Depends(get_db),
) -> AuditLogListResponse:
    filters = []
    if room_id is not None:
        filters = [AuditLog.entity_type == "room", AuditLog.entity_id == room_id]
    total = db.scalar(select(func.count()).select_from(AuditLog).where(*filters)) or 0
    logs = db.scalars(
        select(AuditLog).where(*filters)
        .order_by(AuditLog.created_at.desc(), AuditLog.log_id.desc())
        .limit(limit).offset(offset)
    ).all()
    return AuditLogListResponse(
        items=[AuditLogRead.model_validate(log) for log in logs],
        limit=limit,
        offset=offset,
        total=total,
    )
