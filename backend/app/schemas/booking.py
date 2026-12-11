from datetime import date, datetime, timezone
from typing import Literal

from pydantic import AwareDatetime, BaseModel, Field, field_validator

from app.schemas.room import RoomRead


class BookingCreate(BaseModel):
    room_id: int = Field(gt=0)
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    participant_count: int = Field(ge=7, strict=True)
    student_code: str | None = Field(default=None, pattern=r"^[0-9]+$")
    purpose: Literal["group", "research", "discussion"] | None = None

    @field_validator("starts_at", "ends_at")
    @classmethod
    def normalize_times(cls, value: datetime) -> datetime:
        return value.astimezone(timezone.utc)


class BookingRead(BaseModel):
    id: int
    room_id: int
    user_id: int
    student_code: str | None = None
    purpose: Literal["group", "research", "discussion"] | None = None
    participant_count: int | None
    status: Literal["booked", "checked_in", "completed", "cancelled", "no_show"]
    starts_at: datetime
    ends_at: datetime
    booking_kind: Literal["first", "follow_up"] = "first"
    checkin_open_at: datetime | None = None
    checkin_at: datetime | None
    checkin_deadline: datetime | None = None
    no_show_at: datetime | None
    cancellation_reason: str | None = None
    room: RoomRead

    @field_validator("starts_at", "ends_at", "checkin_open_at", "checkin_at", "checkin_deadline", "no_show_at", mode="before")
    @classmethod
    def normalize_response_times(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)


class BookingListResponse(BaseModel):
    items: list[BookingRead]
    limit: int
    offset: int
    total: int


class AdminBookingRead(BaseModel):
    id: int
    room_id: int
    room_code: str
    room_name: str
    campus_code: str | None
    user_display_name: str
    user_email: str
    participant_count: int | None
    status: Literal["booked", "checked_in", "completed", "cancelled", "no_show"]
    starts_at: datetime
    ends_at: datetime
    checkin_at: datetime | None
    cancellation_reason: str | None = None


class AdminBookingListResponse(BaseModel):
    items: list[AdminBookingRead]
    limit: int
    offset: int
    total: int


class AdminBookingCancelRequest(BaseModel):
    reason: str = Field(min_length=1, max_length=500)

    @field_validator("reason")
    @classmethod
    def normalize_reason(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("A cancellation reason is required")
        return value


class AdminBookingCancelRead(BaseModel):
    booking_id: int
    status: Literal["cancelled"]
    cancelled_at: datetime
    handled_by_user_id: int
    reason: str


class AdminBookingCompleteRead(BaseModel):
    booking_id: int
    status: Literal["completed"]
    completed_at: datetime
    handled_by_user_id: int


class AvailabilitySlot(BaseModel):
    starts_at: datetime
    ends_at: datetime


class AvailabilityRead(BaseModel):
    room_id: int
    date: date
    slots: list[AvailabilitySlot]


class RoomAvailabilityRead(BaseModel):
    room_id: int
    date: date
    busy_slots: list[AvailabilitySlot] = Field(max_length=100)
