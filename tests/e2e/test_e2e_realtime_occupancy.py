import re
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

import httpx
import pytest
from playwright.sync_api import Page, expect


ARTIFACT_DIR = Path(__file__).resolve().parent / "artifacts"
pytestmark = pytest.mark.browser_context_args(
    record_video_dir=str(ARTIFACT_DIR)
)


def _login_student(
    page: Page,
    base_url: str,
    email: str,
    otp_getter,
) -> None:
    page.goto(f"{base_url}/login")
    page.get_by_label("Email").fill(email)
    page.get_by_role("button", name="Gửi mã OTP").click()
    page.get_by_label(re.compile("Mã xác thực OTP")).wait_for(timeout=15_000)
    page.get_by_label(re.compile("Mã xác thực OTP")).fill(otp_getter(email))
    page.get_by_role("button", name="Xác thực OTP & Đăng nhập").click()
    page.wait_for_url(re.compile(r".*/booking"), timeout=15_000)
    page.goto(f"{base_url}/booking")


def _api_login(
    client: httpx.Client,
    email: str,
    otp_getter,
) -> str:
    for _ in range(2):
        response = client.post("/api/v1/auth/register", json={"email": email})
        if response.status_code == 202:
            break
        if response.status_code == 429:
            time.sleep(61)
            continue
        response.raise_for_status()
    else:
        raise AssertionError("OTP request did not succeed after the resend cooldown")

    response = client.post(
        "/api/v1/auth/login",
        json={"email": email, "otp": otp_getter(email)},
    )
    response.raise_for_status()
    return response.json()["access_token"]


def _start_counting_session(
    client: httpx.Client,
    room_id: int,
    token: str,
) -> None:
    response = client.post(
        f"/api/v1/occupancy/rooms/{room_id}/counting-sessions",
        headers={"Authorization": f"Bearer {token}"},
        json={"initial_count": 0},
    )
    response.raise_for_status()


def _send_cv_events(
    client: httpx.Client,
    room_id: int,
    cv_api_key: str,
    count: int,
) -> None:
    event_time = datetime.now(timezone.utc).isoformat()
    for _ in range(count):
        response = client.post(
            "/api/v1/cv/events",
            headers={"X-API-Key": cv_api_key},
            json={
                "event_id": str(uuid.uuid4()),
                "session_id": str(uuid.uuid4()),
                "room_id": room_id,
                "device_id": "e2e-chromium-cv",
                "direction": "in",
                "event_time": event_time,
                "device_status": "online",
            },
        )
        response.raise_for_status()


def _wait_for_latest_count(
    client: httpx.Client,
    room_id: int,
    expected_count: int,
) -> dict:
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        response = client.get(f"/api/v1/occupancy/rooms/{room_id}/latest")
        response.raise_for_status()
        data = response.json()
        if (
            data.get("estimated_occupancy") == expected_count
            and data.get("crowd_level") == "high"
        ):
            return data
        time.sleep(0.2)
    raise AssertionError("Latest occupancy did not reach the expected count and crowd level")


def test_cv_event_updates_ui_then_stale_warning(
    page: Page,
    base_url: str,
    backend_url: str,
    test_email: str,
    librarian_email: str,
    cv_api_key: str,
    occupancy_room_id: int,
    otp_getter,
    artifact_dir,
) -> None:
    page.set_viewport_size({"width": 1440, "height": 900})
    _login_student(page, base_url, test_email, otp_getter)

    with httpx.Client(base_url=backend_url, timeout=15) as client:
        librarian_token = _api_login(client, librarian_email, otp_getter)
        _start_counting_session(client, occupancy_room_id, librarian_token)

        page.goto(f"{base_url}/rooms/{occupancy_room_id}")
        page.get_by_role("heading", name=re.compile("Khu tự học")).wait_for()

        _send_cv_events(client, occupancy_room_id, cv_api_key, count=50)
        latest = _wait_for_latest_count(client, occupancy_room_id, expected_count=50)
        assert latest["crowd_level"] == "high"

        expect(page.get_by_text("50 người", exact=True)).to_be_visible(timeout=5_000)
        expect(
            page.get_by_role("img", name="Gần hết hoặc hết chỗ")
        ).to_contain_text("Đông", timeout=5_000)
        page.screenshot(
            path=str(artifact_dir / "occupancy-fresh-1440px.png"),
            full_page=True,
        )

        page.wait_for_timeout(31_000)
        expect(page.get_by_text("Dữ liệu cũ", exact=True)).to_be_visible(
            timeout=15_000
        )
        page.screenshot(
            path=str(artifact_dir / "occupancy-stale-1440px.png"),
            full_page=True,
        )
