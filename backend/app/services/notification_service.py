from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.booking import Booking
from app.models.notification import Notification
from app.models.user import User


def add_booking_notification(
    db: Session,
    booking: Booking,
    *,
    notification_type: str,
    title: str,
    message: str,
    created_at: datetime,
    notify_staff: bool = False,
    staff_title: str | None = None,
    staff_message: str | None = None,
) -> None:
    """Store a booking notice for its student and, when requested, each librarian."""
    staff_ids: set[int] = set()
    if notify_staff:
        staff_ids = set(db.scalars(select(User.user_id).where(
            User.is_active.is_(True), User.role.in_(("librarian", "admin")),
        )).all())
    recipients = staff_ids | {booking.user_id}

    for recipient_id in set(recipients):
        db.add(Notification(
            user_id=recipient_id,
            booking_id=booking.booking_id,
            notification_type=notification_type,
            title=(staff_title or title) if recipient_id in staff_ids else title,
            message=(staff_message or message) if recipient_id in staff_ids else message,
            created_at=created_at,
        ))
