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


def _otp_html(otp: str, ttl_minutes: int) -> str:
    return f"""<!doctype html>
<html lang="vi"><body style="margin:0;background:#f2f5fb;font-family:Arial,Helvetica,sans-serif;color:#173654">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f2f5fb;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="520" cellspacing="0" cellpadding="0" style="width:100%;max-width:520px;background:#fff;border:1px solid #dce5ef;border-radius:16px;overflow:hidden">
<tr><td style="background:#17436f;padding:24px 28px;color:#fff"><span style="font-size:22px;font-weight:700">UTH-SeatSense</span><span style="font-size:13px;color:#d9e8f8"> · Hỗ trợ thư viện</span></td></tr>
<tr><td style="padding:28px"><h1 style="margin:0 0 18px;font-size:22px;color:#173654">Xác thực email đăng ký</h1>
<p style="margin:0 0 16px;font-size:14px;line-height:1.6">Xin chào,</p>
<p style="margin:0 0 22px;font-size:14px;line-height:1.7">Nhập mã dưới đây vào trang xác thực để hoàn tất đăng ký tài khoản UTH-SeatSense:</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:22px 12px;background:#eef6fc;border:1px solid #d5e5f1;border-radius:12px;color:#1680bd;font-family:Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:9px">{otp}</td></tr></table>
<p style="margin:20px 0 12px;font-size:13px;line-height:1.7">Mã có hiệu lực trong <strong>{ttl_minutes} phút</strong> và chỉ sử dụng được một lần. Không chia sẻ mã này với người khác.</p>
<p style="margin:0;font-size:12px;line-height:1.6;color:#78899a">Nếu bạn không yêu cầu mã đăng nhập UTH-SeatSense, hãy bỏ qua email này.</p></td></tr>
<tr><td style="border-top:1px solid #e8edf3;padding:18px;text-align:center;color:#8291a0;font-size:11px">Email tự động từ hệ thống UTH-SeatSense.</td></tr>
</table></td></tr></table></body></html>"""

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
        f"Mã xác minh UTH-SeatSense của bạn là {otp}. "
        f"Mã có hiệu lực trong {settings.otp_ttl_minutes} phút "
        "và chỉ sử dụng được một lần. Không chia sẻ mã này."
    )
    message.add_alternative(
        _otp_html(otp, settings.otp_ttl_minutes), subtype="html"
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

