from datetime import datetime, timezone
from uuid import uuid4

import pytest


def event(room_id, session_id=None, **changes):
    body = {"event_id": str(uuid4()), "session_id": str(session_id or uuid4()), "room_id": room_id,
            "device_id": "seat93-cam", "direction": "in",
            "event_time": datetime.now(timezone.utc).isoformat(), "device_status": "online"}
    body.update(changes)
    return body


def test_cv_event_idempotency_and_api_key(client, live_room, cv_key):
    body = event(live_room["id"])
    headers = {"X-API-Key": cv_key}
    first = client.post("/cv/events", json=body, headers=headers)
    again = client.post("/cv/events", json=body, headers=headers)
    assert first.status_code == again.status_code == 201
    assert first.json()["duplicate"] is False
    assert again.json()["duplicate"] is True
    assert client.post("/cv/events", json=event(live_room["id"])).status_code == 401
    assert client.post("/cv/events", json=event(live_room["id"]), headers={"X-API-Key": "wrong"}).status_code == 401


def test_live_event_is_fresh_and_over_capacity(client, live_room, cv_key):
    headers = {"X-API-Key": cv_key}
    session_id = uuid4()
    for _ in range(13):
        body = event(live_room["id"], session_id)
        response = client.post("/cv/events", json=body, headers=headers)
        assert response.status_code == 201
        assert response.json()["duplicate"] is False

    def check_latest():
        response = client.get(f"/occupancy/rooms/{live_room['id']}/latest")
        assert response.status_code == 200
        data = response.json()
        assert data["data_status"] == "fresh"
        assert data["estimated_occupancy"] == 13
        assert data["available_seats"] == 0
        assert data["over_capacity"] is True

    check_latest()
    retry = client.post("/cv/events", json=body, headers=headers)
    assert retry.status_code == 201
    assert retry.json()["duplicate"] is True
    check_latest()


@pytest.mark.parametrize("live_room", ["topic_room"], indirect=True)
def test_topic_room_without_booking_ignores_cv_count(client, live_room, cv_key):
    response = client.post("/cv/events", json=event(live_room["id"]),
                           headers={"X-API-Key": cv_key})
    assert response.status_code == 201
    assert response.json()["duplicate"] is False
    latest = client.get(f"/occupancy/rooms/{live_room['id']}/latest")
    assert latest.status_code == 200
    assert latest.json()["estimated_occupancy"] == 0
