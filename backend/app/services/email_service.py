from email.message import EmailMessage
from html import escape
from pathlib import Path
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


def _otp_html(otp: str, ttl_minutes: int, display_name: str) -> str:
    display_name = escape(display_name.strip())
    return f"""<!doctype html>
<html lang="vi"><body style="margin:0;background:#f4f8f7;font-family:Arial,Helvetica,sans-serif;color:#173b36">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f8f7;padding:36px 12px"><tr><td align="center">
<table role="presentation" width="520" cellspacing="0" cellpadding="0" style="width:100%;max-width:520px;background:#fff;border:1px solid #e0ebe8;border-radius:16px;overflow:hidden">
<tr><td align="center" style="padding:30px 28px 24px;background:#e9f6f3">
<table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 auto"><tr><td valign="middle" style="padding-right:18px"><img src="cid:uth-logo" width="210" alt="UTH University of Transport Hochiminh City" style="display:block;width:210px;max-width:100%;height:auto;border:0"></td><td valign="middle" style="border-left:1px solid #c6e2dc;padding-left:18px;text-align:left"><div style="font-family:Arial,Helvetica,sans-serif;font-size:22px;line-height:1.2;font-weight:700;letter-spacing:-.3px;color:#00796b;text-align:center">UTH-SeatSense</div><div style="margin-top:5px;font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:.6px;color:#5e7d78;text-align:center">TRUNG T&#194;M TH&#212;NG TIN TH&#431; VI&#7878;N</div></td></tr></table>
</td></tr>
<tr><td style="padding:0 32px"><div style="height:1px;background:#e8efed"></div></td></tr>
<tr><td style="padding:26px 32px 30px"><p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#425953">Xin chào {display_name},</p>
<p style="margin:0 0 22px;font-size:14px;line-height:1.7;color:#425953">Nhập mã bên dưới để hoàn tất xác thực tài khoản UTH-SeatSense:</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:22px 12px;background:#eff9f6;border:1px solid #cce9e2;border-radius:10px;color:#00796b;font-family:Arial,Helvetica,sans-serif;font-size:32px;font-weight:700;letter-spacing:9px">{otp}</td></tr></table>
<p style="margin:20px 0 12px;font-size:13px;line-height:1.7;color:#425953">Mã có hiệu lực trong <strong style="color:#173b36">{ttl_minutes} phút</strong> và chỉ sử dụng được một lần. Không chia sẻ mã này với người khác.</p>
<p style="margin:0;font-size:12px;line-height:1.65;color:#82918d">Nếu bạn không yêu cầu mã này, hãy bỏ qua email.</p></td></tr>
<tr><td style="border-top:1px solid #e8efed;padding:17px 20px;text-align:center;color:#82918d;font-size:11px">Email tự động từ hệ thống UTH-SeatSense</td></tr>
</table></td></tr></table></body></html>"""

def send_otp_email(
    settings: Settings, email: str, otp: str, display_name: str | None = None
) -> None:
    display_name = display_name or email.partition("@")[0]
    if not _configuration_ready(settings):
        raise AuthenticationUnavailable

    if settings.otp_email_api_url:
        try:
            response = httpx.post(
                settings.otp_email_api_url,
                headers={"Authorization": "Bearer " + settings.otp_email_api_key.get_secret_value()},
                json={"email": email, "otp": otp, "ttl_minutes": settings.otp_ttl_minutes,
                      "display_name": display_name},
                timeout=25, follow_redirects=False,
            )
            response.raise_for_status()
        except httpx.HTTPError:
            raise OtpDeliveryFailed from None
        return

    message = EmailMessage()
    message["Subject"] = "Mã xác minh email · UTH-SeatSense"
    message["From"] = settings.smtp_from_email
    message["To"] = email
    message.set_content(
        f"Xin ch\u00e0o {display_name},\n\n"
        f"Mã xác minh UTH-SeatSense của bạn là {otp}. "
        f"Mã có hiệu lực trong {settings.otp_ttl_minutes} phút "
        "và chỉ sử dụng được một lần. Không chia sẻ mã này."
    )
    message.add_alternative(
        _otp_html(otp, settings.otp_ttl_minutes, display_name), subtype="html"
    )
    html_part = message.get_payload()[-1]
    logo_path = Path(__file__).resolve().parents[1] / "assets" / "uth-logo.png"
    html_part.add_related(
        logo_path.read_bytes(), maintype="image", subtype="png",
        cid="<uth-logo>", filename="uth-logo.png",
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

