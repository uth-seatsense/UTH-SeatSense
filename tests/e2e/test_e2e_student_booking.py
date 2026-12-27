import re
from pathlib import Path

import httpx
import pytest
from playwright.sync_api import Page, TimeoutError as PlaywrightTimeoutError, expect


ARTIFACT_DIR = Path(__file__).resolve().parent / "artifacts"
pytestmark = pytest.mark.browser_context_args(
    record_video_dir=str(ARTIFACT_DIR)
)


VIEWPORTS = [
    pytest.param({"width": 360, "height": 800}, id="mobile-360x800"),
    pytest.param({"width": 1440, "height": 900}, id="desktop-1440x900"),
]


def _request_otp(page: Page, email: str) -> None:
    page.get_by_label("Email").fill(email)
    page.get_by_role("button", name="Gửi mã OTP").click()
    for _ in range(2):
        try:
            page.get_by_label(re.compile("Mã xác thực OTP")).wait_for(timeout=15_000)
            return
        except PlaywrightTimeoutError as error:
            alerts = page.locator('[role="alert"]')
            alert_text = alerts.first.inner_text(timeout=1_000) if alerts.count() else ""
            if "Vui lòng đợi" in alert_text:
                page.wait_for_timeout(61_000)
                page.get_by_role("button", name="Gửi mã OTP").click()
                continue
            raise error
    raise AssertionError("OTP request did not succeed after the resend cooldown")


def _login_student(
    page: Page,
    base_url: str,
    email: str,
    otp_getter,
) -> None:
    page.goto(f"{base_url}/login")
    _request_otp(page, email)
    otp = otp_getter(email)
    page.get_by_label(re.compile("Mã xác thực OTP")).fill(otp)
    page.get_by_role("button", name="Xác thực OTP & Đăng nhập").click()
    page.wait_for_url(re.compile(r".*/booking"), timeout=15_000)
    page.goto(f"{base_url}/booking")


@pytest.mark.parametrize("viewport", VIEWPORTS)
def test_student_auth_booking_conflict_and_cancel(
    page: Page,
    base_url: str,
    test_email: str,
    otp_getter,
    artifact_dir,
    backend_url: str,
    viewport,
) -> None:
    booking_id: int | None = None
    cancelled = False
    try:
        page.set_viewport_size(
            {"width": viewport["width"], "height": viewport["height"]}
        )
        _login_student(page, base_url, test_email, otp_getter)

        campus = page.get_by_role("combobox", name="Cơ sở")
        campus.select_option("CS3")
        expect(
            page.get_by_text(
                re.compile(r"Cơ sở CS3.*chưa có phòng chuyên đề khả dụng")
            )
        ).to_be_visible()
        campus.select_option("CS1")

        page.get_by_role("button", name=re.compile("PCD1")).wait_for()
        page.get_by_role("button", name=re.compile("Ngày mai")).click()
        available_slot = page.get_by_role(
            "button",
            name=re.compile(r"Phòng chuyên đề 1.*còn trống"),
        ).first
        available_slot.wait_for(timeout=15_000)
        available_slot.click()

        page.get_by_role("spinbutton", name="Số người tham gia").fill("7")
        page.get_by_role("textbox", name="MSSV người đặt").fill("221510500089")
        page.locator("button.fp-submit").evaluate("(element) => element.click()")

        page.get_by_role("heading", name="Đặt phòng thành công").wait_for(
            timeout=15_000
        )
        success_message = page.locator("#booking-notice-message")
        match = re.search(
            r"Mã lượt đặt #(\d+)",
            success_message.text_content() or "",
        )
        assert match, "Successful booking did not expose its booking ID"
        booking_id = int(match.group(1))

        page.get_by_role("button", name="Đóng", exact=True).click()
        page.get_by_role("spinbutton", name="Số người tham gia").fill("8")
        page.locator("button.fp-submit").evaluate("(element) => element.click()")
        expect(page.get_by_role("alertdialog")).to_contain_text(
            "Phòng đã có lượt đặt trùng thời gian này.",
            timeout=15_000,
        )
        page.get_by_role("button", name="Đã hiểu").click()

        unavailable_slot = page.get_by_role(
            "button",
            name=re.compile(r"Phòng chuyên đề 1.*không khả dụng"),
        ).first
        unavailable_slot.wait_for(timeout=15_000)
        assert unavailable_slot.is_disabled()

        page.goto(f"{base_url}/my-bookings")
        page.get_by_role(
            "button",
            name=re.compile(rf"Mã lượt đặt: #{booking_id}"),
        ).click()
        page.get_by_role("button", name="Hủy đặt phòng này").click()
        page.get_by_role("button", name="Xác nhận hủy").click()
        expect(
            page.get_by_text("Đã hủy lượt đặt. Phòng đã được giải phóng.")
        ).to_be_visible(timeout=15_000)
        cancelled = True

        page.screenshot(
            path=str(
                artifact_dir
                / f"student-booking-{viewport['width']}px.png"
            ),
            full_page=True,
        )
    finally:
        if booking_id is not None and not cancelled:
            token = page.evaluate(
                "() => localStorage.getItem('seatsense_access_token')"
            )
            assert token, "Cannot clean up booking without an access token"
            response = httpx.delete(
                f"{backend_url}/api/v1/bookings/{booking_id}",
                headers={"Authorization": f"Bearer {token}"},
                timeout=15,
            )
            if response.status_code not in (204, 404):
                response.raise_for_status()
