from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import os
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.v1.router import api_router
from app.db.base import Base
from app.db.session import get_db
from app.models.audit_log import AuditLog
from app.models.auth_session import AuthSession
from app.models.booking import Booking
from app.models.campus import Campus
from app.models.counting_session import CountingSession
from app.models.occupancy_record import OccupancyRecord
from app.models.room import Room
from app.models.user import User
from main import app


ROOMS = "/api/v1/rooms"
AUDIT = "/api/v1/admin/audit-logs"
PAYLOAD = {
    "code": "NEW-90", "name": "New room", "room_type": "topic_room",
    "capacity": 12, "campus_code": "CS1",
}
PROTECTED = [
    ("POST", ROOMS, PAYLOAD),
    ("PATCH", f"{ROOMS}/1", {"capacity": 15}),
    ("GET", AUDIT, None),
]


def headers(token="librarian1"):
    return {"Authorization": f"Bearer {token}"}


BACKENDS = ["sqlite"] + (["postgresql"] if os.getenv("SEAT90_TEST_DATABASE_URL") else [])


@pytest.fixture(params=BACKENDS)
def api(request):
    schema = None
    if request.param == "postgresql":
        schema = f"seat90_{uuid4().hex}"
        engine = create_engine(
            os.environ["SEAT90_TEST_DATABASE_URL"],
            connect_args={"options": f"-csearch_path={schema}"},
        )
        if engine.url.database != "seat90_verify":
            engine.dispose()
            pytest.fail("SEAT90_TEST_DATABASE_URL must target disposable seat90_verify")
        with engine.begin() as connection:
            connection.exec_driver_sql(f'CREATE SCHEMA "{schema}"')
    else:
        engine = create_engine(
            "sqlite+pysqlite://", connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )

        @event.listens_for(engine, "connect")
        def foreign_keys(connection, _record):
            connection.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(engine)
    factory = sessionmaker(engine, expire_on_commit=False)
    now = datetime.now(timezone.utc)
    with factory.begin() as db:
        db.execute(text(
            "ALTER TABLE rooms ADD COLUMN capacity_confirmed BOOLEAN NOT NULL DEFAULT FALSE"
        ))
        db.add_all([
            Campus(campus_id=1, code="CS1", name="Campus 1"),
            Campus(campus_id=3, code="CS3", name="Campus 3"),
        ])
        db.flush()
        if schema is not None:
            db.execute(text(
                "SELECT setval(pg_get_serial_sequence('rooms', 'id'), 2, true)"
            ))
        users = [
            ("librarian1", "librarian", True),
            ("librarian2", "librarian", True),
            ("student", "student", True),
            ("unknown", "unknown", True),
            ("inactive", "librarian", False),
        ]
        for identity, (name, role, is_active) in enumerate(users, start=1):
            db.add(User(
                user_id=identity, display_name=name, email=f"{name}@example.test",
                role=role, is_active=is_active, created_at=now, updated_at=now,
            ))
        db.add_all([
            Room(id=1, code="TOPIC-90", name="Topic room", capacity=12,
                 room_type="topic_room", campus_id=1, status="active", is_active=True),
            Room(id=2, code="FREE-90", name="Free area", capacity=40,
                 room_type="free_area", campus_id=3, status="active", is_active=True),
        ])
        db.flush()
        for identity, (token, _, _) in enumerate(users, start=1):
            db.add(AuthSession(
                user_id=identity, token_hash=sha256(token.encode()).hexdigest(),
                created_at=now, expires_at=now + timedelta(hours=1),
            ))
        for token in ("expired", "revoked"):
            db.add(AuthSession(
                user_id=1, token_hash=sha256(token.encode()).hexdigest(),
                created_at=now - timedelta(hours=2),
                expires_at=now + timedelta(hours=-1 if token == "expired" else 1),
                revoked_at=now if token == "revoked" else None,
            ))
        db.execute(text("UPDATE rooms SET capacity_confirmed=TRUE WHERE id=2"))

    def override_db():
        with factory() as db:
            yield db

    # Isolate from legacy tests which mutate the shared app overrides at import time.
    test_app = FastAPI(exception_handlers=app.exception_handlers.copy())
    test_app.include_router(api_router, prefix="/api/v1")
    test_app.dependency_overrides[get_db] = override_db
    try:
        with TestClient(test_app) as client:
            yield client, factory
    finally:
        if schema is not None:
            Base.metadata.drop_all(engine)
            with engine.begin() as connection:
                connection.exec_driver_sql(f'DROP SCHEMA "{schema}"')
        engine.dispose()


def assert_no_changes(factory):
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Room)) == 2
        assert db.get(Room, 1).capacity == 12
        assert db.scalar(select(func.count()).select_from(AuditLog)) == 0


@pytest.mark.parametrize("method,path,body", PROTECTED)
@pytest.mark.parametrize("token", [None, "bad", "expired", "revoked"])
def test_invalid_auth(api, method, path, body, token):
    client, factory = api
    response = client.request(
        method, path, json=body, headers={} if token is None else headers(token)
    )
    assert response.status_code == 401, response.text
    assert_no_changes(factory)


@pytest.mark.parametrize("method,path,body", PROTECTED)
@pytest.mark.parametrize("token", ["student", "unknown", "inactive"])
def test_disallowed_roles(api, method, path, body, token):
    client, factory = api
    response = client.request(method, path, json=body, headers=headers(token))
    assert response.status_code == 403, response.text
    assert_no_changes(factory)


@pytest.mark.parametrize(
    "method,path,body,status",
    [
        ("POST", ROOMS, PAYLOAD, 201),
        ("PATCH", f"{ROOMS}/1", {"capacity": 15}, 200),
    ],
)
def test_librarian_accounts_can_manage_rooms(api, method, path, body, status):
    client, factory = api
    response = client.request(method, path, json=body, headers=headers())
    assert response.status_code == status, response.text
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(AuditLog)) == 1


@pytest.mark.parametrize("room_type", ["free_area", "topic_room"])
@pytest.mark.parametrize("campus_code", ["CS1", "CS3"])
def test_create_and_audit(api, room_type, campus_code):
    client, factory = api
    started = datetime.now(timezone.utc)
    response = client.post(
        ROOMS, json={
            **PAYLOAD, "capacity": 15,
            "room_type": room_type, "campus_code": campus_code,
        },
        headers=headers(),
    )
    assert response.status_code == 201, response.text
    room = response.json()
    assert room["room_type"] == room_type
    assert room["campus_code"] == campus_code
    assert room["status"] == "active" and room["is_active"] is True
    assert client.get(f"{ROOMS}/{room['id']}").status_code == 200
    log = client.get(AUDIT, headers=headers()).json()["items"][0]
    assert log["actor_id"] == 1
    assert log["actor_name"] == "librarian1"
    assert log["entity_type"] == "room" and log["entity_id"] == room["id"]
    assert log["action"] == "create_room"
    assert log["changes"] == {"before": None, "after": room}
    created_at = datetime.fromisoformat(log["created_at"].replace("Z", "+00:00"))
    assert started <= created_at <= datetime.now(timezone.utc)
    with factory() as db:
        assert db.get(Room, room["id"]).campus_id == (1 if campus_code == "CS1" else 3)


@pytest.mark.parametrize("field,value", [
    ("code", ""), ("code", "   "), ("code", "x" * 51),
    ("name", ""), ("name", "  "), ("name", "x" * 151),
    ("room_type", "reading_room"), ("room_type", "other"),
    ("campus_code", "CS2"), ("campus_code", None),
    ("capacity", 0), ("capacity", -1), ("capacity", True),
    ("capacity", 1.5), ("capacity", "12"), ("capacity", 16),
    ("capacity", 2_147_483_648),
    ("capacity", None), ("role", "librarian"), ("is_active", True),
])
def test_invalid_create(api, field, value):
    client, factory = api
    response = client.post(ROOMS, headers=headers(), json={**PAYLOAD, field: value})
    assert response.status_code == 422, response.text
    assert_no_changes(factory)


@pytest.mark.parametrize("field", list(PAYLOAD))
def test_missing_create_fields(api, field):
    client, factory = api
    payload = {key: value for key, value in PAYLOAD.items() if key != field}
    assert client.post(ROOMS, headers=headers(), json=payload).status_code == 422
    assert_no_changes(factory)


def test_trim_room_code_and_name(api):
    client, _ = api
    response = client.post(
        ROOMS, headers=headers(), json={**PAYLOAD, "code": "  NEW-90  ", "name": " New room "}
    )
    assert response.status_code == 201, response.text
    assert response.json()["code"] == "NEW-90"
    assert response.json()["name"] == "New room"


@pytest.mark.parametrize("room_type,expected", [("free_area", 422), ("topic_room", 201)])
def test_created_room_obeys_booking_type_rule(api, room_type, expected):
    client, _ = api
    room = client.post(
        ROOMS, headers=headers(), json={**PAYLOAD, "room_type": room_type}
    ).json()
    start = datetime.now(timezone.utc) + timedelta(days=2)
    response = client.post(
        "/api/v1/bookings", headers=headers("student"),
        json={
            "room_id": room["id"], "participant_count": 7,
            "starts_at": start.isoformat(),
            "ends_at": (start + timedelta(hours=1)).isoformat(),
        },
    )
    assert response.status_code == expected, response.text
    if expected == 422:
        assert response.json()["error"]["code"] == "room_not_bookable"


@pytest.mark.parametrize("closed", [False, True])
def test_duplicate_code_including_closed_room(api, closed):
    client, factory = api
    if closed:
        with factory.begin() as db:
            room = db.get(Room, 1)
            room.status = "closed"
            room.is_active = False
    response = client.post(
        ROOMS, headers=headers(), json={**PAYLOAD, "code": " TOPIC-90 "}
    )
    assert response.status_code == 409, response.text
    assert response.json()["error"]["code"] == "room_code_conflict"
    assert_no_changes(factory)


@pytest.mark.parametrize("missing", [False, True])
def test_unavailable_campus(api, missing):
    client, factory = api
    with factory.begin() as db:
        campus = db.get(Campus, 3)
        if missing:
            # Remove the room first to keep the campus FK valid.
            db.delete(db.get(Room, 2))
            db.flush()
            db.delete(campus)
        else:
            campus.is_active = False
    response = client.post(ROOMS, headers=headers(), json={**PAYLOAD, "campus_code": "CS3"})
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "campus_unavailable"
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(AuditLog)) == 0
        assert db.scalar(select(Room).where(Room.code == PAYLOAD["code"])) is None


def test_update_is_partial_and_audited(api):
    client, factory = api
    response = client.patch(
        f"{ROOMS}/1", headers=headers(), json={"name": " Renamed ", "capacity": 15}
    )
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["name"] == "Renamed" and result["capacity"] == 15
    assert result["code"] == "TOPIC-90"
    assert result["campus_code"] == "CS1" and result["room_type"] == "topic_room"
    with factory() as db:
        log = db.scalar(select(AuditLog))
        assert log.actor_id == 1 and log.action == "update_room"
        assert log.changes["before"]["capacity"] == 12
        assert log.changes["before"]["name"] == "Topic room"
        assert log.changes["after"] == result


@pytest.mark.parametrize("payload", [
    {}, {"name": None}, {"capacity": None}, {"status": None}, {"name": " "},
    {"capacity": 0}, {"capacity": True}, {"capacity": 16},
    {"capacity": 2_147_483_648},
    {"status": "inactive"}, {"code": "OTHER"}, {"room_type": "free_area"},
    {"campus_code": "CS3"}, {"is_active": False}, {"actor_id": 3},
])
def test_invalid_patch(api, payload):
    client, factory = api
    assert client.patch(f"{ROOMS}/1", headers=headers(), json=payload).status_code == 422
    assert_no_changes(factory)


def test_patch_missing_room_and_invalid_id(api):
    client, factory = api
    assert client.patch(f"{ROOMS}/999", headers=headers(), json={"capacity": 10}).status_code == 404
    assert client.patch(f"{ROOMS}/0", headers=headers(), json={"capacity": 10}).status_code == 422
    assert_no_changes(factory)


def test_noop_does_not_create_a_change_log(api):
    client, factory = api
    response = client.patch(f"{ROOMS}/1", headers=headers(), json={"capacity": 12})
    assert response.status_code == 200, response.text
    assert_no_changes(factory)


def test_legacy_inconsistent_active_flag_is_audited(api):
    client, factory = api
    with factory.begin() as db:
        db.get(Room, 1).status = "maintenance"
    response = client.patch(f"{ROOMS}/1", headers=headers(), json={"status": "maintenance"})
    assert response.status_code == 200, response.text
    with factory() as db:
        log = db.scalar(select(AuditLog))
        assert log.changes["before"]["is_active"] is True
        assert log.changes["after"]["is_active"] is False


@pytest.mark.parametrize("status", ["maintenance", "closed"])
@pytest.mark.parametrize("booking_status", ["completed", "booked"])
def test_disable_preserves_booking_history_and_can_reactivate(api, status, booking_status):
    client, factory = api
    now = datetime.now(timezone.utc)
    with factory.begin() as db:
        db.add(Booking(
            booking_id=1, room_id=1, user_id=3, status=booking_status, participant_count=2,
            start_time=now + timedelta(hours=2), end_time=now + timedelta(hours=3),
            created_at=now, updated_at=now,
        ))
    response = client.patch(f"{ROOMS}/1", headers=headers(), json={"status": status})
    assert response.status_code == 200, response.text
    assert response.json()["is_active"] is False
    listing = client.get(ROOMS).json()
    assert listing["total"] == 1 and listing["items"][0]["id"] == 2
    assert client.get(f"{ROOMS}/1").status_code == 404
    history = client.get("/api/v1/bookings/1", headers=headers("student"))
    assert history.status_code == 200, history.text
    assert history.json()["room"]["is_active"] is False
    assert history.json()["status"] == booking_status
    assert client.get("/api/v1/bookings", headers=headers("student")).json()["total"] == 1
    assert client.delete(f"{ROOMS}/1", headers=headers()).status_code == 405
    with factory() as db:
        assert db.get(Room, 1) is not None and db.get(Booking, 1) is not None
        assert db.get(Booking, 1).status == booking_status
        assert db.get(Room, 1).status == status
        logs = list(db.scalars(select(AuditLog)))
        assert len(logs) == 1
        assert logs[0].changes["before"]["status"] == "active"
        assert logs[0].changes["after"]["status"] == status
    restored = client.patch(f"{ROOMS}/1", headers=headers(), json={"status": "active"})
    assert restored.status_code == 200 and restored.json()["is_active"] is True
    assert client.get(ROOMS).json()["total"] == 2


def test_capacity_changes_only_future_calculations_not_saved_snapshots(api):
    client, factory = api
    now = datetime.now(timezone.utc)
    observation = uuid4()
    with factory.begin() as db:
        db.add(OccupancyRecord(
            id=1, observation_id=observation, room_id=2, current_count=30,
            available_seats=10, over_capacity=False, occupancy_level="dong",
            recorded_at=now, source="cv",
        ))
        db.add(CountingSession(
            room_id=2, initial_count=30, started_by=1, started_at=now
        ))
    before = client.get("/api/v1/occupancy/rooms/2/latest")
    assert before.status_code == 200, before.text
    assert before.json()["available_seats"] == 10
    response = client.patch(f"{ROOMS}/2", headers=headers(), json={"capacity": 15})
    assert response.status_code == 200, response.text
    after = client.get("/api/v1/occupancy/rooms/2/latest")
    assert after.status_code == 200, after.text
    assert after.json()["available_seats"] == 0 and after.json()["over_capacity"] is True
    assert after.json()["estimated_occupancy"] == before.json()["estimated_occupancy"] == 30
    with factory() as db:
        record = db.get(OccupancyRecord, 1)
        assert record.observation_id == observation and record.current_count == 30
        assert record.available_seats == 10 and record.over_capacity is False
        assert record.occupancy_level == "dong"
        assert db.scalar(select(func.count()).select_from(OccupancyRecord)) == 1


def test_audit_pagination_filter_and_stable_order(api):
    client, factory = api
    now = datetime.now(timezone.utc)
    with factory.begin() as db:
        db.add(Booking(
            booking_id=1, room_id=1, user_id=3, status="cancelled",
            participant_count=7, start_time=now,
            end_time=now + timedelta(hours=1), created_at=now, updated_at=now,
        ))
        db.add(Booking(
            booking_id=2, room_id=2, user_id=3, status="cancelled",
            participant_count=7, start_time=now,
            end_time=now + timedelta(hours=1), created_at=now, updated_at=now,
        ))
        for entity_type, entity_id in [("room", 1), ("room", 2), ("booking", 1), ("room", 1), ("booking", 2)]:
            db.add(AuditLog(
                actor_id=1, entity_type=entity_type, entity_id=entity_id,
                action="update_room" if entity_type == "room" else "create_booking",
                changes={"before": None, "after": {}}, created_at=now,
            ))
    result = client.get(AUDIT, headers=headers(), params={"limit": 2, "offset": 1})
    assert result.status_code == 200, result.text
    assert result.json()["total"] == 5
    assert [log["log_id"] for log in result.json()["items"]] == [3, 4]
    filtered = client.get(
        AUDIT, headers=headers(), params={"room_id": 1, "limit": 1, "offset": 0}
    ).json()
    assert filtered["total"] == 3 and filtered["items"][0]["log_id"] == 3
    assert filtered["items"][0]["entity_type"] == "booking"
    assert filtered["limit"] == 1 and filtered["offset"] == 0
    by_booking = client.get(
        AUDIT, headers=headers(), params={"booking_id": 1}
    ).json()
    assert by_booking["total"] == 1 and by_booking["items"][0]["log_id"] == 3
    by_entity = client.get(
        AUDIT, headers=headers(), params={"entity_type": "booking"}
    ).json()
    assert by_entity["total"] == 2
    by_campus = client.get(
        AUDIT, headers=headers(), params={"campus_code": "CS1"}
    ).json()
    assert by_campus["total"] == 3
    asc = client.get(AUDIT, headers=headers(), params={"booking_order": "asc"}).json()
    assert [log["log_id"] for log in asc["items"][:2]] == [3, 5]
    assert client.get(AUDIT, headers=headers(), params={"room_id": 999}).json()["total"] == 0
    assert client.get(AUDIT, headers=headers(), params={"offset": 100}).json()["items"] == []


@pytest.mark.parametrize("params", [
    {"limit": 0}, {"limit": 101}, {"offset": -1}, {"room_id": 0}, {"room_id": "bad"},
    {"campus_code": "CS2"}, {"entity_type": "session"}, {"booking_id": 0},
    {"booking_order": "sideways"},
])
def test_invalid_audit_query(api, params):
    response = api[0].get(AUDIT, headers=headers(), params=params)
    assert response.status_code == 422, response.text


@pytest.mark.parametrize("method,path,payload", PROTECTED[:2])
def test_failed_audit_insert_rolls_back_room_change(api, method, path, payload):
    client, factory = api

    def fail_insert(_mapper, _connection, _target):
        raise SQLAlchemyError("Simulated audit storage failure")

    event.listen(AuditLog, "before_insert", fail_insert)
    try:
        response = client.request(method, path, headers=headers(), json=payload)
    finally:
        event.remove(AuditLog, "before_insert", fail_insert)
    assert response.status_code == 503, response.text
    assert_no_changes(factory)


def test_openapi_exposes_admin_operations_and_security(api):
    schema = api[0].get("/openapi.json").json()
    for method, path, _ in PROTECTED:
        operation = schema["paths"][path.replace("/1", "/{room_id}")][method.lower()]
        assert operation["security"] == [{"HTTPBearer": []}]
        assert {"401", "403", "422", "503"} <= operation["responses"].keys()
    assert "201" in schema["paths"][ROOMS]["post"]["responses"]


def test_concurrent_duplicate_create_returns_conflict_without_orphan_audit(api):
    client, factory = api
    engine = factory.kw["bind"]
    if engine.dialect.name != "postgresql":
        pytest.skip("Requires independent PostgreSQL transactions")
    barrier = Barrier(2, timeout=10)

    def synchronize_precheck(_connection, _cursor, statement, _params, _context, _many):
        if statement.startswith("SELECT rooms.id ") and "rooms.code" in statement:
            barrier.wait()

    def create():
        return client.post(ROOMS, json=PAYLOAD, headers=headers())

    event.listen(engine, "after_cursor_execute", synchronize_precheck)
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: create(), range(2)))
    finally:
        event.remove(engine, "after_cursor_execute", synchronize_precheck)
    assert sorted(response.status_code for response in results) == [201, 409]
    conflict = next(response for response in results if response.status_code == 409)
    assert conflict.json()["error"]["code"] == "room_code_conflict"
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Room)) == 3
        assert db.scalar(select(func.count()).select_from(AuditLog)) == 1


def test_concurrent_updates_preserve_audit_chain(api):
    client, factory = api
    if factory.kw["bind"].dialect.name != "postgresql":
        pytest.skip("Requires PostgreSQL row locks")
    barrier = Barrier(2, timeout=10)

    def update(capacity):
        barrier.wait()
        return client.patch(f"{ROOMS}/1", json={"capacity": capacity}, headers=headers())

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(update, [20, 30]))
    assert all(response.status_code == 200 for response in responses)
    with factory() as db:
        logs = list(db.scalars(select(AuditLog).order_by(AuditLog.log_id)))
        assert len(logs) == 2
        assert logs[0].changes["before"]["capacity"] == 12
        assert logs[1].changes["before"] == logs[0].changes["after"]
        assert db.get(Room, 1).capacity == logs[1].changes["after"]["capacity"]
