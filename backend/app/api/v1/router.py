from fastapi import APIRouter

from app.api import auth
from app.api.v1.endpoints import (
    audit,
    admin_bookings,
    bookings,
    chat,
    checkin,
    cv,
    dashboard,
    occupancy,
    notifications,
    rooms,
    webcam,
)

api_router = APIRouter()
api_router.include_router(audit.router, prefix="/admin", tags=["admin"])
api_router.include_router(auth.router, prefix="/auth", tags=["auth"])
api_router.include_router(cv.router, prefix="/cv", tags=["cv"])
api_router.include_router(webcam.router, prefix="/webcam", tags=["webcam"])
api_router.include_router(occupancy.router, prefix="/occupancy", tags=["occupancy"])
api_router.include_router(rooms.router, prefix="/rooms", tags=["rooms"])
api_router.include_router(bookings.router, prefix="/bookings", tags=["bookings"])
api_router.include_router(notifications.router, prefix="/notifications", tags=["notifications"])
api_router.include_router(chat.router, prefix="/chat", tags=["chat"])
api_router.include_router(
    admin_bookings.router, prefix="/admin/bookings", tags=["admin-bookings"]
)
api_router.include_router(checkin.router, prefix="/check-in", tags=["check-in"])
api_router.include_router(dashboard.router, prefix="/dashboard", tags=["dashboard"])


@api_router.get("/health", tags=["health"])
def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "backend"}

from app.api.v1.endpoints import kaggle_cv
api_router.include_router(kaggle_cv.router, prefix="/cv-batch", tags=["cv-batch"])
