from datetime import datetime

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Calibration(Base):
    __tablename__ = "calibrations"
    __table_args__ = (
        CheckConstraint("previous_count >= 0 AND new_count >= 0", name="ck_calibration_counts"),
        CheckConstraint("length(trim(reason)) > 0", name="ck_calibration_reason"),
        Index("idx_calibrations_session_time", "session_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger().with_variant(Integer, "sqlite"), primary_key=True)
    session_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("counting_sessions.id"), nullable=False)
    performed_by: Mapped[int] = mapped_column(Integer, ForeignKey("users.user_id"), nullable=False)
    previous_count: Mapped[int] = mapped_column(Integer, nullable=False)
    new_count: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str] = mapped_column(String(500), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
