from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator


RoomType = Literal["free_area", "topic_room"]
RoomStatus = Literal["active", "maintenance", "closed"]
RoomName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)
]
RoomCapacity = Annotated[int, Field(strict=True, gt=0, le=2_147_483_647)]


class RoomCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)
    ]
    name: RoomName
    room_type: RoomType
    capacity: RoomCapacity
    campus_code: Literal["CS1", "CS3"]


class RoomUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: RoomName | None = None
    capacity: RoomCapacity | None = None
    status: RoomStatus | None = None

    @model_validator(mode="after")
    def require_non_null_changes(self) -> "RoomUpdate":
        if not self.model_fields_set:
            raise ValueError("At least one room field must be supplied")
        if any(getattr(self, field) is None for field in self.model_fields_set):
            raise ValueError("Room fields cannot be null")
        return self


class RoomRead(BaseModel):
    id: int
    code: str
    name: str
    room_type: RoomType
    capacity: int
    campus_code: str | None
    building: str | None
    location: str | None
    is_active: bool


class RoomListResponse(BaseModel):
    items: list[RoomRead]
    limit: int
    offset: int
    total: int


class RoomAdminRead(RoomRead):
    status: RoomStatus
