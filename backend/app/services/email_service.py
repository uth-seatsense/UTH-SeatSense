from email.message import EmailMessage
import smtplib
import ssl
from urllib.parse import urlsplit

import httpx

from app.core.config import Settings


class AuthenticationUnavailable(Exception):
    pass


class OtpDeliveryFailed(Exception):
    pass


def _configuration_ready(settings: Settings) -> bool:
    if settings.otp_email_api_url:
        url = urlsplit(settings.otp_email_api_url)
        return bool(
            settings.email_domain_allowlist()
            and settings.otp_hash_secret
            and len(settings.otp_hash_secret.get_secret_value()) >= 32
            and url.scheme == "https" and url.hostname
            and not url.username and not url.password and not url.fragment
            and settings.otp_email_api_key
            and len(settings.otp_email_api_key.get_secret_value()) >= 32
        )
    return bool(
        settings.email_domain_allowlist()
        and settings.otp_hash_secret
        and len(settings.otp_hash_secret.get_secret_value()) >= 32
        and settings.smtp_host
        and settings.smtp_from_email
        and bool(settings.smtp_username)
        == bool(settings.smtp_password and settings.smtp_password.get_secret_value())
    )


def send_otp_email(settings: Settings, email: str, otp: str) -> None:
    if not _configuration_ready(settings):
        raise AuthenticationUnavailable

    if settings.otp_email_api_url:
        try:
            response = httpx.post(
                settings.otp_email_api_url,
                headers={"Authorization": "Bearer " + settings.otp_email_api_key.get_secret_value()},
                json={"email": email, "otp": otp, "ttl_minutes": settings.otp_ttl_minutes},
                timeout=25, follow_redirects=False,
            )
            response.raise_for_status()
        except httpx.HTTPError:
            raise OtpDeliveryFailed from None
        return

    message = EmailMessage()
    message["Subject"] = "Mã xác minh UTH-SeatSense"
    message["From"] = settings.smtp_from_email
    message["To"] = email
    message.set_content(
        f"Mã xác minh của bạn là {otp}. Mã có hiệu lực trong "
        f"{settings.otp_ttl_minutes} phút và chỉ sử dụng được một lần."
    )

    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
            if settings.smtp_starttls:
                smtp.starttls(context=ssl.create_default_context())
            if settings.smtp_username:
                if settings.smtp_password is None:
                    raise AuthenticationUnavailable
                smtp.login(
                    settings.smtp_username,
                    settings.smtp_password.get_secret_value(),
                )
            refused = smtp.send_message(message)
            if refused:
                raise OtpDeliveryFailed("SMTP server refused the recipient")
    except (OSError, smtplib.SMTPException) as exc:
        raise OtpDeliveryFailed from exc

