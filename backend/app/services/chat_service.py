import json
import logging
import re
import unicodedata
from datetime import date as CalendarDate, datetime, timedelta, timezone
from time import monotonic
from typing import Literal

import httpx
from pydantic import BaseModel, ConfigDict, Field, StrictInt, ValidationError, field_validator
from sqlalchemy import select
from sqlalchemy.exc import OperationalError, ProgrammingError
from sqlalchemy.orm import Session

from app.api.errors import api_error
from app.core.config import Settings
from app.models.room import Room
from app.models.user import User
from app.schemas.chat import (
    ChatRequest,
    ChatResponse,
    ChatRoomLink,
    SuggestedAction,
)
from app.services.booking_service import BookingError, BookingService, _utc
from app.services.library_chat_context import (
    ASK_LIBRARIAN,
    VIETNAM_TIME,
    Source,
    grounded_text,
    library_sources,
    retrieve_library_answer,
    system_prompt,
)
from app.services.occupancy_service import OccupancyService


logger = logging.getLogger(__name__)
MAX_ITEMS = 20
MAX_LLM_ROUNDS = 3
MAX_TOOL_CALLS = 8
MAX_LLM_BYTES = 256 * 1024
UNAVAILABLE = "hiện chưa đủ dữ liệu để xác nhận tình trạng hiện tại"
STAFF_ROLES = frozenset({"librarian", "admin"})
TOPIC_BOOKING_STATUS = {
    "available": "chưa có lượt đặt đang giữ phòng; kiểm tra lịch trước khi đặt",
    "awaiting_checkin": "đang chờ check-in theo lịch đặt",
    "in_use": "đang sử dụng theo lịch đặt đã check-in",
}
TOOL_NAMES = (
    "get_rooms_and_occupancy",
    "get_room_availability",
    "get_my_bookings",
    "get_librarian_summary",
)


class RoomsArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    campus_code: Literal["CS1", "CS3"] | None = None
    room_type: Literal["free_area", "topic_room"] | None = None


class AvailabilityArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    room_id: StrictInt = Field(gt=0, le=2**63 - 1)
    date: CalendarDate

    @field_validator("date", mode="before")
    @classmethod
    def iso_date_only(cls, value):
        if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            raise ValueError("Expected an ISO calendar date")
        return value


class EmptyArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")


ARGUMENT_MODELS = {
    "get_rooms_and_occupancy": RoomsArgs,
    "get_room_availability": AvailabilityArgs,
    "get_my_bookings": EmptyArgs,
    "get_librarian_summary": EmptyArgs,
}


class ToolFunction(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    arguments: str = Field(max_length=4096)


class ToolCall(BaseModel):
    # Gemini returns a thought signature for subsequent tool turns.
    extra_content: dict | None = None
    id: str = Field(min_length=1, max_length=200, pattern=r"^[a-zA-Z0-9_-]+$")
    type: Literal["function"]
    function: ToolFunction


class LLMMessage(BaseModel):
    role: Literal["assistant"]
    content: str | None = None
    tool_calls: list[ToolCall] = Field(default_factory=list, max_length=MAX_TOOL_CALLS)


def faq(config: Settings) -> str:
    """Compatibility text for the explicitly selected scripted mode."""
    return (
        "Quy định đặt phòng: sáu ca mỗi ngày lúc 07:30, 09:30, 11:30, 13:30, 15:30 và 17:30; "
        "mỗi ca 2 giờ, đóng cửa 19:30; đặt trước tối đa 7 ngày và mỗi sinh viên một lượt/ngày. "
        "Lượt đặt trước giờ ca check-in từ 15 phút trước đến đúng giờ ca. Lượt nhận thêm khi phòng sáng "
        "check-in trong 15 phút từ lúc đặt, tối đa đến hết ca. Quá hạn tự chuyển no-show và phòng sáng ngay. "
        "Trong năm phút cuối ca không nhận đặt; trả phòng sớm bằng xác nhận của sinh viên. "
        "Nếu không quét được QR, mở lịch đặt để xem mã dự phòng và nhờ thủ thư hỗ trợ; "
        "chatbot không phát hành hoặc tiết lộ mã QR/mã dự phòng. "
        "Sinh viên có thể hủy trước hạn check-in, kể cả đã check-in sớm nhưng ca chưa bắt đầu."
    )


def tools_for_role(role: str) -> list[dict]:
    descriptions = {
        "get_rooms_and_occupancy": "Tra khu tự học, chỗ trống ước tính và trạng thái đặt phòng chuyên đề.",
        "get_room_availability": "Tra khoảng BẬN của phòng chuyên đề trong một ngày UTC.",
        "get_my_bookings": "Tra lịch đặt của chính tài khoản đang đăng nhập; không nhận user_id.",
        "get_librarian_summary": "Tổng hợp tình trạng phòng cho thủ thư/admin, không có danh tính sinh viên.",
    }
    tools = []
    for name in TOOL_NAMES:
        if name == "get_librarian_summary" and role not in STAFF_ROLES:
            continue
        parameters = ARGUMENT_MODELS[name].model_json_schema()
        parameters["required"] = list(parameters.get("properties", {}))
        for value in parameters.get("properties", {}).values():
            value.pop("default", None)
        tools.append({
            "type": "function",
            "function": {
                "name": name, "description": descriptions[name],
                "strict": True, "parameters": parameters,
            },
        })
    return tools


def _responses_payload(model: str, messages: list[dict], tools: list[dict]) -> dict:
    items = []
    for message in messages:
        role = message["role"]
        if role == "tool":
            items.append({"type": "function_call_output", "call_id": message["tool_call_id"],
                          "output": message["content"]})
            continue
        if message.get("content"):
            kind = "output_text" if role == "assistant" else "input_text"
            items.append({"role": role, "content": [{"type": kind, "text": message["content"]}]})
        for call in message.get("tool_calls", []):
            items.append({"type": "function_call", "call_id": call["id"], **call["function"]})
    # The gateway rejects some schema annotations; dispatch still validates
    # every argument using the full Pydantic model.
    wire_tools = []
    for tool in tools:
        function = tool["function"]
        schema = function["parameters"]
        allowed = {"type", "enum", "anyOf"}
        parameters = {
            **{key: value for key, value in schema.items() if key != "title"},
            "properties": {
                name: {key: value for key, value in prop.items() if key in allowed}
                for name, prop in schema["properties"].items()
            },
        }
        wire_tools.append({"type": "function", **function, "parameters": parameters})
    return {
        "model": model, "input": items, "stream": True, "store": False,
        "tools": wire_tools,
        "tool_choice": "auto",
    }


def _responses_message(body: bytes) -> LLMMessage:
    # Only finalized output from a completed stream can dispatch tools.
    completed = None
    for frame in body.decode("utf-8").replace("\r\n", "\n").split("\n\n"):
        data = "\n".join(line[5:].lstrip(" ") for line in frame.split("\n")
                         if line.startswith("data:"))
        if not data or data == "[DONE]":
            continue
        event = json.loads(data)
        if event["type"] in {"error", "response.failed", "response.incomplete"}:
            raise ValueError("Failed Responses stream")
        if event["type"] == "response.completed":
            completed = event["response"]
    if not isinstance(completed, dict) or completed.get("status") != "completed":
        raise ValueError("Missing completed response")
    output = completed["output"]
    if not isinstance(output, list) or not output:
        raise ValueError("Invalid Responses output")
    calls = [
        {"id": item["call_id"], "type": "function",
         "function": {"name": item["name"], "arguments": item["arguments"]}}
        for item in output if item["type"] == "function_call"
    ]
    prose = [
        part["text"]
        for item in output if item["type"] == "message" and item.get("role") == "assistant"
        for part in item["content"] if part["type"] == "output_text"
    ]
    return LLMMessage.model_validate({
        "role": "assistant", "tool_calls": calls, "content": "\n".join(prose) or None,
    })


class ChatLLMClient:
    """Fixed provider origin: tool arguments cannot select a URL or HTTP method."""

    def __init__(self, config: Settings, transport: httpx.BaseTransport | None = None):
        self.config = config
        self.transport = transport

    def complete(self, messages: list[dict], tools: list[dict], timeout: float | None) -> LLMMessage:
        if timeout is not None and timeout <= 0:
            raise api_error(504, "chat_timeout", "The chat time budget was exceeded")
        deadline = monotonic() + timeout if timeout is not None else None
        key = self.config.llm_api_key
        if key is None or not key.get_secret_value().strip():
            raise api_error(503, "chat_unavailable", "The chat assistant is not configured")
        payload = {
            "model": self.config.llm_model,
            "messages": messages,
            "tools": tools,
            "tool_choice": "auto",
            "parallel_tool_calls": False,
            "temperature": 0,
            "max_completion_tokens": 900,
            "store": False,
        }
        shopai = self.config.llm_provider == "shopaipro"
        url = "https://api.openai.com/v1/chat/completions"
        if self.config.llm_provider == "gemini":
            url = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
            payload.pop("store")
            payload.pop("parallel_tool_calls")
            payload["max_tokens"] = payload.pop("max_completion_tokens")
            if not tools:
                payload.pop("tools")
                payload.pop("tool_choice")
        elif shopai:
            url = "https://api.shopaipro.tech/v1/responses"
            payload = _responses_payload(self.config.llm_model, messages, tools)
        try:
            with httpx.Client(
                timeout=httpx.Timeout(None, connect=10.0, write=10.0, pool=10.0)
                if timeout is None else timeout,
                follow_redirects=False, trust_env=False,
                transport=self.transport,
            ) as client:
                with client.stream(
                    "POST", url,
                    headers={"Authorization": f"Bearer {key.get_secret_value()}"},
                    json=payload,
                ) as response:
                    if response.status_code != 200:
                        logger.warning("Chat provider %s returned HTTP %s",
                                       self.config.llm_provider, response.status_code)
                        raise api_error(
                            503, "chat_llm_unavailable", "The language service is unavailable"
                        )
                    body = bytearray()
                    for chunk in response.iter_bytes():
                        if deadline is not None and monotonic() >= deadline:
                            raise api_error(504, "chat_timeout", "The chat time budget was exceeded")
                        body.extend(chunk)
                        if len(body) > MAX_LLM_BYTES:
                            raise ValueError("Oversized LLM response")
            if shopai:
                return _responses_message(body)
            return LLMMessage.model_validate(json.loads(body)["choices"][0]["message"])
        except httpx.TimeoutException:
            logger.warning("Chat provider %s timed out", self.config.llm_provider)
            raise api_error(504, "chat_timeout", "The language service timed out") from None
        except httpx.HTTPError:
            logger.warning("Chat provider %s transport failed", self.config.llm_provider)
            raise api_error(
                503, "chat_llm_unavailable", "The language service is unavailable"
            ) from None
        except (ValueError, KeyError, IndexError, TypeError):
            # Never include provider bodies, request headers or keys in an error.
            raise api_error(502, "chat_llm_invalid_response", "Invalid language service response") from None


def _label(value: str) -> str:
    return " ".join(value.split())[:150]


def _vietnam_time(value: str) -> str:
    return datetime.fromisoformat(value).astimezone(VIETNAM_TIME).strftime("%H:%M %d/%m/%Y")


from app.services.chat_features import interactive


class ChatService:
    def __init__(self, config: Settings, llm: ChatLLMClient | None = None):
        self.config = config
        self.llm = llm or ChatLLMClient(config)
        self.bookings = BookingService(config)

    def respond(self, db: Session, *, user: User, request: ChatRequest) -> ChatResponse:
        if (answer := interactive(self, db, user, request)) is not None:
            return answer
        if (answer := self._direct_room_answer(db, request.message)) is not None:
            return answer
        now = datetime.now(timezone.utc)
        sources = library_sources(self.config) if self.config.chat_rag_enabled else {}
        if sources and (answer := retrieve_library_answer(request.message, sources, now)) is not None:
            return ChatResponse(answer=answer, citations=[s.title for s in sources.values() if s.text == answer])
        budget = self.config.chat_timeout_seconds
        deadline = monotonic() + budget if budget else None
        try:
            instructions = system_prompt(user.role, sources, now)
        except (OSError, UnicodeError):
            raise api_error(503, "chat_context_unavailable", "Chat knowledge is unavailable") from None
        messages = [{"role": "system", "content": instructions}]
        messages.extend(item.model_dump() for item in request.history)
        messages.append({"role": "user", "content": request.message})
        tools = tools_for_role(user.role)
        results: dict[tuple[str, str], dict] = {}
        call_ids: set[str] = set()
        calls_used = 0
        answer_plan = None
        for _ in range(MAX_LLM_ROUNDS):
            remaining = deadline - monotonic() if deadline is not None else None
            reply = self.llm.complete(messages, tools, remaining)
            if deadline is not None and monotonic() >= deadline:
                raise api_error(504, "chat_timeout", "The chat time budget was exceeded")
            if not reply.tool_calls:
                answer_plan = reply.content
                break
            calls_used += len(reply.tool_calls)
            if calls_used > MAX_TOOL_CALLS:
                raise api_error(502, "chat_tool_limit", "Too many language service tool calls")
            validated = []
            for call in reply.tool_calls:
                if call.id in call_ids:
                    raise api_error(502, "chat_llm_invalid_response", "Duplicate tool call ID")
                call_ids.add(call.id)
                name = call.function.name
                if name == "get_librarian_summary" and user.role not in STAFF_ROLES:
                    raise api_error(403, "forbidden", "This role cannot access the requested tool")
                if name not in ARGUMENT_MODELS:
                    raise api_error(502, "chat_llm_invalid_response", "Unknown language service tool")
                try:
                    args = ARGUMENT_MODELS[name].model_validate_json(call.function.arguments)
                except ValidationError:
                    raise api_error(
                        502, "chat_llm_invalid_response", "Invalid language service tool arguments"
                    ) from None
                validated.append((call, name, args))
            messages.append(reply.model_dump(exclude_none=True))
            for call, name, args in validated:
                cache_key = (name, args.model_dump_json())
                if cache_key not in results:
                    try:
                        results[cache_key] = self._dispatch(db, user, name, args)
                    except (OperationalError, ProgrammingError):
                        raise api_error(
                            503, "chat_data_unavailable",
                            f"Mình chưa thể tra cứu dữ liệu của thư viện lúc này. {ASK_LIBRARIAN}",
                        ) from None
                messages.append({
                    "role": "tool", "tool_call_id": call.id,
                    "content": json.dumps(results[cache_key], ensure_ascii=False),
                })
        return self._render(results, plan=answer_plan, sources=sources)

    def _direct_room_answer(self, db: Session, message: str) -> ChatResponse | None:
        text = unicodedata.normalize("NFD", message.lower().replace("đ", "d"))
        text = "".join(char for char in text if not unicodedata.combining(char))
        text = " ".join(re.findall(r"[a-z0-9]+", text))
        if self.config.chat_rag_enabled and re.fullmatch(r"(?:(?:huong dan (?:cach )?|cach ))?dat phong(?: chuyen de)?", text):
            source = library_sources(self.config)["book_room"]
            return ChatResponse(answer=source.text, suggested_actions=[
                SuggestedAction(type="view_booking", label="Mở trang Đặt phòng", url="/booking"),
            ])
        shift_query = re.fullmatch(
            r"(hom nay|ngay mai|ngay kia) (?:cs\s*|co so )([13]) "
            r"co khung gio phong chuyen de nao con trong",
            text,
        )
        if shift_query:
            relative, campus_number = shift_query.groups()
            now = datetime.now(timezone.utc)
            day = now.astimezone(VIETNAM_TIME).date() + timedelta(
                days={"hom nay": 0, "ngay mai": 1, "ngay kia": 2}[relative],
            )
            campus = f"CS{campus_number}"
            try:
                result = self._rooms(db, RoomsArgs(campus_code=campus, room_type="topic_room"))
                if not result["rooms"]:
                    return self._render({("get_rooms_and_occupancy", "{}"): result})
                lines = [f"Ca đặt phòng chuyên đề {campus} ngày {day:%d/%m/%Y} (giờ Việt Nam):"]
                actions = []
                for room in result["rooms"]:
                    room_id = room["room_id"]
                    label = f'{room["room_code"]} — {room["room_name"]}'
                    slots = self.bookings.availability(
                        db, room_id=room_id, day=day, now=now, refresh_no_shows=False,
                    )
                    times = ", ".join(
                        f"{slot.starts_at.astimezone(VIETNAM_TIME):%H:%M}–"
                        f"{slot.ends_at.astimezone(VIETNAM_TIME):%H:%M}" for slot in slots
                    )
                    lines.append(f"{label}: {times or 'không còn ca trống'}.")
                    if slots:
                        actions.append(SuggestedAction(
                            type="view_availability", label=f"Đặt phòng: {label}",
                            url=f"/booking?roomId={room_id}&date={day.isoformat()}",
                            room_id=room_id, date=day,
                        ))
                if result["truncated"]:
                    lines.append("Danh sách chưa đầy đủ; xem thêm trên trang Đặt phòng.")
                lines.append("Các ca này chưa được giữ chỗ; hệ thống kiểm tra lại khi bạn xác nhận.")
                return ChatResponse(answer="\n".join(lines), suggested_actions=actions,
                                    tools_used=["get_room_availability"])
            except (BookingError, OperationalError, ProgrammingError):
                raise api_error(503, "chat_data_unavailable", "Chưa thể tra cứu lịch phòng lúc này.") from None
        topic = re.fullmatch(r"(?:ben )?(?:cs|co so) ([13]) co phong chuyen de khong", re.sub(r"\bcs([13])\b", r"cs \1", text))
        study = re.fullmatch(
            r"(?:khu|phong) tu hoc (?:cs\s*|co so )([13]) (?:hien |bay gio )?"
            r"(?:con bao nhieu cho|con cho khong|co dong khong)", text,
        )
        if not (topic or study):
            return None
        campus = f"CS{(topic or study)[1]}"
        try:
            result = self._rooms(db, RoomsArgs(campus_code=campus, room_type="topic_room" if topic else "free_area"))
        except (OperationalError, ProgrammingError):
            raise api_error(503, "chat_data_unavailable", "Chưa thể tra cứu dữ liệu thư viện lúc này.") from None
        return self._render({("get_rooms_and_occupancy", "{}"): result})

    def _dispatch(self, db: Session, user: User, name: str, args: BaseModel) -> dict:
        if name == "get_rooms_and_occupancy":
            return self._rooms(db, args)
        if name == "get_room_availability":
            try:
                slots = self.bookings.occupied_intervals(db, room_id=args.room_id, day=args.date)
            except BookingError as error:
                return {"error": error.code}
            return {
                "room_id": args.room_id, "date": args.date.isoformat(),
                "timezone": "UTC",
                "busy_slots": [slot.model_dump(mode="json") for slot in slots],
            }
        if name == "get_my_bookings":
            items, total = self.bookings.list_for_user(
                db, user_id=user.user_id, limit=MAX_ITEMS, offset=0, refresh_no_shows=False
            )
            return {
                "total": total, "truncated": total > len(items),
                "bookings": [{
                    "booking_id": item.booking_id, "room_id": item.room_id,
                    "starts_at": _utc(item.start_time).isoformat(),
                    "ends_at": _utc(item.end_time).isoformat(),
                    "status": item.status,
                } for item in items],
            }
        if name == "get_librarian_summary":
            if user.role not in STAFF_ROLES:
                raise api_error(403, "forbidden", "This role cannot access the requested tool")
            rooms = self._rooms(db, RoomsArgs(), limit=None)["rooms"]
            statuses = {state: 0 for state in ("fresh", "stale", "offline", "insufficient")}
            for room in rooms:
                statuses[room["data_status"]] += 1
            study_areas = [room for room in rooms if room["room_type"] == "free_area"]
            seat_counts = [room["available_seats"] for room in study_areas]
            return {
                "total_rooms": len(rooms), "rooms_by_data_status": statuses,
                "available_seats": sum(seat_counts)
                if seat_counts and all(count is not None for count in seat_counts) else None,
            }
        raise api_error(502, "chat_llm_invalid_response", "Unknown language service tool")

    @staticmethod
    def _rooms(db: Session, args: RoomsArgs, limit: int | None = MAX_ITEMS) -> dict:
        active = db.execute(
            select(Room.id, Room.room_type)
            .where(Room.is_active.is_(True), Room.status == "active")
        ).all()
        room_types = {
            identity: {"reading_room": "free_area", "group_study_room": "topic_room"}.get(kind, kind)
            for identity, kind in active
        }
        rooms = []
        for row in OccupancyService.current_room_counts(db, campus=args.campus_code):
            kind = room_types.get(row["room_id"])
            if kind is None or (args.room_type is not None and kind != args.room_type):
                continue
            state = row["data_status"]
            is_topic = kind == "topic_room"
            booking_status = row.get("booking_status") if is_topic else None
            if state == "fresh" and (
                (is_topic and booking_status not in TOPIC_BOOKING_STATUS)
                or (not is_topic and row["available_seats"] is None)
            ):
                state = "insufficient"
            # Offline may still carry historical numbers in the occupancy service.
            # Do not expose those numbers as official current counts to the model.
            trusted = state == "fresh"
            recorded = row.get("recorded_at")
            rooms.append({
                "room_id": row["room_id"], "room_code": _label(row["room_code"]),
                "room_name": _label(row["room_name"]), "room_type": kind,
                "campus_code": row["campus_code"], "data_status": state,
                "available_seats": row["available_seats"] if trusted and not is_topic else None,
                "current_count": row["current_count"] if trusted and not is_topic else None,
                "capacity": row.get("capacity"),
                "booking_status": booking_status if trusted else None,
                "recorded_at": _utc(recorded).isoformat() if recorded else None,
            })
        total = len(rooms)
        return {
            "rooms": rooms if limit is None else rooms[:limit],
            "total": total, "truncated": limit is not None and total > limit,
            "campus_code": args.campus_code, "room_type": args.room_type,
        }

    def _render(
        self, results: dict[tuple[str, str], dict], *, plan: str | None = None,
        sources: dict[str, Source] | None = None,
    ) -> ChatResponse:
        lines = []
        warnings = []
        needs_librarian = False
        links: dict[int, ChatRoomLink] = {}
        actions: dict[tuple[str, int | None, str | None], SuggestedAction] = {}
        names = []
        has_rooms = any(name == "get_rooms_and_occupancy" and result.get("rooms")
                        for (name, _), result in results.items())
        errors = {
            "room_not_found": "Không tìm thấy phòng đang hoạt động.",
            "room_not_bookable": "Phòng này không phải phòng chuyên đề có thể đặt.",
            "invalid_booking_date": "Ngày tra cứu không được nằm trong quá khứ (UTC).",
            "booking_advance_limit": "Ngày tra cứu vượt quá giới hạn đặt trước được cấu hình.",
            "availability_limit_exceeded": "Lịch phòng quá lớn để trả an toàn; hãy xem trực tiếp lịch phòng.",
        }
        for (name, _), result in results.items():
            if name not in names:
                names.append(name)
            if "error" in result:
                error = result["error"]
                lines.append(errors.get(error, "Chưa thể tra cứu dữ liệu được yêu cầu."))
                if error not in {"room_not_bookable", "invalid_booking_date", "booking_advance_limit"}:
                    needs_librarian = True
                continue
            if name == "get_rooms_and_occupancy":
                if not result["rooms"]:
                    campus = result.get("campus_code")
                    if campus in {"CS1", "CS3"} and result.get("room_type") == "topic_room":
                        lines.append(f"Hiện {campus} không có phòng chuyên đề đang hoạt động để đặt trước.")
                    elif not has_rooms:
                        lines.append("Không tìm thấy phòng đang hoạt động phù hợp bộ lọc.")
                        needs_librarian = True
                for room in result["rooms"]:
                    label = f'{room["room_code"]} — {room["room_name"]}'
                    state = room["data_status"]
                    if state == "fresh" and room["room_type"] == "topic_room":
                        detail = TOPIC_BOOKING_STATUS[room["booking_status"]]
                    elif state == "fresh":
                        detail = f'{room["available_seats"]} chỗ trống (ước tính từ dữ liệu đếm hiện tại)'
                        if room["recorded_at"]:
                            detail += f' · ghi nhận {_vietnam_time(room["recorded_at"])} (GMT+7)'
                    elif state == "stale":
                        detail = "dữ liệu đã cũ; chưa thể xác nhận số chỗ trống hiện tại"
                        warnings.append("Dữ liệu phòng đã cũ (stale), cần cập nhật trước khi sử dụng.")
                        needs_librarian = True
                    else:
                        detail = UNAVAILABLE
                        warnings.append(UNAVAILABLE)
                        needs_librarian = True
                    lines.append(f"{label}: {detail}.")
                    links[room["room_id"]] = ChatRoomLink(
                        room_id=room["room_id"], label=label, url=f'/rooms/{room["room_id"]}',
                        data_status=state, available_seats=room["available_seats"],
                        current_count=room.get("current_count") if state == "fresh" else None,
                        capacity=room.get("capacity"), campus_code=room.get("campus_code"),
                        room_type=room.get("room_type"),
                        recorded_at=room["recorded_at"],
                    )
                    if room["room_type"] == "free_area":
                        actions[("view_room", room["room_id"], None)] = SuggestedAction(
                            type="view_room", label=f"Xem {label}", url="/dashboard", room_id=room["room_id"])
                    if room["room_type"] == "topic_room":
                        actions[("view_availability", room["room_id"], None)] = SuggestedAction(
                            type="view_availability", label=f"Đặt phòng: {label}",
                            url=f'/booking?roomId={room["room_id"]}', room_id=room["room_id"],
                        )
                if result["truncated"]:
                    lines.append(f'Đang hiển thị {MAX_ITEMS}/{result["total"]} phòng; hãy lọc theo cơ sở/loại phòng.')
            elif name == "get_room_availability":
                room_id, day = result["room_id"], result["date"]
                lines.append(
                    f"Phòng #{room_id}, phạm vi truy vấn ngày {day} (UTC). "
                    "Các khoảng BẬN đã gồm thời gian đệm, hiển thị theo giờ Việt Nam (GMT+7):"
                )
                for slot in result["busy_slots"]:
                    lines.append(f'{_vietnam_time(slot["starts_at"])} → {_vietnam_time(slot["ends_at"])}.')
                if not result["busy_slots"]:
                    lines.append("Chưa có lượt đặt chặn lịch trong phạm vi vừa tra.")
                lines.append("Ngoài khoảng bận không đồng nghĩa được đặt: cần kiểm tra giờ mở cửa và quy tắc đặt phòng.")
                links.setdefault(room_id, ChatRoomLink(
                    room_id=room_id, label=f"Phòng #{room_id}", url=f"/rooms/{room_id}",
                ))
                actions[("view_availability", room_id, day)] = SuggestedAction(
                    type="view_availability", label="Xem lịch phòng", url=f"/rooms/{room_id}",
                    room_id=room_id, date=day,
                )
            elif name == "get_my_bookings":
                lines.append(f'Lịch đặt của bạn: tổng {result["total"]} lượt (giờ Việt Nam, GMT+7).')
                for booking in result["bookings"]:
                    lines.append(
                        f'#{booking["booking_id"]}, phòng #{booking["room_id"]}: '
                        f'{_vietnam_time(booking["starts_at"])} → {_vietnam_time(booking["ends_at"])}, '
                        f'trạng thái {booking["status"]}.'
                    )
                if result["truncated"]:
                    lines.append(f"Chỉ hiển thị {MAX_ITEMS} lượt mới nhất; xem đầy đủ tại Lịch đặt của tôi.")
                actions[("view_my_bookings", None, None)] = SuggestedAction(
                    type="view_my_bookings", label="Lịch đặt của tôi", url="/my-bookings",
                )
            elif name == "get_librarian_summary":
                counts = result["rooms_by_data_status"]
                lines.append(
                    f'Tổng hợp {result["total_rooms"]} phòng: '
                    f'{counts["fresh"]} fresh, {counts["stale"]} stale, '
                    f'{counts["offline"]} offline, {counts["insufficient"]} insufficient.'
                )
                if result["available_seats"] is None:
                    lines.append(f"Tổng chỗ trống ở khu tự học: {UNAVAILABLE}.")
                    warnings.append(UNAVAILABLE)
                    needs_librarian = True
                else:
                    lines.append(f'Tổng chỗ trống ước tính ở khu tự học: {result["available_seats"]}.')
                actions[("view_librarian_bookings", None, None)] = SuggestedAction(
                    type="view_librarian_bookings", label="Quản lý lượt đặt",
                    url="/librarian/bookings",
                )
        answer_text = grounded_text(plan, sources or {}, has_live_data=bool(lines))
        if answer_text:
            lines.append(answer_text)
        if needs_librarian and not answer_text.endswith(ASK_LIBRARIAN):
            lines.append(ASK_LIBRARIAN)
        return ChatResponse(
            answer="\n".join(lines), suggested_actions=list(actions.values()),
            citations=[s.title for s in (sources or {}).values() if s.text and s.text in answer_text],
            room_links=list(links.values()), warnings=list(dict.fromkeys(warnings)),
            tools_used=names,
        )
