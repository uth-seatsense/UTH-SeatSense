from datetime import datetime, timezone

from app.api.v1.endpoints import occupancy


class Database:
    def scalar(self, query):
        return 3


def room(count=12):
    observed_at = datetime(2026, 11, 4, 2, 0, tzinfo=timezone.utc)
    return {
        "room_id": 5, "room_code": "A101", "room_name": "Room A101",
        "campus_code": "CS1", "campus_name": "Campus 1", "capacity": 40,
        "capacity_confirmed": True, "current_count": count,
        "available_seats": 40 - count if count is not None else None,
        "over_capacity": False if count is not None else None,
        "updated_at": observed_at if count is not None else None,
        "recorded_at": observed_at if count is not None else None,
        "data_status": "offline" if count is not None else "insufficient",
        "crowd_level": "low" if count is not None else None,
    }


def mock_rooms(monkeypatch, rows):
    monkeypatch.setattr(
        occupancy.OccupancyService, "current_room_counts",
        lambda db, **filters: rows,
    )


def test_latest_occupancy_route_is_registered():
    assert any(
        route.path == "/rooms/{room_id}/latest" and "GET" in route.methods
        for route in occupancy.router.routes
    )


def test_current_occupancy_returns_latest_aggregated_count(monkeypatch):
    mock_rooms(monkeypatch, [room()])
    response = occupancy.get_current_occupancy(Database())
    assert response.current_count == 12
    assert response.updated_at == room()["updated_at"]
    assert response.web_logged_in_count == 3
    assert response.active_room_count == 1
    assert response.data_status == "disconnected"


def test_current_occupancy_without_records_returns_null_count(monkeypatch):
    mock_rooms(monkeypatch, [])
    response = occupancy.get_current_occupancy(Database())
    assert response.current_count is None
    assert response.updated_at is None
    assert response.data_status == "insufficient"


def test_room_status_route_returns_room_and_web_login_counts(monkeypatch):
    mock_rooms(monkeypatch, [room()])
    response = occupancy.get_room_occupancy_status(Database())
    assert response.total_rooms == 1
    assert response.total_people_in_rooms == 12
    assert response.web_logged_in_count == 3
    assert response.rooms[0].room_code == "A101"


def test_incomplete_room_counts_are_not_reported_as_a_complete_total(monkeypatch):
    missing = {**room(None), "room_id": 6, "room_code": "A102"}
    mock_rooms(monkeypatch, [room(), missing])
    response = occupancy.get_current_occupancy(Database())
    assert response.current_count is None
    assert response.active_room_count == 1
    assert response.data_status == "insufficient"
