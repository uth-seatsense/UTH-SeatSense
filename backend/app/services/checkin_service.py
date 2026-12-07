from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import os
import secrets

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.audit_log import AuditLog
from app.models.booking import Booking
from app.models.check_in import CheckIn
from app.models.checkin_token import CheckInToken
from app.services.booking_service import BookingError, _utc


class CheckInService:
    def __init__(self, settings: Settings):
        self.settings = settings

    @staticmethod
    def _signing_key() -> bytes:
        key = os.getenv("CHECKIN_QR_SECRET", "").encode("utf-8")
        if len(key) < 32:
            raise BookingError(
                "checkin_signing_unavailable",
                "Check-in signing key is not configured",
                503,
            )
        return key

    @staticmethod
    def _signed_token(booking_id: int, expires_at: datetime, key: bytes) -> str:
        payload = (
            f"v1.{booking_id}.{int(expires_at.timestamp())}."
            f"{secrets.token_urlsafe(16)}"
        )
        signature = hmac.new(key, payload.encode("utf-8"), hashlib.sha256).hexdigest()
        return f"{payload}.{signature}"

    @staticmethod
    def _valid_signature(
        token: str, booking_id: int, now: datetime, key: bytes
    ) -> bool:
        try:
            version, token_booking_id, expires, nonce, signature = token.split(".")
            payload = f"{version}.{token_booking_id}.{expires}.{nonce}"
            return (
                version == "v1"
                and int(token_booking_id) == booking_id
                and int(expires) > 0
                and hmac.compare_digest(
                    signature,
                    hmac.new(key, payload.encode("utf-8"), hashlib.sha256).hexdigest(),
                )
            )
        except (ValueError, TypeError):
            return False

    def issue_token(
        self,
        db: Session,
        *,
        user_id: int,
        booking_id: int,
        now: datetime | None = None,
    ) -> tuple[str, datetime, datetime]:
        current_time = now or datetime.now(timezone.utc)
        booking = db.scalar(
            select(Booking)
            .where(Booking.booking_id == booking_id)
            .with_for_update()
        )
        if booking is None:
            raise BookingError("booking_not_found", "Booking does not exist", 404)
        if booking.user_id != user_id:
            raise BookingError("forbidden", "This booking belongs to another user", 403)
        if booking.status != "booked":
            raise BookingError("booking_not_active", "This booking is not active", 409)

        key = self._signing_key()

        valid_from = _utc(booking.start_time)
        expires_at = valid_from + timedelta(minutes=self.settings.checkin_grace_minutes)
        if current_time >= expires_at:
            booking.status = "no_show"
            booking.no_show_at = current_time
            db.commit()
            raise BookingError("checkin_window_closed", "The check-in window is closed", 409)

        active_tokens = db.scalars(
            select(CheckInToken).where(
                CheckInToken.booking_id == booking_id,
                CheckInToken.used_at.is_(None),
                CheckInToken.revoked_at.is_(None),
            )
        ).all()
        for token in active_tokens:
            token.revoked_at = current_time

        raw_token = self._signed_token(booking_id, expires_at, key)
        token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        db.add(
            CheckInToken(
                booking_id=booking_id,
                token_hash=token_hash,
                created_at=current_time,
                expires_at=expires_at,
            )
        )
        db.commit()
        return raw_token, valid_from, expires_at

    def check_in(
        self,
        db: Session,
        *,
        user_id: int,
        booking_id: int,
        qr_token: str,
        verified_by_user_id: int | None = None,
        method: str = "qr",
        now: datetime | None = None,
    ) -> datetime:
        current_time = now or datetime.now(timezone.utc)
        booking = db.scalar(
            select(Booking)
            .where(Booking.booking_id == booking_id)
            .with_for_update()
        )
        if booking is None:
            raise BookingError("booking_not_found", "Booking does not exist", 404)
        if verified_by_user_id is None and booking.user_id != user_id:
            raise BookingError("forbidden", "This booking belongs to another user", 403)
        if booking.status != "booked":
            raise BookingError("booking_not_active", "This booking is not active", 409)

        starts_at = _utc(booking.start_time)
        expires_at = starts_at + timedelta(minutes=self.settings.checkin_grace_minutes)
        if current_time < starts_at:
            raise BookingError("checkin_window_not_open", "Check-in is not open yet", 409)
        if current_time >= expires_at:
            booking.status = "no_show"
            booking.no_show_at = current_time
            db.commit()
            raise BookingError("checkin_window_closed", "The check-in window is closed", 409)

        key = self._signing_key()
        if not self._valid_signature(qr_token, booking_id, current_time, key):
            raise BookingError("invalid_qr_token", "The QR code is invalid or expired", 401)

        token_hash = hashlib.sha256(qr_token.encode("utf-8")).hexdigest()
        token = db.scalar(
            select(CheckInToken)
            .where(
                CheckInToken.booking_id == booking_id,
                CheckInToken.token_hash == token_hash,
                CheckInToken.revoked_at.is_(None),
            )
            .with_for_update()
        )
        if token is None:
            raise BookingError("invalid_qr_token", "The check-in code is invalid", 401)
        if token.used_at is not None:
            raise BookingError("checkin_already_used", "The check-in code has already been used", 409)
        if _utc(token.expires_at) <= current_time:
            raise BookingError("checkin_token_expired", "The check-in code has expired", 401)

        previous_status = booking.status
        token.used_at = current_time
        booking.status = "checked_in"
        booking.checkin_at = current_time
        db.add(
            CheckIn(
                booking_id=booking_id,
                checkin_time=current_time,
                method=method,
                status="success",
                verified_by_user_id=verified_by_user_id,
            )
        )
        if method == "manual" and verified_by_user_id is not None:
            db.add(
                AuditLog(
                    actor_id=verified_by_user_id,
                    action="manual_checkin",
                    entity_type="booking",
                    entity_id=booking_id,
                    changes={
                        "status": {
                            "old": previous_status,
                            "new": booking.status,
                        }
                    },
                    created_at=current_time,
                )
            )
        db.commit()
        return current_time
