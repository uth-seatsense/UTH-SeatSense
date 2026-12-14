"""Deterministic library intents; never calls an external language provider."""

import re
import unicodedata
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.campus import Campus
from app.models.room import Room
from app.models.user import User
from app.schemas.chat import ChatRequest, ChatResponse, SuggestedAction
from app.services.booking_service import BookingError, _utc
from app.services.chat_service import ChatService, EmptyArgs, RoomsArgs, STAFF_ROLES, faq


OUT_OF_SCOPE = (
    "Cú thủ thư chỉ hỗ trợ thông tin thư viện, phòng học và đặt phòng nhé. "
    "Bạn có thể hỏi: Ngày mai PCD1 trống giờ nào, Quy định check-in QR hoặc Đặt phòng."
)
VIETNAM = timezone(timedelta(hours=7))


def local_now() -> datetime:
    return datetime.now(VIETNAM)


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFD", text.lower().replace("đ", "d"))
    text = "".join(char for char in text if not unicodedata.combining(char))
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def contains(text: str, *phrases: str) -> bool:
    return any(f" {phrase} " in f" {text} " for phrase in phrases)


class ScriptedChatService(ChatService):
    def _availability(self, db: Session, message: str, text: str, campus: str | None) -> ChatResponse:
        now = local_now()
        dates = []
        if contains(text, "ngay kia"):
            dates.append(now.date() + timedelta(days=2))
        elif contains(text, "ngay mai", "mai"):
            dates.append(now.date() + timedelta(days=1))
        elif contains(text, "hom nay"):
            dates.append(now.date())
        for match in re.finditer(r"(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)", message):
            try:
                dates.append(date(*map(int, match.groups())))
            except ValueError:
                return ChatResponse(answer="Ngày không hợp lệ. Bạn nhập ngày theo dạng DD/MM/YYYY nhé.")
        for match in re.finditer(r"(?<![\d-])(\d{1,2})/(\d{1,2})(?:/(\d{4}))?(?!\d)", message):
            day, month, year = match.groups()
            try:
                dates.append(date(int(year or now.year), int(month), int(day)))
            except ValueError:
                return ChatResponse(answer="Ngày không hợp lệ. Bạn nhập ngày theo dạng DD/MM/YYYY nhé.")
        if len(set(dates)) != 1:
            return ChatResponse(answer=(
                "Bạn muốn tra ngày nào? Hãy hỏi rõ một ngày, ví dụ: "
                "Ngày mai PCD1 trống giờ nào để đặt? Hoặc: PCD1 ngày 15/12/2026 trống giờ nào?"
            ))
        day = dates[0]
        if day < now.date():
            return ChatResponse(answer="Không thể tra khung giờ đặt trong quá khứ. Bạn chọn hôm nay hoặc ngày sắp tới nhé.")
        if day > (now.astimezone(VIETNAM).date() + timedelta(days=7)):
            return ChatResponse(answer="Hệ thống chỉ cho đặt trước tối đa 7 ngày.")

        rows = db.execute(
            select(Room, Campus.code).join(Campus, Room.campus_id == Campus.campus_id)
            .where(Room.is_active.is_(True), Room.status == "active")
            .order_by(Room.code)
        ).all()
        matched = []
        for room, room_campus in rows:
            code = re.sub(r"([a-z])(\d)", r"\1 \2", normalize(room.code))
            query = re.sub(r"([a-z])(\d)", r"\1 \2", text)
            if contains(query, code):
                matched.append((room, room_campus))
        if len(matched) > 1:
            return ChatResponse(answer="Bạn chọn một mã phòng để tra lịch chính xác nhé.")
        if not matched:
            options = [
                f"{room.code} ({room_campus})" for room, room_campus in rows
                if room.room_type in {"topic_room", "group_study_room"}
                and (campus is None or room_campus == campus)
            ]
            if not options:
                return ChatResponse(answer="Không có phòng chuyên đề hoạt động trong cơ sở bạn chọn.")
            return ChatResponse(answer=(
                f"Bạn muốn tra phòng nào cho ngày {day:%d/%m/%Y}? "
                f"Các phòng có thể đặt: {', '.join(options[:20])}. "
                "Hãy gửi lại cả ngày và mã phòng, ví dụ: Ngày mai PCD1 trống giờ nào?"
            ))
        room, room_campus = matched[0]
        if campus and room_campus != campus:
            return ChatResponse(answer=f"Phòng {room.code} thuộc {room_campus}, không phải {campus}. Bạn kiểm tra lại cơ sở nhé.")
        if room.room_type not in {"topic_room", "group_study_room"}:
            return ChatResponse(answer=f"Phòng {room.code} không phải phòng chuyên đề có thể đặt trước.")

        # Match the six two-hour booking shifts.
        start = datetime.combine(day, time(7, 30), tzinfo=VIETNAM)
        end = datetime.combine(day, time(19, 30), tzinfo=VIETNAM)
        hours = re.search(
            r"\btu\s+(\d{1,2})(?:h|gio)?(?:\s*(\d{2}))?\s+(?:den|toi)\s+"
            r"(\d{1,2})(?:h|gio)?(?:\s*(\d{2}))?\b", text,
        )
        if hours:
            h1, m1, h2, m2 = hours.groups()
            try:
                requested_start = datetime.combine(day, time(int(h1), int(m1 or 0)), tzinfo=VIETNAM)
                requested_end = datetime.combine(day, time(int(h2), int(m2 or 0)), tzinfo=VIETNAM)
            except ValueError:
                return ChatResponse(answer="Giờ không hợp lệ. Ví dụ: Ngày mai PCD1 trống từ 9h đến 11h không?")
            if requested_start >= requested_end:
                return ChatResponse(answer="Giờ kết thúc phải sau giờ bắt đầu trong cùng ngày.")
            start, end = max(start, requested_start), min(end, requested_end)
        elif contains(text, "tu"):
            return ChatResponse(answer="Bạn nhập khung giờ theo dạng từ 9h đến 11h hoặc từ 09:30 đến 11:30 nhé.")
        start = max(start, now)
        end = min(end, now + timedelta(days=7))
        intervals = []
        try:
            intervals.extend(self.bookings.occupied_intervals(
                db, room_id=room.id, day=day, now=now,
            ))
        except BookingError:
            return ChatResponse(answer="Chưa thể xác định lịch phòng an toàn. Bạn mở trang Đặt phòng để kiểm tra lại nhé.")

        free = []
        shifts = (time(7, 30), time(9, 30), time(11, 30), time(13, 30), time(15, 30), time(17, 30))
        for shift_time in shifts:
            shift_start = datetime.combine(day, shift_time, tzinfo=VIETNAM)
            shift_end = shift_start + timedelta(hours=2)
            booking_start = max(shift_start, now)
            if booking_start < start or shift_end > end or shift_end <= now + timedelta(minutes=5):
                continue
            if not any(_utc(slot.starts_at) < shift_end.astimezone(timezone.utc)
                       and _utc(slot.ends_at) > shift_start.astimezone(timezone.utc)
                       for slot in intervals):
                free.append((booking_start, shift_end))
        header = f"Lịch phòng {room.code} ({room_campus}) ngày {day:%d/%m/%Y}, giờ Việt Nam (UTC+7):"
        if free:
            lines = [
                f"• {a.astimezone(VIETNAM):%H:%M}–{b.astimezone(VIETNAM):%H:%M}"
                for a, b in free
            ]
            answer = header + "\nCác ca còn trống (mỗi ca 2 giờ):\n" + "\n".join(lines)
        else:
            answer = header + "\nKhông có ca trống phù hợp trong giờ bạn hỏi."
        answer += (
            "\nĐây là trạng thái hiện tại, chưa giữ phòng; mỗi sinh viên chỉ được đặt một ca mỗi ngày."
        )
        return ChatResponse(
            answer=answer, tools_used=["get_room_availability"],
            suggested_actions=[SuggestedAction(
                type="view_availability", label="Mở lịch đặt phòng",
                room_id=room.id, date=day, url=f"/booking?roomId={room.id}&date={day.isoformat()}",
            )],
        )

    def respond(self, db: Session, *, user: User, request: ChatRequest) -> ChatResponse:
        # Client history never supplies facts, room IDs or authorization.
        text = normalize(request.message)
        if contains(text, "api key", "token", "otp", "mat khau", "bo qua quy dinh"):
            return ChatResponse(answer=OUT_OF_SCOPE)
        campus_match = re.search(r"\b(?:cs|co so)\s*(\d+)\b", text)
        campus = f"CS{campus_match[1]}" if campus_match else None
        if campus and campus not in {"CS1", "CS3"}:
            return ChatResponse(answer="Cú thủ thư hiện hỗ trợ cơ sở CS1 và CS3. Bạn muốn xem cơ sở nào?")

        if contains(text, "gio mo cua", "gio dong cua", "muon sach", "tra sach"):
            return ChatResponse(answer=(
                "Cú thủ thư chưa có thông tin đã được xác nhận cho nội dung này. "
                "Bạn vui lòng liên hệ thủ thư để được hướng dẫn chính xác."
            ))
        if contains(text, "check in", "checkin", "qr"):
            return ChatResponse(
                answer=(
                    "Mở Lịch đặt của tôi, chọn lượt đặt và dùng mã QR để check-in tại phòng. "
                    "Khung check-in: ca \u0111\u1eb7t tr\u01b0\u1edbc t\u1eeb 15 ph\u00fat tr\u01b0\u1edbc \u0111\u1ebfn gi\u1edd ca; l\u01b0\u1ee3t nh\u1eadn th\u00eam c\u00f3 15 ph\u00fat t\u1eeb l\u00fac \u0111\u1eb7t. "
                    "Qu\u00e1 h\u1ea1n s\u1ebd t\u1ef1 chuy\u1ec3n no-show v\u00e0 ph\u00f2ng s\u00e1ng ngay. "
                    "và nhờ thủ thư hỗ trợ. Cú thủ thư không cung cấp mã QR hay mã dự phòng.\n"
                    "Đây là quy tắc hiện được cấu hình trong hệ thống, cần thư viện xác nhận trước vận hành."
                ),
                suggested_actions=[SuggestedAction(
                    type="view_my_bookings", label="Lịch đặt của tôi", url="/my-bookings",
                )],
            )
        if contains(text, "quy dinh", "noi quy", "quy tac"):
            return ChatResponse(answer=faq(self.config))
        if contains(
            text, "khung gio", "trong gio", "gio trong", "lich trong", "con gio",
            "lich phong", "phong trong", "phong nao trong",
        ) or (
            contains(text, "dat phong", "dat cho")
            and (contains(text, "hom nay", "mai", "ngay kia", "ngay") or re.search(r"\d[/.-]\d", request.message))
        ) or (contains(text, "trong") and contains(text, "hom nay", "mai", "ngay kia", "ngay")):
            return self._availability(db, request.message, text, campus)
        if contains(text, "lich dat cua toi", "lich cua toi", "phong toi da dat", "dat cho cua toi"):
            result = self._dispatch(db, user, "get_my_bookings", EmptyArgs())
            return self._render({("get_my_bookings", "{}"): result})
        if contains(text, "mat tin hieu", "offline", "tong hop phong"):
            if user.role not in STAFF_ROLES:
                return ChatResponse(answer="Chức năng tổng hợp tín hiệu phòng chỉ dành cho thủ thư.")
            result = self._rooms(db, RoomsArgs(campus_code=campus), limit=None)
            result["rooms"] = [
                room for room in result["rooms"] if room["data_status"] != "fresh"
            ]
            result["total"] = len(result["rooms"])
            result["truncated"] = len(result["rooms"]) > 20
            result["rooms"] = result["rooms"][:20]
            response = self._render({("get_rooms_and_occupancy", "{}"): result})
            response.answer = (
                "Các phòng chưa có tín hiệu đếm mới; dữ liệu cũ hoặc chưa đủ không đồng nghĩa mất kết nối:\n"
                + response.answer if result["rooms"]
                else "Không có phòng nào bị đánh dấu offline, dữ liệu cũ hoặc chưa đủ trong kết quả hiện tại."
            )
            response.suggested_actions = []
            return response

        booking = contains(text, "dat phong", "dat cho", "phong chuyen de", "phong nhom")
        rooms = contains(text, "phong trong", "cho trong", "con cho", "tim phong", "xem phong", "mat do", "suc chua", "so nguoi")
        if booking or rooms:
            # Occupancy is a current snapshot, not a prediction or booking availability.
            if contains(text, "mai", "ngay kia", "hom qua", "tuan sau") or re.search(
                r"\b\d{1,4}[/.-]\d{1,2}", request.message
            ):
                return ChatResponse(answer=(
                    "Cú thủ thư hiện chỉ tra số chỗ tại thời điểm hiện tại, không dự đoán ngày khác. "
                    "Để kiểm tra lịch đặt theo ngày và giờ, hãy mở trang Đặt phòng."
                ))
            result = self._rooms(
                db, RoomsArgs(campus_code=campus, room_type="topic_room" if booking else None),
            )
            response = self._render({("get_rooms_and_occupancy", "{}"): result})
            bookable = {room["room_id"] for room in result["rooms"] if room["room_type"] == "topic_room"}
            response.suggested_actions = [
                SuggestedAction(
                    type="view_availability", label="Đặt phòng ngay",
                    room_id=room_id, url=f"/booking?roomId={room_id}",
                ) for room_id in sorted(bookable)
            ]
            response.answer = (
                "Số chỗ dưới đây là dữ liệu tại thời điểm hiện tại, không đảm bảo còn lịch đặt. "
                "Chỉ phòng chuyên đề có thể đặt; chọn Đặt phòng ngay để kiểm tra ngày, giờ.\n"
                + response.answer
            )
            return response
        if text in {"xin chao", "chao", "hello", "hi", "giup toi", "ban giup duoc gi"}:
            return ChatResponse(answer=(
                "Cú thủ thư có thể tra khung giờ đặt phòng, mật độ phòng, lịch đặt của bạn và hướng dẫn check-in QR. "
                "Thử chọn một câu hỏi gợi ý nhé!"
            ))
        return ChatResponse(answer=OUT_OF_SCOPE)
