from datetime import datetime, timezone

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import TSTZRANGE, ExcludeConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Booking(Base):
    __tablename__ = "bookings"
    __table_args__ = (
        CheckConstraint(
            "participant_count IS NULL OR participant_count >= 2",
            name="ck_bookings_participant_count",
        ),
        CheckConstraint(
            "status IN ('booked', 'checked_in', 'completed', 'cancelled', 'no_show')",
            name="ck_bookings_status",
        ),
        Index("idx_bookings_room_start", "room_id", "start_time"),
        Index("idx_bookings_user", "user_id"),
        Index(
            "idx_bookings_status",
            "status",
            postgresql_where=text("status IN ('booked', 'checked_in')"),
        ),
        # PostgreSQL exclusion constraint is installed by database/init/04_booking.sql.
    )

    booking_id: Mapped[int] = mapped_column(
        Integer, primary_key=True, autoincrement=True
    )
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.user_id", ondelete="RESTRICT"), nullable=False
    )
    room_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("rooms.id", ondelete="RESTRICT"), nullable=False
    )
    start_time: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    end_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # Existing rows remain nullable until migrated data is reviewed; new booking
    # requests require at least 6 people; retain smaller historical groups.
    participant_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Self-reported booking metadata; ownership always comes from user_id.
    student_code: Mapped[str | None] = mapped_column(Text, nullable=True)
    purpose: Mapped[str | None] = mapped_column(String(32), nullable=True)
    checkin_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    no_show_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    booking_kind: Mapped[str] = mapped_column(String(20), nullable=False, default="first", server_default=text("'first'"))
    checkin_open_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    checkin_deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reminder_sent: Mapped[bool] = mapped_column(nullable=False, default=False, server_default=text("false"))
    released_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    released_by: Mapped[str | None] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default=text("'booked'")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
