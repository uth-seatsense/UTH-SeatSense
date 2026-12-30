from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Path
from pydantic import BaseModel
from sqlalchemy import select, func
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.errors import api_error
from app.db.session import get_db
from app.models.audit_log import AuditLog
from app.models.booking import Booking
from app.models.notification import Notification
from app.models.room import Room
from app.models.user import User

router = APIRouter()
LIBRARY_TZ = ZoneInfo("Asia/Ho_Chi_Minh")
STUDENT_NOTICE_TYPES = (
    "booking_created", "booking_cancelled", "checked_in", "no_show", "checkin_reminder", "early_release",
    "staff_early_release", "auto_complete", "staff_cancel",
)
STAFF_NOTICE_TYPES = (
    "booking_cancelled", "checked_in", "no_show", "checkin_reminder", "early_release", "staff_early_release",
    "auto_complete", "staff_cancel",
)


class NotificationRead(BaseModel):
    id: int
    booking_id: int | None
    type: str
    title: str
    message: str
    created_at: datetime
    read_at: datetime | None
    booking_context: str | None = None


class NotificationList(BaseModel):
    items: list[NotificationRead]
    unread_count: int


@router.get("", response_model=NotificationList)
def list_notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    is_staff = user.role.strip().lower() in ("librarian", "admin")
    notice_types = STAFF_NOTICE_TYPES if is_staff else STUDENT_NOTICE_TYPES
    query = select(Notification).where(Notification.notification_type.in_(notice_types))
    count_query = select(func.count()).select_from(Notification).where(
        Notification.notification_type.in_(notice_types))
    if not is_staff:
        query = query.where(Notification.user_id == user.user_id)
        count_query = count_query.where(Notification.user_id == user.user_id)
    else:
        query = query.where(Notification.booking_id.is_not(None))
    candidates = db.scalars(query.order_by(Notification.created_at.desc()).limit(500 if is_staff else 50)).all()
    if is_staff:
        selected = {}
        for item in candidates:
            key = (item.booking_id, item.notification_type)
            if key not in selected or item.user_id == user.user_id:
                selected[key] = item
        rows = sorted(selected.values(), key=lambda item: item.created_at, reverse=True)
        unread = sum(1 for item in rows if not (item.read_at if item.user_id == user.user_id else item.staff_read_at))
        rows = rows[:50]
    else:
        rows = candidates
        unread = db.scalar(count_query.where(Notification.read_at.is_(None))) or 0
    booking_contexts = {}
    booking_ids = [n.booking_id for n in rows if n.booking_id is not None]
    if is_staff and booking_ids:
        details = db.execute(select(Booking.booking_id, Room.code, Room.name, User.display_name,
            Booking.start_time).join(Room, Room.id == Booking.room_id).join(User, User.user_id == Booking.user_id)
            .where(Booking.booking_id.in_(booking_ids))).all()
        booking_contexts = {
            row.booking_id: f"{row.code} · {row.name} · {row.display_name} · {row.start_time.astimezone(LIBRARY_TZ):%H:%M %d/%m}"
            for row in details
        }
    return NotificationList(items=[NotificationRead(id=n.notification_id, booking_id=n.booking_id,
        type=n.notification_type, title=n.title, message=n.message, created_at=n.created_at,
        read_at=n.read_at if (not is_staff or n.user_id == user.user_id) else n.staff_read_at,
        booking_context=booking_contexts.get(n.booking_id)) for n in rows],
        unread_count=unread)


@router.post("/{notification_id}/read", response_model=NotificationRead)
def mark_read(notification_id: int = Path(gt=0), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    is_staff = user.role.strip().lower() in ("librarian", "admin")
    query = select(Notification).where(Notification.notification_id == notification_id)
    if is_staff:
        query = query.where(Notification.notification_type.in_(STAFF_NOTICE_TYPES))
    else:
        query = query.where(Notification.user_id == user.user_id)
    item = db.scalar(query.with_for_update())
    if item is None:
        raise api_error(404, "notification_not_found", "Notification does not exist")
    use_staff_read_marker = is_staff and item.user_id != user.user_id
    if (item.staff_read_at if use_staff_read_marker else item.read_at) is None:
        if use_staff_read_marker:
            item.staff_read_at = datetime.now(timezone.utc)
        else:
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
        title=item.title, message=item.message, created_at=item.created_at,
        read_at=item.staff_read_at if use_staff_read_marker else item.read_at)
