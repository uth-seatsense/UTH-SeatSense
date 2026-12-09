from datetime import datetime, timezone

from pydantic import AwareDatetime, BaseModel, ConfigDict, field_serializer, field_validator


class DashboardSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    from_time: AwareDatetime
    to_time: AwareDatetime
    campus_code: str | None
    current_people: int
    confirmed_capacity: int
    current_utilization_rate: float | None
    booking_count: int
    checkin_count: int
    no_show_count: int
    utilization_rate: float | None

    @field_serializer("from_time", "to_time")
    def serialize_times(self, value: datetime) -> str:
        return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


class OccupancyHistoryRecord(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    current_count: int
    available_seats: int | None
    recorded_at: AwareDatetime
    source: str
    device_status: str | None
    occupancy_level: str | None = None
    density_ratio: float | None = None

    @field_validator("recorded_at", mode="before")
    @classmethod
    def normalize_database_timestamp(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)

    @field_serializer("recorded_at")
    def serialize_recorded_at(self, value: datetime) -> str:
        return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


class OccupancyHistory(BaseModel):
    room_id: int
    room_code: str
    start_time: AwareDatetime
    end_time: AwareDatetime
    records: list[OccupancyHistoryRecord]
    limit: int
    offset: int
    total: int
    average_count: float | None = None
    average_density_ratio: float | None = None

    @field_serializer("start_time", "end_time")
    def serialize_times(self, value: datetime) -> str:
        return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
