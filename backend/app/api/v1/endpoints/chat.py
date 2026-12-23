from collections import deque
from collections.abc import Callable
import logging
from math import ceil
from threading import Lock
from time import monotonic

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.errors import api_error
from app.core.config import Settings, settings
from app.db.session import get_db
from app.models.user import User
from app.schemas.chat import ChatRequest, ChatResponse
from app.schemas.cv_count import ErrorEnvelope
from app.services.chat_service import ChatService
from app.services.scripted_chat_service import ScriptedChatService



router = APIRouter()
logger = logging.getLogger(__name__)


class ChatRateLimiter:
    """Sliding window per account, shared by threads in one backend process."""

    def __init__(
        self, clock: Callable[[], float] = monotonic, max_users: int = 10_000
    ):
        self.clock = clock
        self.max_users = max_users
        self._requests: dict[int, deque[float]] = {}
        self._lock = Lock()

    def check(self, user_id: int, limit: int) -> None:
        now = self.clock()
        with self._lock:
            for key in list(self._requests):
                times = self._requests[key]
                while times and times[0] <= now - 60:
                    times.popleft()
                if not times:
                    del self._requests[key]
            times = self._requests.get(user_id)
            retry = None
            if times is not None and len(times) >= limit:
                retry = max(1, ceil(times[0] + 60 - now))
            elif times is None and len(self._requests) >= self.max_users:
                # Fail closed rather than evict a live user's quota.
                retry = 60
            if retry is not None:
                raise HTTPException(
                    status_code=429,
                    detail={
                        "code": "chat_rate_limit_exceeded",
                        "message": "Too many chat requests; try again later",
                    },
                    headers={"Retry-After": str(retry)},
                )
            self._requests.setdefault(user_id, deque()).append(now)


rate_limiter = ChatRateLimiter()


def get_chat_settings() -> Settings:
    return settings


def get_chat_rate_limiter() -> ChatRateLimiter:
    return rate_limiter


def get_chat_service(config: Settings = Depends(get_chat_settings)) -> ChatService:
    return ScriptedChatService(config) if config.chat_mode == "scripted" else ChatService(config)


@router.post(
    "",
    response_model=ChatResponse,
    summary="Ask the UTH-SeatSense assistant (authenticated, read-only)",
    responses={
        400: {"model": ErrorEnvelope, "description": "Malformed JSON"},
        401: {"model": ErrorEnvelope, "description": "Missing, invalid or expired token"},
        403: {"model": ErrorEnvelope, "description": "Inactive account or forbidden tool"},
        422: {"model": ErrorEnvelope, "description": "Invalid message or history"},
        429: {"model": ErrorEnvelope, "description": "Account chat quota exceeded"},
        502: {"model": ErrorEnvelope, "description": "Invalid LLM response"},
        503: {"model": ErrorEnvelope, "description": "Chat disabled or service unavailable"},
        504: {"model": ErrorEnvelope, "description": "LLM time budget exceeded"},
    },
)
def chat(
    payload: ChatRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    config: Settings = Depends(get_chat_settings),
    limiter: ChatRateLimiter = Depends(get_chat_rate_limiter),
    service: ChatService = Depends(get_chat_service),
) -> ChatResponse:
    if not config.chat_enabled:
        logger.warning("Chat request unavailable: chat_disabled")
        raise api_error(503, "chat_disabled", "The chat assistant is disabled")
    if config.chat_mode == "llm" and (
        not config.llm_api_key or not config.llm_api_key.get_secret_value().strip()
    ):
        logger.warning("Chat request unavailable: chat_unavailable (missing provider key)")
        raise api_error(503, "chat_unavailable", "The chat assistant is not configured")
    limiter.check(user.user_id, config.chat_rate_limit_per_minute)
    return service.respond(db, user=user, request=payload)
