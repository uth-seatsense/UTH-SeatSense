import json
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
            f"Mỗi lượt kéo dài {config.booking_min_duration_minutes}–"
            f"{config.booking_max_duration_minutes} phút; đặt trước tối đa "
            f"{config.booking_max_advance_days} ngày. Giới hạn "
            f"{config.booking_max_per_day} lượt/người theo ngày UTC của giờ bắt đầu. "
            f"Hệ thống chừa {config.booking_gap_minutes} phút giữa các lượt của cùng phòng.",
        ),
        "cancel_booking": Source(
            "Màn hình Lịch đặt của tôi và cấu hình hủy hiện hành",
            "Mở Lịch đặt của tôi, chọn lượt chưa check-in còn ở trạng thái đã đặt và chọn hủy. "
            f"Hệ thống cho phép hủy online trước giờ bắt đầu ít nhất "
            f"{config.booking_cancel_cutoff_minutes} phút. Hãy kiểm tra trạng thái sau khi xác nhận.",
        ),
        "check_in": Source(
            "Vé QR và cấu hình check-in hiện hành",
            "Mở vé QR của lượt đặt còn hiệu lực trong Lịch đặt của tôi. "
            f"Cửa sổ check-in bắt đầu đúng giờ đặt và đóng sau {config.checkin_grace_minutes} phút; "
            "xem hạn cụ thể trên vé. Nếu không quét được, nhờ quầy thủ thư hỗ trợ. "
            "Chatbot không hiển thị vé hoặc mã check-in.",
        ),
    }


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
                excerpts = [
                    f"{sources[key].text}\nNguồn: {sources[key].title}." for key in chosen
                ]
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
