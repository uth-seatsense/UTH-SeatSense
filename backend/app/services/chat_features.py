"""Interactive answers. No booking mutations are performed by chat."""
from datetime import date, datetime, timedelta
import re
import unicodedata

from sqlalchemy import select

from app.models.room import Room
from app.models.campus import Campus
from app.schemas.chat import ChatResponse, SuggestedAction, ChatRoomLink
from app.services.booking_service import BookingError, MAX_ADVANCE_DAYS
from app.services.library_chat_context import VIETNAM_TIME


def normalize(value):
    value = unicodedata.normalize("NFD", value.lower().replace("đ", "d"))
    return " ".join("".join(c for c in value if not unicodedata.combining(c)).split())


def parse_day(text, today):
    iso = re.search(r"\b(\d{4}-\d\d-\d\d)\b", text)
    if iso:
        return date.fromisoformat(iso[1])
    match = re.search(r"\b(\d{1,2})/(\d{1,2})(?:/(\d{4}))?\b", text)
    if match:
        return date(int(match[3] or today.year), int(match[2]), int(match[1]))
    if "ngay kia" in text:
        return today + timedelta(days=2)
    if "mai" in text.split():
        return today + timedelta(days=1)
    if "hom nay" in text or "bay gio" in text:
        return today
    return None


def room_snapshot(service, db, campus=None):
    from app.services.chat_service import RoomsArgs
    result = service._rooms(db, RoomsArgs(campus_code=campus, room_type="free_area"), limit=None)
    rows = result["rooms"]
    cards = [ChatRoomLink(
        room_id=r["room_id"], label=f'{r["room_code"]} — {r["room_name"]}',
        url="/dashboard", data_status=r["data_status"], current_count=r["current_count"],
        capacity=r.get("capacity"), campus_code=r["campus_code"], room_type="free_area",
        available_seats=r["available_seats"], recorded_at=r["recorded_at"],
    ) for r in rows]
    fresh = [c for c in cards if c.data_status == "fresh" and c.available_seats is not None]
    lines = [f"{c.label}: ước tính còn {c.available_seats} chỗ." for c in fresh]
    if fresh and max(c.available_seats for c in fresh) > 0:
        best = max(fresh, key=lambda c: c.available_seats)
        lines.insert(0, f"Trong các khu có dữ liệu mới, {best.label} còn nhiều chỗ nhất.")
    if not lines:
        lines.append("Chưa có dữ liệu mới để xác nhận số chỗ trống.")
    return ChatResponse(answer="\n".join(lines), room_links=cards,
        warnings=[c.label + ": chưa xác minh được số chỗ hiện tại." for c in cards if c not in fresh],
        tools_used=["get_rooms_and_occupancy"])


def quiet_hours(db, campus):
    from sqlalchemy import func
    from app.models.occupancy_record import OccupancyRecord as O
    now = datetime.now(VIETNAM_TIME)
    stamp = (func.strftime("%Y-%m-%d %H", O.recorded_at, "+7 hours")
             if db.get_bind().dialect.name == "sqlite" else
             func.to_char(func.timezone("Asia/Ho_Chi_Minh", O.recorded_at), "YYYY-MM-DD HH24"))
    q = (select(Room.id, Room.code, Campus.code, stamp, func.avg(O.current_count))
         .select_from(O).join(Room, Room.id == O.room_id).join(Campus, Campus.campus_id == Room.campus_id)
         .where(Room.room_type == "free_area", Room.is_active.is_(True), Campus.is_active.is_(True),
                Room.status == "active", O.source == "cv", O.recorded_at.between(now-timedelta(days=14), now)))
    if campus:
        q = q.where(Campus.code == campus)
    samples = {}
    for rid, code, site, key, mean in db.execute(q.group_by(Room.id, Room.code, Campus.code, stamp)):
        hour = int(key[-2:])
        samples.setdefault((rid, site, code, hour), []).append(float(mean))
    best = {}
    for (rid, site, code, hour), values in samples.items():
        if len(values) >= 3:
            item = (sum(values)/len(values), hour, site, code, len(values))
            best[rid] = min(best.get(rid, item), item)
    lines = [f"{site} · {code} · {h:02}–{h+1:02}h, trung bình {avg:.1f} người ({n} ngày)."
             for avg,h,site,code,n in sorted(best.values())[:10]]
    return ChatResponse(answer=("Giờ ít đông theo camera trong 14 ngày qua, chỉ xét giờ có ít nhất 3 ngày ghi nhận. Đây là số liệu lịch sử. Hãy kiểm tra giờ mở cửa trước khi đến.\n"+"\n".join(lines)
        if lines else "Chưa đủ dữ liệu camera trong 14 ngày qua để gợi ý giờ ít đông. Cần ít nhất 3 ngày ghi nhận cùng khung giờ."),
        tools_used=["get_rooms_and_occupancy"])


def interactive(service, db, user, request):
    text = normalize(request.message).strip(" .?!")
    if (user.role == "student" and re.search(r"\b(lich dat|lich phong|luot dat|ve qr|ma check-in|ma qr)\b", text)
            and re.search(r"\b((nguoi|sinh vien|ban|user|tai khoan|nguoi dung) khac|cua (ban|sinh vien|mssv|user) \w+)\b", text)):
        return ChatResponse(
            answer="Để bảo vệ quyền riêng tư, bạn chỉ có thể xem lịch và vé của chính mình. Mình không thể cung cấp lịch hay mã QR của người khác.",
            suggested_actions=[SuggestedAction(type="view_my_bookings",label="Lịch đặt của tôi",url="/my-bookings")])
    campus = re.search(r"\b(?:cs|co so)\s*([13])\b", text)
    if re.search(r"\b(mat tin hieu|mat ket noi|camera offline|camera nao dang loi)\b", text):
        single = len(set(re.findall(r"(?:cs|co so)\s*([13])", text))) == 1
        result = room_snapshot(service, db, "CS"+campus[1] if campus and single else None)
        offline = [card for card in result.room_links if card.data_status == "offline"]
        result.answer = ("Các khu tự học mất tín hiệu:\n" + "\n".join(
            f"• {card.campus_code} · {card.label}" for card in offline
        ) if offline else "Chưa ghi nhận khu tự học nào có trạng thái mất tín hiệu." if result.room_links
            else "Không có dữ liệu khu tự học để kiểm tra tín hiệu.")
        result.room_links = [card for card in result.room_links if card.data_status != "fresh"]
        result.warnings = ["Không dùng số đếm cũ để tính chỗ trống."] if result.room_links else []
        return result
    if re.search(r"(gio nao|may gio|luc nao|khung gio|thuong|lich su).*(it dong|vang|thua nguoi)|it dong.*(gio nao|luc nao|may gio)", text):
        return quiet_hours(db, "CS"+campus[1] if campus and len(set(re.findall(r"(?:cs|co so)\s*([13])",text)))==1 else None)
    if re.search(r"\b(mat do|camera|it dong|dong nhat|nhieu cho nhat|so nguoi|so sanh hai co so)\b", text) and not re.search(r"dat phong|chuyen de|mat tin hieu|lich su|du doan|hom qua|ngay mai|ngay kia",text):
        single = len(set(re.findall(r"(?:cs|co so)\s*([13])", text))) == 1
        return room_snapshot(service, db, "CS"+campus[1] if campus and single else None)
    if user.role != "student":
        return None
    # Carry forward only an explicit request for clarification, never an old booking.
    if request.history and request.history[-1].role == "assistant" and request.history[-1].content.startswith("Bạn muốn đặt ngày nào"):
        previous = next((m.content for m in reversed(request.history) if m.role == "user"), "")
        text = normalize(previous) + " " + text
    if not re.search(r"\b(dat (?:giup .*? )?phong|dang k[iy] phong|dat giup|dat pcd|pcd\s*\d+.*(?:trong|ca)|phong.*trong gio nao)\b",text):
        return None
    if re.search(r"\b(huy|doi|cach|huong dan|quy dinh|toi da|toi thieu|lich dat|khong dat|da dat|tu hoc|gio mo cua|tai sao)\b", text):
        return None
    now = datetime.now(VIETNAM_TIME)
    try:
        day = parse_day(text, now.date())
    except ValueError:
        return ChatResponse(answer="Ngày không hợp lệ. Bạn nhập ngày theo dạng DD/MM/YYYY nhé.")
    if day is None:
        return ChatResponse(answer="Bạn muốn đặt ngày nào? Ví dụ: ngày mai ở CS1, nhóm 8 người.")
    if not 0 <= (day-now.date()).days <= MAX_ADVANCE_DAYS:
        return ChatResponse(answer=f"Bạn có thể đặt từ hôm nay đến {MAX_ADVANCE_DAYS} ngày tới.")
    size = re.search(r"\b(\d+)\s*(?:nguoi|ban\b|sinh vien|thanh vien|sv\b)", text)
    count = int(size[1]) if size else 6
    if count < 6:
        return ChatResponse(answer="Phòng chuyên đề cần ít nhất 6 sinh viên. Bạn có thể chọn khu tự học.")
    campus = re.search(r"\b(?:cs|co so)\s*([13])\b", text)
    code = re.search(r"\bpcd\s*[-.]?\s*(\d+)\b", text)
    query = select(Room, Campus.code).join(Campus, Room.campus_id == Campus.campus_id).where(
        Room.is_active.is_(True), Room.status=="active", Campus.is_active.is_(True),
        Room.room_type.in_(("topic_room","group_study_room")), Room.capacity>=count)
    if campus:
        query = query.where(Campus.code=="CS"+campus[1])
    start = re.search(r"\b(\d{1,2})\s*(?:h|gio|:)\s*(\d{2})?\b", text)
    preferred = None
    if start:
        hour = int(start[1])
        if hour < 12 and re.search(r"\b(chieu|toi nay|buoi toi)\b", text):
            hour += 12
        preferred = f"{hour:02}:{start[2] or '00'}"
        if preferred not in {f"{h:02}:30" for h in range(7,19,2)}:
            return ChatResponse(answer=f"Không có ca bắt đầu lúc {preferred}. Các ca bắt đầu lúc 07:30, 09:30, 11:30, 13:30, 15:30 hoặc 17:30. Bạn chọn lại giờ nhé.")
    actions, links = [], []
    for room, site in db.execute(query.order_by(Room.capacity,Room.id)):
        if code and not re.search(rf"\bpcd[\s.-]*0*{int(code[1])}\b",normalize(room.code+" "+room.name)):
            continue
        try:
            slots = service.bookings.availability(db, room_id=room.id, day=day, now=now, refresh_no_shows=False)
        except BookingError:
            continue
        shifts = [slot.starts_at.astimezone(VIETNAM_TIME).strftime("%H:%M") for slot in slots]
        if re.search(r"\bsang\b",text):
            shifts = [s for s in shifts if s < "12:00"]
        elif re.search(r"\bchieu\b",text):
            shifts = [s for s in shifts if s >= "12:00"]
        if not shifts:
            continue
        label = f"{room.code} — {room.name} · {site}"
        url = f"/booking?roomId={room.id}&date={day}"
        if preferred and preferred not in shifts:
            continue
        if preferred:
            shifts = [preferred]
        actions.append(SuggestedAction(type="book_room", room_id=room.id, date=day, label="Đặt "+label,
            url=url, start_time=preferred if preferred in shifts else shifts[0], available_shifts=shifts,
            duration_minutes=120, participant_count=count, capacity=room.capacity,
            purpose="research" if "nghien cuu" in text else "discussion" if "thao luan" in text else "group"))
        links.append(ChatRoomLink(room_id=room.id,label=label,url=url,room_type="topic_room",capacity=room.capacity))
        if len(actions) >= 6:
            break
    return ChatResponse(answer=(f"Ngày {day:%d/%m/%Y} · Chọn phòng và kiểm tra lại ca trống trước khi xác nhận. Mình chưa giữ chỗ."
        if actions else f"Không tìm thấy ca phù hợp {preferred or ''} ngày {day:%d/%m/%Y}. Bạn thử ngày hoặc cơ sở khác nhé."),
        suggested_actions=actions or [SuggestedAction(type="view_booking",label="Mở lịch đặt phòng",url="/booking")],
        room_links=links,tools_used=["get_room_availability"])
