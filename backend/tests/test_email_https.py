import httpx
import pytest

from app.core.config import Settings
from app.services import email_service


def config(**overrides):
    return Settings(**{
        "allowed_email_domains": "ut.edu.vn",
        "otp_hash_secret": "h" * 48,
        "otp_email_api_url": "https://mail.example.test/send-otp",
        "otp_email_api_key": "k" * 48,
        **overrides,
    })


def test_https_delivery_works_without_smtp(monkeypatch):
    calls = []

    def post(url, **kwargs):
        calls.append((url, kwargs))
        return httpx.Response(204, request=httpx.Request("POST", url))

    monkeypatch.setattr(email_service.httpx, "post", post)
    email_service.send_otp_email(config(), "student@ut.edu.vn", "123456")
    url, kwargs = calls[0]
    assert url == "https://mail.example.test/send-otp"
    assert kwargs["headers"] == {"Authorization": "Bearer " + "k" * 48}
    assert kwargs["json"] == {
        "email": "student@ut.edu.vn", "otp": "123456", "ttl_minutes": 5,
        "display_name": "student",
    }
    assert kwargs["follow_redirects"] is False


@pytest.mark.parametrize("url", ["http://mail.test", "https://user:pass@mail.test", "https://mail.test/#fragment"])
def test_rejects_unsafe_relay_urls(url):
    assert not email_service._configuration_ready(config(otp_email_api_url=url))


@pytest.mark.parametrize("status", [302, 401, 429, 503])
def test_relay_failure_does_not_fall_back_or_expose_response(monkeypatch, status):
    def post(url, **kwargs):
        return httpx.Response(status, text="private provider response", request=httpx.Request("POST", url))

    monkeypatch.setattr(email_service.httpx, "post", post)
    with pytest.raises(email_service.OtpDeliveryFailed) as exc:
        email_service.send_otp_email(config(), "student@ut.edu.vn", "123456")
    assert "private" not in str(exc.value)


def test_relay_timeout_is_delivery_failure(monkeypatch):
    def post(*args, **kwargs):
        raise httpx.ReadTimeout("private provider response")

    monkeypatch.setattr(email_service.httpx, "post", post)
    with pytest.raises(email_service.OtpDeliveryFailed):
        email_service.send_otp_email(config(), "student@ut.edu.vn", "123456")


def test_partial_relay_configuration_does_not_use_smtp():
    assert not email_service._configuration_ready(config(otp_email_api_key=None, smtp_host="smtp.test"))
