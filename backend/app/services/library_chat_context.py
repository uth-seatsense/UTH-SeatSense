import json
import re
import unicodedata
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, TypeAdapter, ValidationError

from app.core.config import Settings


VIETNAM_TIME = timezone(timedelta(hours=7))
ASK_LIBRARIAN = "Bạn có thể hỏi trực tiếp tại quầy thủ thư để biết thêm chi tiết."
UNVERIFIED_ANSWER = (
    f"Mình chưa xác minh được thông tin này từ UTH-SeatSense. {ASK_LIBRARIAN}"
)


@dataclass(frozen=True)
class Source:
    title: str
    text: str


def library_sources(config: Settings) -> dict[str, Source]:
    """Public product facts and explicitly selected runtime settings, never seed data."""
    return {
        "login_otp": Source(
            "Màn hình Đăng nhập",
            "Kiểm tra lại email trường và thư mục Spam. Nếu chưa nhận được, chọn Gửi lại mã "
            "trên trang Đăng nhập và nhập mã mới nhất tại đó. Đừng gửi mã OTP vào chat.",
        ),
        "change_booking": Source(
            "Màn hình Đặt phòng và Lịch đặt của tôi",
            "Bạn có thể kiểm tra ca mới trên trang Đặt phòng trước. Nếu lượt cũ còn trong hạn hủy "
            "ghi trên vé, hãy tự hủy rồi gửi yêu cầu đặt mới. Kiểm tra kết quả sau khi xác nhận; "
            "việc xem ca mới không giữ chỗ cho bạn.",
        ),
        "group_size": Source(
            "Điều kiện gửi yêu cầu đặt phòng",
            "Phòng chuyên đề cần ít nhất 6 người và không được vượt sức chứa của phòng đã chọn.",
        ),
        "opening_hours": Source(
            "Phạm vi dữ liệu giờ mở cửa",
            "Mình chưa có lịch mở cửa chính thức để xác nhận, kể cả ngày Chủ nhật. "
            "Bạn xem thông báo của cơ sở hoặc hỏi quầy thủ thư nhé. Ca đặt phòng không phải giờ mở cửa thư viện.",
        ),
        "weather_unavailable": Source(
            "Phạm vi của Cú thủ thư",
            "Mình không có dữ liệu thời tiết trực tiếp để xác nhận dự báo. "
            "Bạn kiểm tra ứng dụng thời tiết trước khi đi nhé.",
        ),
        "room_types": Source(
            "Chức năng phòng và khu tự học trên UTH-SeatSense",
            "Phòng chuyên đề đang hoạt động có thể gửi yêu cầu đặt theo khung giờ. "
            "Khu tự học dùng để xem số chỗ ước tính trên Tổng quan; không đặt từng ghế qua luồng này.",
        ),
        "book_room": Source(
            "Màn hình Đặt phòng",
            "Mở Đặt phòng, chọn ngày, phòng chuyên đề và khung giờ; điền thông tin được yêu cầu, "
            "rồi gửi xác nhận. Kiểm tra kết quả và vé QR trong Lịch đặt của tôi. "
            "Khung giờ hiển thị chưa phải là một lượt đặt thành công.",
        ),
        "booking_limits": Source(
            "Cấu hình đặt phòng đang áp dụng trên hệ thống",
            "Sáu ca mỗi ngày lúc 07:30, 09:30, 11:30, 13:30, 15:30, 17:30; mỗi ca 2 giờ, đóng cửa 19:30. "
            "\u0110\u1eb7t tr\u01b0\u1edbc t\u1ed1i \u0111a 7 ng\u00e0y; m\u1ed7i sinh vi\u00ean m\u1ed9t l\u01b0\u1ee3t/ng\u00e0y. "
            "Các ca có thể liền nhau, không có thời gian đệm.",
        ),
        "cancel_booking": Source(
            "Màn hình Lịch đặt của tôi và cấu hình hủy hiện hành",
            "Mở Lịch đặt của tôi và hủy trước hạn check-in ghi trên vé. Có thể hủy cả lượt đã check-in sớm khi ca chưa bắt đầu. "
            "Sau khi check-in trong ca, dùng nút Trả phòng sớm để giải phóng phòng.",
        ),
        "check_in": Source(
            "Vé QR và cấu hình check-in hiện hành",
            "Mở vé QR của lượt đặt còn hiệu lực trong Lịch đặt của tôi. "
            "Ca đặt trước cho check-in từ 15 phút trước đến đúng giờ ca; lượt nhận thêm có hạn 15 phút từ lúc đặt, cắt tại hết ca. "
            "xem hạn cụ thể trên vé. Nếu không quét được, nhờ quầy thủ thư hỗ trợ. "
            "Chatbot không hiển thị vé hoặc mã check-in.",
        ),
    }


_FAQ_QUERIES = {
    "login_otp": (r"\botp\b|\bma xac thuc\b", r"\bkhong nhan\b|\bgui lai\b|\bdang nhap\b"),
    "change_booking": (r"\b(?:doi|sua) (?:lich|gio|ca)\b", r"\bphong\b|\bdat\b"),
    "check_in": (r"\bcheck\s?in\b|\bquet (?:ma )?qr\b", r"\bcach\b|\bhuong dan\b|\bthe nao\b|\bkhi nao\b"),
    "group_size": (r"\btoi thieu\b|\bit nhat\b|\bbao nhieu nguoi\b", r"\bnguoi\b|\bthanh vien\b",
                   r"\bphong\b|\bdat\b"),
    "opening_hours": (r"\bmo cua\b|\bdong cua\b", r"\bthu vien\b|\bcs[13]\b|\bmay gio\b"),
}


def retrieve_library_answer(message: str, sources: dict[str, Source], now: datetime) -> str | None:
    """Retrieve a curated excerpt for a clear question; leave ambiguous wording to the LLM."""
    text = unicodedata.normalize("NFD", message.lower().replace("đ", "d"))
    text = "".join(char for char in text if not unicodedata.combining(char))
    text = " ".join(re.findall(r"[a-z0-9]+", text))
    if re.fullmatch(r"(?:cam on(?: ban)?(?: nhieu)? )?(?:tam biet|hen gap lai)(?: nhe)?", text):
        return "Chúc bạn học tốt! Hẹn gặp lại."
    today = now.astimezone(VIETNAM_TIME)
    if re.fullmatch(r"(?:(?:bay gio|hien tai) (?:la )?)?may gio(?: roi)?(?: theo gio viet nam)?", text):
        return f"Bây giờ là {today:%H:%M}, ngày {today:%d/%m/%Y} (giờ Việt Nam)."
    match = re.fullmatch(r"(thu (?:hai|ba|tu|nam|sau|bay)|chu nhat) tuan sau (?:la )?ngay may", text)
    if match:
        days = ("thu hai", "thu ba", "thu tu", "thu nam", "thu sau", "thu bay", "chu nhat")
        day = today.date() + timedelta(days=7 - today.weekday() + days.index(match[1]))
        return f"Ngày bạn hỏi là {day:%d/%m/%Y} (giờ Việt Nam)."
    matches = [key for key, patterns in _FAQ_QUERIES.items()
               if all(re.search(pattern, text) for pattern in patterns)]
    if len(matches) == 1 and not re.search(r"\b(?:va|dong thoi)\b",text):
        source = sources[matches[0]]
        return source.text
    return None


@lru_cache(maxsize=1)
def _instructions() -> str:
    return Path(__file__).with_name("library_chat_prompt.md").read_text(encoding="utf-8")


def system_prompt(role: str, sources: dict[str, Source], now: datetime) -> str:
    server_context = {
        "time_vietnam": now.astimezone(VIETNAM_TIME).isoformat(),
        "time_utc": now.astimezone(timezone.utc).isoformat(),
        "authenticated_role": role,
        "sources": {key: asdict(source) for key, source in sources.items()},
    }
    return _instructions() + "\n\nUTH_SYSTEM_CONTEXT:\n" + json.dumps(
        server_context, ensure_ascii=False,
    )


class _Directive(BaseModel):
    model_config = ConfigDict(extra="forbid")


class _SourceAnswer(_Directive):
    kind: Literal["answer"]
    source_ids: list[str] = Field(max_length=5)
    has_unverified_details: StrictBool = False


class _Clarification(_Directive):
    kind: Literal["clarify"]
    field: Literal["campus", "room", "date", "room_and_date", "seat_or_room"]


class _Status(_Directive):
    kind: Literal["unverified", "greeting", "out_of_scope"]


_PLAN = TypeAdapter(Annotated[_SourceAnswer | _Clarification | _Status, Field(discriminator="kind")])

_QUESTIONS = {
    "campus": "Bạn muốn tra ở cơ sở nào?",
    "room": "Bạn muốn tra phòng hoặc khu tự học nào?",
    "date": "Bạn muốn tra ngày và khung giờ nào?",
    "room_and_date": "Bạn muốn tra phòng nào, vào ngày và khung giờ nào?",
    "seat_or_room": "Bạn muốn xem chỗ tự học đang trống hay tra lịch đặt phòng chuyên đề?",
}


def grounded_text(content: str | None, sources: dict[str, Source], *, has_live_data: bool) -> str:
    """Render only verified excerpts or a bounded conversation state, never model prose."""
    if content:
        try:
            plan = _PLAN.validate_json(content)
        except ValidationError:
            pass
        else:
            if isinstance(plan, _SourceAnswer):
                chosen = dict.fromkeys(plan.source_ids)
                if any(key not in sources for key in chosen):
                    return UNVERIFIED_ANSWER
                excerpts = [sources[key].text for key in chosen]
                if plan.has_unverified_details:
                    if not excerpts and not has_live_data:
                        return UNVERIFIED_ANSWER
                    excerpts.append(f"Mình chưa xác minh được phần còn lại. {ASK_LIBRARIAN}")
                if excerpts:
                    return "\n\n".join(excerpts)
            elif isinstance(plan, _Clarification):
                return _QUESTIONS[plan.field]
            elif plan.kind == "greeting":
                return "Chào bạn! Bạn muốn xem chỗ trống, tra lịch hay tìm hiểu cách đặt phòng?"
            elif plan.kind == "out_of_scope":
                return "Mình hỗ trợ các câu hỏi về phòng, chỗ tự học, lịch đặt và check-in của thư viện."
            else:
                return UNVERIFIED_ANSWER
    return "" if has_live_data else UNVERIFIED_ANSWER
