from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field, SecretStr, model_validator
from sqlalchemy.engine import URL


class Settings(BaseSettings):
    app_name: str = "UTH-SeatSense API"
    app_env: str = "production"
    dev_test_otp: SecretStr | None = Field(default=None, repr=False)
    dev_test_librarian_email: str = "librarian-test@ut.edu.vn"
    database_url: str | None = Field(default=None, repr=False)
    database_host: str | None = None
    database_port: int = Field(default=5432, ge=1, le=65535)
    database_name: str | None = None
    database_user: str | None = None
    database_password: SecretStr | None = Field(default=None, repr=False)
    cv_service_url: str = "http://localhost:8001"
    cv_ingest_api_key: SecretStr | None = Field(default=None, repr=False)
    occupancy_crowded_threshold: float = Field(default=0.8, ge=0.0, le=1.0)
    occupancy_sparse_threshold: float = Field(default=0.5, ge=0.0, le=1.0)
    occupancy_stale_seconds: int = Field(default=10, ge=1)
    device_offline_seconds: int = Field(default=30, ge=1)
    manual_count_override_seconds: int = Field(default=45, ge=30, le=60)
    allowed_email_domains: str = ""
    otp_hash_secret: SecretStr | None = Field(default=None, repr=False)
    otp_ttl_minutes: int = Field(default=5, ge=1, le=15)
    otp_resend_seconds: int = Field(default=60, ge=1, le=600)
    otp_max_attempts: int = Field(default=5, ge=1, le=5)
    access_token_ttl_minutes: int = Field(default=60, ge=5, le=1440)
    smtp_host: str | None = None
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_username: str | None = None
    smtp_password: SecretStr | None = Field(default=None, repr=False)
    smtp_from_email: str | None = None
    smtp_starttls: bool = True
    otp_email_api_url: str | None = None
    otp_email_api_key: SecretStr | None = Field(default=None, repr=False)
    yolo_api_url: str | None = None
    yolo_api_key: SecretStr | None = Field(default=None, repr=False)
    cv_webcam_assignments: str = "{}"
    cv_webcam_public: bool = False
    cv_webcam_public_actor_id: int | None = None
    booking_min_duration_minutes: int = Field(default=30, ge=15, le=120)
    booking_max_duration_minutes: int = Field(default=120, ge=30, le=240)
    booking_max_advance_days: int = Field(default=7, ge=1, le=30)
    booking_max_per_day: int = Field(default=1, ge=1, le=10)
    booking_gap_minutes: int = Field(default=15, ge=0, le=120)
    booking_cancel_cutoff_minutes: int = Field(default=30, ge=0, le=1440)
    checkin_grace_minutes: int = Field(default=15, ge=1, le=60)
    llm_api_key: SecretStr | None = Field(default=None, repr=False)
    llm_provider: Literal["openai", "shopaipro", "gemini"] = "shopaipro"
    llm_model: str = Field(default="nemotron-super", min_length=1, max_length=100)
    chat_rag_enabled: bool = True
    chat_enabled: bool = False
    chat_mode: Literal["scripted", "llm"] = "llm"
    chat_rate_limit_per_minute: int = Field(default=15, ge=1, le=120)
    chat_timeout_seconds: float = Field(default=15, ge=0, le=60)

    occupancy_low_threshold: float = Field(default=0.30, ge=0, le=1)
    occupancy_high_threshold: float = Field(default=0.70, ge=0, le=1)

    model_config = SettingsConfigDict(extra="ignore")

    @property
    def cv_occupancy_source(self) -> Literal["video", "webcam"]:
        return "video" if self.app_env.lower() in {"development", "local"} else "webcam"

    @model_validator(mode="after")
    def validate_occupancy_thresholds(self):
        if self.occupancy_sparse_threshold >= self.occupancy_crowded_threshold:
            raise ValueError("occupancy_sparse_threshold must be below occupancy_crowded_threshold")
        if self.occupancy_stale_seconds >= self.device_offline_seconds:
            raise ValueError("occupancy_stale_seconds must be below device_offline_seconds")
        return self

    def email_domain_allowlist(self) -> frozenset[str]:
        return frozenset(
            domain.strip().lower()
            for domain in self.allowed_email_domains.split(",")
            if domain.strip()
        )

    def connection_url(self):
        if self.database_url:
            return self.database_url
        if not all((self.database_host,self.database_name,self.database_user,self.database_password)):
            raise ValueError('Configure DATABASE_URL or all DATABASE_* connection fields')
        return URL.create('postgresql+psycopg',host=self.database_host,port=self.database_port,
                          database=self.database_name,username=self.database_user,
                          password=self.database_password.get_secret_value(),
                          query={'client_encoding':'utf8'})


settings = Settings()
