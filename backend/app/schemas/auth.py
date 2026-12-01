from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class OtpRequest(BaseModel):
    email: EmailStr


class OtpLoginRequest(OtpRequest):
    otp: str = Field(pattern=r"^\d{6}$")


class OtpRequestResponse(BaseModel):
    status: Literal["otp_sent"] = "otp_sent"


class AuthUser(BaseModel):
    id: int
    email: EmailStr
    display_name: str
    role: Literal["student", "librarian", "admin"]
    student_code: str | None = None


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: str = Field(min_length=1, max_length=100)
    student_code: str | None = Field(default=None, pattern=r"^[0-9]{1,30}$")

    @field_validator("display_name", mode="before")
    @classmethod
    def clean_name(cls, value):
        return value.strip() if isinstance(value, str) else value


class NotificationPreferences(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reminder: bool = Field(strict=True)
    release: bool = Field(strict=True)


class TokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_at: datetime
    user: AuthUser
