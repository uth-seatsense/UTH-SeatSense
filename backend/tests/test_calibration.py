from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.models.calibration import Calibration
from app.models.count_event import CountEvent
from app.models.counting_session import CountingSession
from app.models.cv_count_record import CVCountRecord
from app.models.user import User
from test_counting_session import api as counting_api, start_session, send_event, crossing, latest, STAFF, STUDENT


@pytest.fixture
def api(counting_api):
    client, factory = counting_api
    Calibration.__table__.create(factory.kw["bind"], checkfirst=True)
    return client, factory


def calibrate(client, count=7, reason="Counted manually", headers=STAFF):
    return client.post("/api/v1/occupancy/rooms/14/calibrations",
                       json={"new_count": count, "reason": reason}, headers=headers)


def raw_rows(factory):
    with factory() as db:
        return [[{column.name: getattr(row, column.name) for column in model.__table__.columns}
                 for row in db.scalars(select(model)).all()]
                for model in (CountEvent, CVCountRecord)]


def test_calibration_preserves_raw_records_and_new_events(api):
    client, factory = api
    session = start_session(client, 10)
    send_event(client, crossing())
    with factory.begin() as db:
        db.add(CVCountRecord(
            schema_version="1.0", session_id=uuid4(), camera_id="cam-01",room_id=14,
            room_code="A101",source_type="webcam",frame_index=1,timestamp_ms=0,
            recorded_at=datetime.now(timezone.utc),people_count=11,tracked_count=11,
            line_enabled=True,in_count=1,out_count=0,initial_occupancy=10,
            estimated_occupancy=11,occupancy_underflow=False,
        ))
    before = raw_rows(factory)
    assert latest(client)["estimated_occupancy"] == 11
    response = calibrate(client)
    assert response.status_code == 201, response.text
    record = response.json()
    assert (record["previous_count"], record["new_count"], record["performed_by"], record["session_id"]) == (11, 7, 1, session["id"])
    assert record["reason"] == "Counted manually"
    assert record["created_at"]
    assert raw_rows(factory) == before
    assert latest(client)["estimated_occupancy"] == 7
    send_event(client, crossing())
    assert latest(client)["estimated_occupancy"] == 8
    second = calibrate(client, 3).json()
    assert second["previous_count"] == 8
    assert latest(client)["estimated_occupancy"] == 3
    # Late delivery from before the calibration does not change the baseline.
    send_event(client, crossing(event_time=session["started_at"]))
    assert latest(client)["estimated_occupancy"] == 3


@pytest.mark.parametrize("reason", ["", "  ", None, "x" * 501])
def test_reason_required(api, reason):
    client, _ = api
    start_session(client, 10)
    assert calibrate(client, reason=reason).status_code == 422


@pytest.mark.parametrize("count", [-1, True, 1.5, 2**31])
def test_count_validation(api, count):
    client, _ = api
    start_session(client, 10)
    assert calibrate(client, count=count).status_code == 422


def test_missing_reason(api):
    client, _ = api
    assert client.post("/api/v1/occupancy/rooms/14/calibrations",headers=STAFF,
                       json={"new_count": 2}).status_code == 422


def test_librarian_can_calibrate_and_end(api):
    client, factory = api
    session = start_session(client, 10)
    assert calibrate(client).status_code == 201
    result = client.post(f"/api/v1/occupancy/rooms/14/counting-sessions/{session['id']}/end",headers=STAFF)
    assert result.status_code == 200, result.text
    assert result.json()["status"] == "closed"
    assert result.json()["ended_at"] is not None


def test_permissions(api):
    client, _ = api
    session = start_session(client, 10)
    assert calibrate(client, headers=STUDENT).status_code == 403
    assert calibrate(client, headers={}).status_code == 401
    path = f"/api/v1/occupancy/rooms/14/counting-sessions/{session['id']}/end"
    assert client.post(path, headers=STUDENT).status_code == 403
    assert client.post(path).status_code == 401


def test_closed_session_rejects_late_events_and_restarts_at_zero(api):
    client, factory = api
    assert calibrate(client).status_code == 409
    session = start_session(client, 10)
    event = crossing()
    send_event(client, event)
    path = f"/api/v1/occupancy/rooms/14/counting-sessions/{session['id']}/end"
    assert client.post(path, headers=STAFF).status_code == 200
    before = raw_rows(factory)
    assert client.post(path, headers=STAFF).status_code == 409
    assert calibrate(client).status_code == 409
    stale_event = crossing(event_time=event["event_time"])
    assert client.post(
        "/api/v1/cv/events", json=stale_event, headers={"X-API-Key": "test-cv-key"}
    ).status_code == 409
    assert raw_rows(factory) == before
    assert latest(client)["data_status"] == "insufficient"
    assert latest(client)["estimated_occupancy"] is None

    restarted_event = crossing()
    send_event(client, restarted_event)
    assert latest(client)["estimated_occupancy"] == 1
    with factory() as db:
        sessions = db.scalars(select(CountingSession).order_by(CountingSession.id)).all()
        assert len(sessions) == 2
        assert sessions[1].initial_count == 0
        assert sessions[1].started_by is None

    send_event(client, event)
    assert client.post("/api/v1/occupancy/rooms/14/counting-sessions",json={},headers=STAFF).status_code == 422
    start_session(client, 2)
    assert latest(client)["estimated_occupancy"] == 2


def test_room_session_mismatch_and_unknown_room(api):
    client, _ = api
    session = start_session(client, 10)
    assert client.post(f"/api/v1/occupancy/rooms/15/counting-sessions/{session['id']}/end",headers=STAFF).status_code == 409
    assert client.post("/api/v1/occupancy/rooms/999/calibrations",json={"new_count":0,"reason":"test"},headers=STAFF).status_code == 404
