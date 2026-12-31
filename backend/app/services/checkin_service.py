from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import os
import secrets
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.audit_log import AuditLog
from app.models.booking import Booking
from app.models.check_in import CheckIn
from app.models.checkin_token import CheckInToken
from app.models.room import Room
from app.services.booking_service import (
    BookingError,
    _checkin_deadline,
    _checkin_open_at,
    _utc,
    mark_booking_no_show,
)
from app.services.notification_service import add_booking_notification

FALLBACK_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
FALLBACK_CODE_LENGTH = 5
FALLBACK_CODE_TTL = timedelta(minutes=5)
FALLBACK_CODE_MAX_ATTEMPTS = 5
FALLBACK_CODE_LOCKOUT = timedelta(minutes=5)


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
    def _new_fallback_code() -> str:
        return "".join(
            secrets.choice(FALLBACK_CODE_ALPHABET)
            for _ in range(FALLBACK_CODE_LENGTH)
        )

    @staticmethod
    def _fallback_code_hash(code: str, booking_id: int, key: bytes) -> str:
        normalized = "".join(code.split()).upper()
        payload = f"manual-v1.{booking_id}.{normalized}"
        return hmac.new(key, payload.encode("utf-8"), hashlib.sha256).hexdigest()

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
    ) -> tuple[str, datetime, datetime, str | None, datetime | None]:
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

        valid_from = _checkin_open_at(booking)
        expires_at = _checkin_deadline(booking, self.settings)
        if current_time >= expires_at:
            mark_booking_no_show(db, booking, current_time, self.settings)
            db.commit()
            raise BookingError("checkin_window_closed", "The check-in window is closed", 409)

        active_tokens = db.scalars(
            select(CheckInToken).where(
                CheckInToken.booking_id == booking_id,
                CheckInToken.used_at.is_(None),
                CheckInToken.revoked_at.is_(None),
            )
        ).all()
        fallback_attempts = max(
            (token.fallback_attempts for token in active_tokens), default=0
        )
        fallback_locked_until = max(
            (
                _utc(token.fallback_locked_until)
                for token in active_tokens
                if token.fallback_locked_until is not None
                and _utc(token.fallback_locked_until) > current_time
            ),
            default=None,
        )
        for token in active_tokens:
            token.revoked_at = current_time
        if active_tokens:
            db.flush()

        raw_token = self._signed_token(booking_id, expires_at, key)
        token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        fallback_code = None
        fallback_code_expires_at = None
        if current_time >= valid_from:
            fallback_code = self._new_fallback_code()
            fallback_code_expires_at = min(
                current_time + FALLBACK_CODE_TTL, expires_at
            )
        db.add(
            CheckInToken(
                booking_id=booking_id,
                token_hash=token_hash,
                fallback_code_hash=(
                    self._fallback_code_hash(fallback_code, booking_id, key)
                    if fallback_code is not None
                    else None
                ),
                fallback_code_expires_at=fallback_code_expires_at,
                fallback_attempts=fallback_attempts,
                fallback_locked_until=fallback_locked_until,
                created_at=current_time,
                expires_at=expires_at,
            )
        )
        db.commit()
        return (
            raw_token,
            valid_from,
            expires_at,
            fallback_code,
            fallback_code_expires_at,
        )

    def issue_fallback_code(
        self,
        db: Session,
        *,
        user_id: int,
        booking_id: int,
        now: datetime | None = None,
    ) -> tuple[str, datetime]:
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

        starts_at = _utc(booking.start_time)
        valid_from = _checkin_open_at(booking)
        checkin_expires_at = _checkin_deadline(booking, self.settings)
        if current_time < valid_from:
            raise BookingError(
                "checkin_window_not_open", "Check-in is not open yet", 409
            )
        if current_time >= checkin_expires_at:
            mark_booking_no_show(db, booking, current_time, self.settings)
            db.commit()
            raise BookingError(
                "checkin_window_closed", "The check-in window is closed", 409
            )

        token = db.scalar(
            select(CheckInToken)
            .where(
                CheckInToken.booking_id == booking_id,
                CheckInToken.used_at.is_(None),
                CheckInToken.revoked_at.is_(None),
                CheckInToken.expires_at > current_time,
            )
            .with_for_update()
        )
        if token is None:
            raise BookingError(
                "checkin_token_not_available",
                "Refresh the QR code before requesting a fallback code",
                409,
            )

        key = self._signing_key()
        fallback_code = self._new_fallback_code()
        fallback_code_expires_at = min(
            current_time + FALLBACK_CODE_TTL, _utc(token.expires_at)
        )
        token.fallback_code_hash = self._fallback_code_hash(
            fallback_code, booking_id, key
        )
        token.fallback_code_expires_at = fallback_code_expires_at
        db.commit()
        return fallback_code, fallback_code_expires_at

    def check_in(
        self,
        db: Session,
        *,
        user_id: int,
        booking_id: int,
        qr_token: str,
        verified_by_user_id: int | None = None,
        method: str = "qr",
        actual_participant_count: int | None = None,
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
        if booking.status == "cancelled":
            raise BookingError(
                "booking_cancelled",
                "Lượt đặt đã bị hủy; mã QR và mã dự phòng không còn hiệu lực.",
                409,
            )
        if booking.status == "checked_in":
            raise BookingError(
                "checkin_already_used",
                "Lượt đặt đã check-in. Mỗi lượt chỉ được check-in một lần; mã không thể dùng lại.",
                409,
            )
        if booking.status == "no_show":
            raise BookingError(
                "booking_no_show",
                "Lượt đặt đã quá hạn check-in, được ghi nhận vắng mặt và phòng đã được giải phóng.",
                409,
            )
        if booking.status == "completed":
            raise BookingError(
                "booking_completed", "Lượt đặt đã kết thúc và không thể check-in.", 409
            )
        if booking.status != "booked":
            raise BookingError("booking_not_active", "This booking is not active", 409)

        starts_at = _utc(booking.start_time)
        valid_from = _checkin_open_at(booking)
        expires_at = _checkin_deadline(booking, self.settings)
        if current_time < valid_from:
            library_tz = ZoneInfo("Asia/Ho_Chi_Minh")
            before_booking_date = (
                current_time.astimezone(library_tz).date()
                < starts_at.astimezone(library_tz).date()
            )
            raise BookingError(
                "checkin_before_booking_date" if before_booking_date else "checkin_window_not_open",
                "Chưa đến ngày đặt phòng để check-in."
                if before_booking_date
                else "Chưa đến thời điểm mở check-in của lượt đặt.",
                409,
            )
        if current_time >= expires_at:
            mark_booking_no_show(db, booking, current_time, self.settings)
            db.commit()
            raise BookingError(
                "checkin_window_closed",
                "Đã hết giờ check-in; lượt đặt chuyển thành vắng mặt và phòng đã được nhả.",
                409,
            )

        key = self._signing_key()
        normalized_code = "".join(qr_token.split()).upper()
        is_fallback_attempt = (
            verified_by_user_id is not None
            and method == "manual"
            and not normalized_code.startswith("V1.")
        )
        if is_fallback_attempt:
            if (
                len(normalized_code) != FALLBACK_CODE_LENGTH
                or not normalized_code.isascii()
                or not normalized_code.isalnum()
            ):
                raise BookingError(
                    "invalid_manual_code",
                    "Mã check-in thủ công phải gồm đúng 5 ký tự chữ hoặc số.",
                    401,
                )
            token = db.scalar(
                select(CheckInToken)
                .where(
                    CheckInToken.booking_id == booking_id,
                    CheckInToken.used_at.is_(None),
                    CheckInToken.revoked_at.is_(None),
                )
                .with_for_update()
            )
            if token is None or token.fallback_code_hash is None:
                raise BookingError(
                    "invalid_manual_code", "The fallback check-in code is invalid", 401
                )
            if (
                token.fallback_locked_until is not None
                and _utc(token.fallback_locked_until) > current_time
            ):
                raise BookingError(
                    "manual_code_locked",
                    "Too many invalid attempts. Try again after the lockout.",
                    429,
                )
            if (
                token.fallback_code_expires_at is None
                or _utc(token.fallback_code_expires_at) <= current_time
            ):
                raise BookingError(
                    "manual_code_expired", "The fallback check-in code has expired", 401
                )
            expected_hash = self._fallback_code_hash(
                normalized_code, booking_id, key
            )
            if not hmac.compare_digest(token.fallback_code_hash, expected_hash):
                if token.fallback_locked_until is not None:
                    token.fallback_locked_until = None
                    token.fallback_attempts = 0
                token.fallback_attempts += 1
                locked = token.fallback_attempts >= FALLBACK_CODE_MAX_ATTEMPTS
                if locked:
                    token.fallback_attempts = 0
                    token.fallback_locked_until = current_time + FALLBACK_CODE_LOCKOUT
                db.add(
                    AuditLog(
                        actor_id=verified_by_user_id,
                        action="manual_checkin_code_failed",
                        entity_type="booking",
                        entity_id=booking_id,
                        changes={"reason": "invalid_fallback_code"},
                        created_at=current_time,
                    )
                )
                db.commit()
                if locked:
                    raise BookingError(
                        "manual_code_locked",
                        "Too many invalid attempts. Try again after the lockout.",
                        429,
                    )
                raise BookingError(
                    "invalid_manual_code",
                    "The fallback check-in code is invalid",
                    401,
                )
        else:
            if not self._valid_signature(qr_token, booking_id, current_time, key):
                raise BookingError(
                    "invalid_qr_token", "The QR code is invalid or expired", 401
                )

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
        previous_participant_count = booking.participant_count
        if actual_participant_count is not None and verified_by_user_id is not None:
            room = db.get(Room, booking.room_id)
            if room is not None and actual_participant_count > room.capacity:
                raise BookingError(
                    "participant_limit_exceeded",
                    "Participant count exceeds room capacity",
                    422,
                )
            booking.participant_count = actual_participant_count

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
        if verified_by_user_id is not None:
            changes = {
                "status": {
                    "old": previous_status,
                    "new": booking.status,
                }
            }
            if actual_participant_count is not None and actual_participant_count != previous_participant_count:
                changes["participant_count"] = {
                    "old": previous_participant_count,
                    "new": actual_participant_count,
                }
            db.add(
                AuditLog(
                    actor_id=verified_by_user_id,
                    action="manual_checkin" if method == "manual" else "librarian_qr_checkin",
                    entity_type="booking",
                    entity_id=booking_id,
                    changes=changes,
                    created_at=current_time,
                )
            )
        else:
            db.add(AuditLog(actor_id=user_id, action="checkin", entity_type="booking", entity_id=booking_id,
                            changes={"status": {"old": previous_status, "new": "checked_in"}}, created_at=current_time))
        db.add(Notification(user_id=booking.user_id, booking_id=booking_id, notification_type="checked_in",
            title="Check-in thành công", message="Lượt sử dụng phòng của bạn đã bắt đầu.", created_at=current_time))
        db.commit()
        return current_time
