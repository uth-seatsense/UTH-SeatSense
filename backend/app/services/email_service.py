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
<tr><td style="background:#17436f;padding:24px 28px;color:#fff"><span style="font-size:22px;font-weight:700">UTH-SeatSense</span><span style="font-size:13px;color:#d9e8f8"> &#183; H&#7895; tr&#7907; th&#432; vi&#7879;n</span></td></tr>
<tr><td style="padding:28px"><h1 style="margin:0 0 18px;font-size:22px;color:#173654">X&#225;c th&#7921;c email &#273;&#259;ng k&#253;</h1>
<p style="margin:0 0 16px;font-size:14px;line-height:1.6">Xin ch&#224;o,</p>
<p style="margin:0 0 22px;font-size:14px;line-height:1.7">Nh&#7853;p m&#227; d&#432;&#7899;i &#273;&#226;y v&#224;o trang x&#225;c th&#7921;c &#273;&#7875; ho&#224;n t&#7845;t &#273;&#259;ng k&#253; t&#224;i kho&#7843;n UTH-SeatSense:</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:22px 12px;background:#eef6fc;border:1px solid #d5e5f1;border-radius:12px;color:#1680bd;font-family:Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:9px">{otp}</td></tr></table>
<p style="margin:20px 0 12px;font-size:13px;line-height:1.7">M&#227; c&#243; hi&#7879;u l&#7921;c trong <strong>{ttl_minutes} ph&#250;t</strong> v&#224; ch&#7881; s&#7917; d&#7909;ng &#273;&#432;&#7907;c m&#7897;t l&#7847;n. Kh&#244;ng chia s&#7867; m&#227; n&#224;y v&#7899;i ng&#432;&#7901;i kh&#225;c.</p>
<p style="margin:0;font-size:12px;line-height:1.6;color:#78899a">N&#7871;u b&#7841;n kh&#244;ng y&#234;u c&#7847;u m&#227; &#273;&#259;ng nh&#7853;p UTH-SeatSense, h&#227;y b&#7887; qua email n&#224;y.</p></td></tr>
<tr><td style="border-top:1px solid #e8edf3;padding:18px;text-align:center;color:#8291a0;font-size:11px">Email t&#7921; &#273;&#7897;ng t&#7915; h&#7879; th&#7889;ng UTH-SeatSense.</td></tr>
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
    message["Subject"] = "M\u00e3 x\u00e1c minh UTH-SeatSense"
    message["From"] = settings.smtp_from_email
    message["To"] = email
    message.set_content(
        f"M\u00e3 x\u00e1c minh UTH-SeatSense c\u1ee7a b\u1ea1n l\u00e0 {otp}. "
        f"M\u00e3 c\u00f3 hi\u1ec7u l\u1ef1c trong {settings.otp_ttl_minutes} ph\u00fat "
        f"v\u00e0 ch\u1ec9 s\u1eed d\u1ee5ng m\u1ed9t l\u1ea7n. Kh\u00f4ng chia s\u1ebb m\u00e3 n\u00e0y."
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

