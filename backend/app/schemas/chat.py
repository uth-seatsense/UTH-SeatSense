from datetime import date as CalendarDate, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints


ChatText = Annotated[
    str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=500)
]
HistoryText = Annotated[
    str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=4000)
]
ToolName = Literal[
    "get_rooms_and_occupancy",
    "get_room_availability",
    "get_my_bookings",
    "get_librarian_summary",
]
DataStatus = Literal["fresh", "stale", "offline", "insufficient"]


class ChatHistoryMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"]
    content: HistoryText


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message: ChatText = Field(examples=["Tra chỗ trống khu tự học ở CS1 giúp tôi."])
    history: list[ChatHistoryMessage] = Field(default_factory=list, max_length=10)


class SuggestedAction(BaseModel):
    type: Literal[
        "book_room", "view_room", "view_availability", "view_booking", "view_my_bookings", "view_librarian_bookings"
    ]
    label: str
    url: str
    room_id: int | None = None
    date: CalendarDate | None = None
    available_shifts: list[str] = Field(default_factory=list)
    start_time: str | None = None
    duration_minutes: int | None = None
    participant_count: int | None = None
    capacity: int | None = None
    purpose: str | None = None


class ChatRoomLink(BaseModel):
    room_id: int
    label: str
    url: str
    data_status: DataStatus | None = None
    available_seats: int | None = Field(default=None, ge=0)
    recorded_at: datetime | None = None
    current_count: int | None = None
    capacity: int | None = None
    campus_code: str | None = None
    room_type: str | None = None


class ChatResponse(BaseModel):
    answer: str
    citations: list[str] = Field(default_factory=list)
    suggested_actions: list[SuggestedAction] = Field(default_factory=list)
    room_links: list[ChatRoomLink] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    tools_used: list[ToolName] = Field(default_factory=list)
