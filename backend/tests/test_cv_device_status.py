from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.models.device_status import DeviceStatus
from app.models.count_event import CountEvent
from app.services import occupancy_service
from test_counting_session import api as counting_api, start_session, CV


@pytest.fixture
def api(counting_api):
    client, factory = counting_api
    DeviceStatus.__table__.create(factory.kw["bind"], checkfirst=True)
    return client, factory


def heartbeat(client, status="online", headers=CV, **overrides):
    return client.put("/api/v1/cv/devices/cam-01/status", headers=headers, json={
        "room_id": 14, "device_status": status,
        "reported_at": datetime.now(timezone.utc).isoformat(), **overrides,
    })


@pytest.mark.parametrize("headers", [{}, {"X-API-Key": "wrong"}])
@pytest.mark.parametrize("path,method", [
    ("/devices/cam-01/status", "put"), ("/events", "post"), ("/count-records", "post"),
])
def test_all_cv_routes_require_key(api, headers, path, method):
    client, _ = api
    assert getattr(client, method)("/api/v1/cv" + path, headers=headers, json={}).status_code == 401


def test_latest_heartbeat_and_camera_loss(api):
    client, factory = api
    assert heartbeat(client).status_code == 200
    first = heartbeat(client, "camera_lost")
    assert first.status_code == 200
    assert first.json()["received_at"] >= first.json()["reported_at"]
    with factory() as db:
        rows = db.scalars(select(DeviceStatus)).all()
        assert len(rows) == 1
        assert rows[0].device_status == "camera_lost"
        assert rows[0].received_at is not None
        assert db.scalars(select(CountEvent)).all() == []


def test_receipt_clock_does_not_trust_camera(api):
    client, _ = api
    response = heartbeat(client, reported_at="2099-01-01T00:00:00Z")
    assert response.status_code == 200
    assert datetime.fromisoformat(response.json()["received_at"]).year < 2099


@pytest.mark.parametrize("device_id", ["bad id", "x" * 101])
def test_invalid_device_id(api, device_id):
    client, _ = api
    assert client.put(f"/api/v1/cv/devices/{device_id}/status", headers=CV,
                      json={"room_id":14,"device_status":"online",
                            "reported_at":datetime.now(timezone.utc).isoformat()}).status_code == 422


@pytest.mark.parametrize("payload,expected", [
    ({"device_status": "invalid"}, 422), ({"reported_at": "2026-11-30T00:00:00"}, 422),
    ({"room_id": 999}, 404), ({"room_id": 0}, 422),
])
def test_invalid_heartbeat(api, payload, expected):
    client, _ = api
    assert heartbeat(client, **payload).status_code == expected


def test_stop_restart_and_camera_lost_occupancy(api, monkeypatch):
    client, _ = api
    start_session(client, 10)
    result = heartbeat(client)
    assert result.status_code == 200
    received = datetime.fromisoformat(result.json()["received_at"])

    class Clock(datetime):
        value = received

        @classmethod
        def now(cls, tz=None):
            return cls.value

    monkeypatch.setattr(occupancy_service, "datetime", Clock)
    for seconds, expected in [(0, "fresh"), (30, "stale"), (90, "offline")]:
        Clock.value = received + timedelta(seconds=seconds)
        for path in ("/rooms/14/latest", "/rooms/status"):
            data = client.get("/api/v1/occupancy" + path).json()
            if "rooms" in data:
                data = data["rooms"][0]
            assert data["data_status"] == expected
    Clock.value = received
    assert heartbeat(client, "camera_lost").status_code == 200
    assert client.get("/api/v1/occupancy/rooms/14/latest").json()["data_status"] == "offline"
    assert heartbeat(client).status_code == 200
    assert client.get("/api/v1/occupancy/rooms/14/latest").json()["data_status"] == "fresh"


def test_degraded_and_insufficient(api):
    client, _ = api
    assert heartbeat(client).status_code == 200
    assert client.get("/api/v1/occupancy/rooms/14/latest").json()["data_status"] == "insufficient"
    start_session(client, 10)
    assert heartbeat(client, "degraded").status_code == 200
    assert client.get("/api/v1/occupancy/rooms/14/latest").json()["data_status"] == "stale"
