from datetime import datetime, timezone
from typing import Any

from pydantic import BaseModel, ConfigDict, field_validator


class AuditLogRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    log_id: int
    actor_id: int | None
    actor_name: str | None = None
    action: str
    entity_type: str | None
    entity_id: int | None
    changes: dict[str, Any] | None
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def normalize_time(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)


class AuditLogListResponse(BaseModel):
    items: list[AuditLogRead]
    limit: int
    offset: int
    total: int
