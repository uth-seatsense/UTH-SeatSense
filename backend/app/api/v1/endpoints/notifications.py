from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Path
from pydantic import BaseModel
from sqlalchemy import select, func
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.errors import api_error
from app.db.session import get_db
from app.models.audit_log import AuditLog
from app.models.notification import Notification
from app.models.user import User

router = APIRouter()


class NotificationRead(BaseModel):
    id: int
    booking_id: int | None
    type: str
    title: str
    message: str
    created_at: datetime
    read_at: datetime | None


class NotificationList(BaseModel):
    items: list[NotificationRead]
    unread_count: int


@router.get("", response_model=NotificationList)
def list_notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Notification).where(Notification.user_id == user.user_id)
                      .order_by(Notification.created_at.desc()).limit(50)).all()
    unread = db.scalar(select(func.count()).select_from(Notification).where(
        Notification.user_id == user.user_id, Notification.read_at.is_(None))) or 0
    return NotificationList(items=[NotificationRead(id=n.notification_id, booking_id=n.booking_id,
        type=n.notification_type, title=n.title, message=n.message, created_at=n.created_at, read_at=n.read_at) for n in rows],
        unread_count=unread)


@router.post("/{notification_id}/read", response_model=NotificationRead)
def mark_read(notification_id: int = Path(gt=0), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    item = db.scalar(select(Notification).where(Notification.notification_id == notification_id,
        Notification.user_id == user.user_id).with_for_update())
    if item is None:
        raise api_error(404, "notification_not_found", "Notification does not exist")
    if item.read_at is None:
        item.read_at = datetime.now(timezone.utc)
        db.add(AuditLog(
            actor_id=user.user_id,
            action="read_notification",
            entity_type="notification",
            entity_id=item.notification_id,
            changes={"notification_type": item.notification_type, "booking_id": item.booking_id},
        ))
        db.commit()
        db.refresh(item)
    return NotificationRead(id=item.notification_id, booking_id=item.booking_id, type=item.notification_type,
        title=item.title, message=item.message, created_at=item.created_at, read_at=item.read_at)
