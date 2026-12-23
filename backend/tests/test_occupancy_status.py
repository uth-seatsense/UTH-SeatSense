from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

from app.core.config import Settings, settings
from app.models.cv_count_record import CVCountRecord
from app.services import occupancy_service
from app.services.occupancy_service import OccupancyService
from test_counting_session import api, start_session, crossing, send_event


NOW = datetime(2026, 11, 30, 10, tzinfo=timezone.utc)


@pytest.mark.parametrize(
    "age,device,expected",
    [(0, "online", "fresh"), (29, "online", "fresh"),
     (30, "online", "stale"), (89, "online", "stale"),
     (90, "online", "offline"), (0, "offline", "offline"),
     (0, "error", "offline")],
)
def test_status_clock(monkeypatch, age, device, expected):
    monkeypatch.setattr(settings, "occupancy_stale_seconds", 30)
    monkeypatch.setattr(settings, "device_offline_seconds", 90)
    status = OccupancyService.room_status(
        20, 40, NOW - timedelta(seconds=age), device_status=device, now=NOW,
    )
    assert status["data_status"] == expected


@pytest.mark.parametrize("count,level", [(0, "low"), (20, "low"), (21, "medium"),
                                          (31, "medium"), (32, "high"), (45, "high")])
def test_crowd_boundaries(monkeypatch, count, level):
    monkeypatch.setattr(settings, "occupancy_sparse_threshold", 0.5)
    monkeypatch.setattr(settings, "occupancy_crowded_threshold", 0.8)
    result = OccupancyService.room_status(count, 40, NOW, now=NOW)
    assert result["crowd_level"] == level
    assert result["available_seats"] == max(0, 40 - count)
    assert result["over_capacity"] is (count > 40)


@pytest.mark.parametrize("count,capacity", [(None, 40), (20, None), (20, 0)])
def test_insufficient(count, capacity):
    result = OccupancyService.room_status(count, capacity, NOW, now=NOW)
    assert result["data_status"] == "insufficient"
    assert result["available_seats"] is None
    assert result["crowd_level"] is None


def test_both_routes_and_legacy_fields(api):
    client, _ = api
    start_session(client, 45)
    detail = client.get("/api/v1/occupancy/rooms/14/latest").json()
    listing = client.get("/api/v1/occupancy/rooms/status").json()["rooms"][0]
    for key in ("data_status", "crowd_level", "available_seats", "over_capacity", "recorded_at"):
        assert detail[key] == listing[key]
    assert detail["available_seats"] == 0
    assert detail["estimated_occupancy"] == 45
    assert detail["is_stale"] is False
    assert detail["data_status"] == "fresh"


def test_missing_baseline_and_unconfirmed_capacity(api):
    client, _ = api
    for room_id in (14, 15):
        result = client.get(f"/api/v1/occupancy/rooms/{room_id}/latest").json()
        assert result["data_status"] == "insufficient"
        assert result["available_seats"] is None
        assert result["crowd_level"] is None
    start_session(client, 10, room_id=15)
    result = client.get("/api/v1/occupancy/rooms/15/latest").json()
    assert result["data_status"] == "insufficient"


def test_stop_and_restart_clock(api, monkeypatch):
    client, _ = api
    start_session(client, 20)
    original = client.get("/api/v1/occupancy/rooms/14/latest").json()
    recorded = datetime.fromisoformat(original["recorded_at"].replace("Z", "+00:00"))

    class Clock(datetime):
        value = recorded

        @classmethod
        def now(cls, tz=None):
            return cls.value

    monkeypatch.setattr(occupancy_service, "datetime", Clock)
    for age, expected in [(0, "fresh"), (occupancy_service.settings.occupancy_stale_seconds, "stale"), (occupancy_service.settings.device_offline_seconds, "offline")]:
        Clock.value = recorded + timedelta(seconds=age)
        result = client.get("/api/v1/occupancy/rooms/14/latest").json()
        assert result["data_status"] == expected
    send_event(client, crossing(event_time=Clock.value.isoformat()))
    assert client.get("/api/v1/occupancy/rooms/14/latest").json()["data_status"] == "fresh"


def test_latest_device_offline(api):
    client, _ = api
    start_session(client, 20)
    send_event(client, crossing(device_status="offline"))
    result = client.get("/api/v1/occupancy/rooms/14/latest").json()
    assert result["data_status"] == "offline"
    assert result["is_stale"] is True
    assert result["estimated_occupancy"] == 20


@pytest.mark.parametrize("delayed", [False, True])
def test_webcam_heartbeat_uses_observation_not_receipt(api, monkeypatch, delayed):
    client, factory = api
    start_session(client, 20)
    original = client.get("/api/v1/occupancy/rooms/14/latest").json()
    baseline = datetime.fromisoformat(original["recorded_at"].replace("Z", "+00:00"))
    fresh_at = baseline + timedelta(seconds=100)

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return fresh_at

    monkeypatch.setattr(occupancy_service, "datetime", Clock)
    with factory.begin() as db:
        db.add(CVCountRecord(
            schema_version="1.0", session_id=uuid4(), camera_id="cam-01",
            room_id=14, room_code="A101", source_type="webcam", frame_index=1,
            timestamp_ms=100000,
            recorded_at=baseline if delayed else fresh_at, received_at=fresh_at,
            people_count=20, tracked_count=20, line_enabled=True,
            in_count=0, out_count=0, initial_occupancy=20,
            estimated_occupancy=20, occupancy_underflow=False,
        ))
    result = client.get("/api/v1/occupancy/rooms/14/latest").json()
    assert result["data_status"] == ("offline" if delayed else "fresh")
    expected = baseline if delayed else fresh_at
    assert datetime.fromisoformat(result["recorded_at"].replace("Z", "+00:00")) == expected
    assert result["estimated_occupancy"] == 20


@pytest.mark.parametrize("overrides", [
    {"occupancy_sparse_threshold": 0.8, "occupancy_crowded_threshold": 0.8},
    {"occupancy_stale_seconds": 90, "device_offline_seconds": 30},
])
def test_invalid_threshold_order(overrides):
    with pytest.raises(ValueError):
        Settings(**overrides)


def test_legacy_fields_marked_deprecated_in_openapi():
    from app.api.v1.endpoints.occupancy import RoomOccupancyDetail, RoomOccupancyStatus

    detail = RoomOccupancyDetail.model_json_schema()["properties"]
    listing = RoomOccupancyStatus.model_json_schema()["properties"]
    assert detail["estimated_occupancy"]["deprecated"] is True
    assert detail["is_stale"]["deprecated"] is True
    assert listing["is_stale"]["deprecated"] is True
