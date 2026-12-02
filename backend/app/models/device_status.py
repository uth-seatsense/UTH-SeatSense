from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class DeviceStatus(Base):
    __tablename__ = "device_statuses"
    __table_args__ = (
        CheckConstraint("device_status IN ('online', 'camera_lost', 'degraded')", name="ck_device_status"),
        Index("idx_device_status_room_received", "room_id", "received_at"),
    )

    device_id: Mapped[str] = mapped_column(String(100), primary_key=True)
    room_id: Mapped[int] = mapped_column(Integer, ForeignKey("rooms.id"), nullable=False)
    device_status: Mapped[str] = mapped_column(String(20), nullable=False)
    reported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
