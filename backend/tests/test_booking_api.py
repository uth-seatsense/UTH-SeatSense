from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.deps import get_current_user, get_db
from app.db.base import Base
from app.models.booking import Booking
from app.models.campus import Campus
from app.models.room import Room
from app.models.user import User
from main import app


def test_booking_rules_availability_and_campus_separation():
    engine = create_engine(
        "sqlite+pysqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)

    def db_override():
        with factory() as db:
            yield db

    app.dependency_overrides[get_db] = db_override
    app.dependency_overrides[get_current_user] = lambda: User(
        user_id=1, email="seat58@example.edu", display_name="Student", role="student", is_active=True
    )
    with factory() as db:
        cs1, cs3 = Campus(code="CS1", name="Campus 1"), Campus(code="CS3", name="Campus 3")
        user = User(email="seat58@example.edu", display_name="Student", password_hash="x", role="student", is_active=True)
        db.add_all([cs1, cs3, user])
        db.flush()
        db.add_all([
            Room(id=1, code="T1", name="Topic 1", room_type="topic_room", capacity=12, campus_id=cs1.campus_id),
            Room(id=2, code="T3", name="Topic 3", room_type="topic_room", capacity=12, campus_id=cs3.campus_id),
            Room(id=3, code="F1", name="Free area", room_type="free_area", capacity=30, campus_id=cs1.campus_id),
        ])
        db.commit()
        student_id = user.user_id
    app.dependency_overrides[get_current_user] = lambda: User(
        user_id=student_id, email="seat58@example.edu", display_name="Student", role="student", is_active=True
    )
    client = TestClient(app)
    headers = {"Authorization": "Bearer test"}
    try:
        rooms_cs1 = client.get("/api/v1/rooms?campus_code=CS1&room_type=topic_room", headers=headers)
        rooms_cs3 = client.get("/api/v1/rooms?campus_code=CS3&room_type=topic_room", headers=headers)
        assert rooms_cs1.status_code == rooms_cs3.status_code == 200
        assert [r["id"] for r in rooms_cs1.json()["items"]] == [1]
        assert [r["campus_code"] for r in rooms_cs1.json()["items"]] == ["CS1"]
        assert [r["id"] for r in rooms_cs3.json()["items"]] == [2]
        assert [r["campus_code"] for r in rooms_cs3.json()["items"]] == ["CS3"]
        day = (datetime.now(timezone.utc) + timedelta(days=2)).date()
        start = datetime.combine(day, datetime.min.time(), tzinfo=timezone.utc) + timedelta(hours=8)
        payload = {"room_id": 1, "starts_at": start.isoformat(), "ends_at": (start + timedelta(minutes=60)).isoformat(), "participant_count": 7}
        created = client.post("/api/v1/bookings", json=payload, headers=headers)
        assert created.status_code == 201
        assert created.json()["checkin_open_at"] == start.isoformat().replace("+00:00", "Z")
        assert created.json()["checkin_deadline"] == (start + timedelta(minutes=15)).isoformat().replace("+00:00", "Z")
        assert client.get(f"/api/v1/bookings/availability?room_id=1&date={day}", headers=headers).status_code == 200
        invalid_requests = (
            ({**payload, "room_id": 3}, "room_not_bookable", "free study areas"),
            ({**payload, "participant_count": 5}, None, "greater than or equal to 6"),
            ({**payload, "participant_count": 13}, "participant_limit_exceeded", "room capacity"),
            (
                {**payload, "starts_at": (start + timedelta(days=8)).isoformat(), "ends_at": (start + timedelta(days=8, minutes=60)).isoformat()},
                "booking_advance_limit",
                "within 7 days",
            ),
            (
                {**payload, "starts_at": start.isoformat(), "ends_at": (start + timedelta(minutes=20)).isoformat()},
                "invalid_booking_duration",
                "between 30 and 120 minutes",
            ),
            (
                {**payload, "starts_at": start.isoformat(), "ends_at": (start + timedelta(minutes=130)).isoformat()},
                "invalid_booking_duration",
                "between 30 and 120 minutes",
            ),
            (
                {
                    **payload,
                    "starts_at": (datetime.now(timezone.utc) - timedelta(minutes=60)).isoformat(),
                    "ends_at": datetime.now(timezone.utc).isoformat(),
                },
                "invalid_booking_time",
                "future",
            ),
        )
        for invalid, error_code, message_fragment in invalid_requests:
            response = client.post("/api/v1/bookings", json=invalid, headers=headers)
            assert response.status_code == 422, f"request={invalid}; response={response.text}"
            response_text = response.text
            if error_code:
                assert response.json()["error"]["code"] == error_code
            assert message_fragment.lower() in response_text.lower()
        # A cancelled booking no longer blocks the same interval.
        assert client.delete(f"/api/v1/bookings/{created.json()['id']}", headers=headers).status_code == 204
        rebooked_payload = {**payload, "room_id": 2}
        rebooked = client.post("/api/v1/bookings", json=rebooked_payload, headers=headers)
        assert rebooked.status_code == 201
        assert rebooked.json()["room"]["campus_code"] == "CS3"
        daily_limit_payload = {
            **payload,
            "starts_at": (start + timedelta(hours=3)).isoformat(),
            "ends_at": (start + timedelta(hours=4)).isoformat(),
        }
        daily_limit = client.post("/api/v1/bookings", json=daily_limit_payload, headers=headers)
        assert daily_limit.status_code == 422
        assert daily_limit.json()["error"]["code"] == "daily_limit_exceeded"
        assert "one booking per person per day" in daily_limit.json()["error"]["message"]
        listed = client.get("/api/v1/bookings?limit=20", headers=headers).json()
        assert listed["total"] == 2
        assert {item["status"] for item in listed["items"]} == {"cancelled", "booked"}
        campuses = {item["room"]["campus_code"] for item in listed["items"]}
        assert campuses == {"CS1", "CS3"}
    finally:
        app.dependency_overrides.clear()
        client.close()
        Base.metadata.drop_all(engine)
        engine.dispose()
