"""SEAT-74: live HTTP + migrated PostgreSQL + a disposable Mailpit SMTP sink.

Opt in with SEAT74_ALLOW_TEST_DATA=1, SEAT74_DATABASE_URL (database seat74),
SEAT74_BASE_URL and SEAT74_MAIL_URL. Run with PYTHONPATH=backend; no auth,
database, service or HTTP mocks. Never point these tests at production.
"""
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Barrier
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import create_engine, delete, func, select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session


def expect(response, status, code=None):
    assert response.status_code == status, (
        f"{response.request.method} {response.request.url.path}: "
        f"expected {status}, received {response.status_code}"
    )
    if code:
        assert response.json()["error"]["code"] == code
    return response.json() if response.content else None


class LiveAPI:
    def __init__(self, engine, base_url, mail_url):
        self.engine = engine
        self.base_url = base_url
        self.mail_url = mail_url
        self.tag = uuid4().hex[:12]
        self.rooms = {}

    def request(self, method, path, *, token=None, **kwargs):
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        with httpx.Client(base_url=self.base_url, timeout=20) as client:
            return client.request(method, f"/api/v1{path}", headers=headers, **kwargs)

    def email(self, name):
        return f"seat74-{self.tag}-{name}@ut.edu.vn"

    def otp(self, email):
        deadline = time.monotonic() + 10
        with httpx.Client(base_url=self.mail_url, timeout=10) as mail:
            while time.monotonic() < deadline:
                messages = mail.get("/api/v1/messages").json()["messages"]
                for message in messages:
                    if any(item["Address"] == email for item in message["To"]):
                        body = mail.get(f"/api/v1/message/{message['ID']}").json()
                        match = re.search(r"\b\d{6}\b", body["Text"])
                        assert match, "SMTP message has no six-digit OTP"
                        return match.group()
                time.sleep(0.1)
        pytest.fail("OTP was not delivered to the disposable SMTP sink")

    def login(self, name):
        email = self.email(name)
        expect(self.request("POST", "/auth/register", json={"email": email}), 202)
        otp = self.otp(email)
        login = expect(self.request(
            "POST", "/auth/login", json={"email": email, "otp": otp}
        ), 200)
        assert login["user"]["role"] == "student"
        token = login["access_token"]
        me = expect(self.request("GET", "/auth/me", token=token), 200)
        assert me["id"] == login["user"]["id"]
        return token, me["id"]

    def payload(self, *, room="CS1", start=None, minutes=60):
        start = start or datetime.now(timezone.utc) + timedelta(days=1)
        return {
            "room_id": self.rooms[room], "starts_at": start.isoformat(),
            "ends_at": (start + timedelta(minutes=minutes)).isoformat(),
            "participant_count": 7, "purpose": "group",
        }

    def book(self, token, **kwargs):
        return expect(self.request(
            "POST", "/bookings", token=token, json=self.payload(**kwargs)
        ), 201)


@pytest.fixture
def api():
    if os.getenv("SEAT74_ALLOW_TEST_DATA") != "1":
        pytest.skip("Opt in to the disposable SEAT-74 live environment")
    url = os.environ["SEAT74_DATABASE_URL"]
    if make_url(url).database != "seat74" or make_url(url).get_backend_name() != "postgresql":
        pytest.fail("Use only the disposable PostgreSQL database named seat74")
    from app.models.auth_session import AuthSession
    from app.models.booking import Booking
    from app.models.campus import Campus
    from app.models.check_in import CheckIn
    from app.models.checkin_token import CheckInToken
    from app.models.login_code import LoginCode
    from app.models.room import Room
    from app.models.user import User

    engine = create_engine(url, pool_size=4)
    live = LiveAPI(engine, os.environ["SEAT74_BASE_URL"], os.environ["SEAT74_MAIL_URL"])
    try:
        with Session(engine) as db, db.begin():
            for campus_code, room_type in (("CS1", "topic_room"), ("CS3", "topic_room"), ("free", "free_area")):
                campus = db.scalar(select(Campus).where(Campus.code == ("CS1" if campus_code == "free" else campus_code)))
                assert campus, "Run the repository's campus migrations first"
                room = Room(code=f"SEAT74-{live.tag}-{campus_code}", name=f"SEAT74 {campus_code}",
                            campus_id=campus.campus_id, room_type=room_type,
                            capacity=20, status="active", is_active=True)
                db.add(room)
                db.flush()
                live.rooms[campus_code] = room.id
        yield live
    finally:
        # Delete only this fixture's random namespace, never truncate shared tables.
        with Session(engine) as db, db.begin():
            users = select(User.user_id).where(User.email.like(f"seat74-{live.tag}-%@ut.edu.vn"))
            bookings = select(Booking.booking_id).where(Booking.room_id.in_(live.rooms.values()))
            db.execute(delete(CheckIn).where(CheckIn.booking_id.in_(bookings)))
            db.execute(delete(CheckInToken).where(CheckInToken.booking_id.in_(bookings)))
            db.execute(delete(Booking).where(Booking.room_id.in_(live.rooms.values())))
            db.execute(delete(AuthSession).where(AuthSession.user_id.in_(users)))
            db.execute(delete(User).where(User.user_id.in_(users)))
            db.execute(delete(LoginCode).where(LoginCode.email.like(f"seat74-{live.tag}-%@ut.edu.vn")))
            db.execute(delete(Room).where(Room.id.in_(live.rooms.values())))
        engine.dispose()


def test_otp_to_booking_and_duplicate_409(api):
    token, user_id = api.login("owner")
    other, _ = api.login("other")
    start = datetime.now(timezone.utc) + timedelta(days=1)
    availability = expect(api.request("GET", f"/rooms/{api.rooms['CS1']}/availability",
                                      params={"date": start.date().isoformat()}), 200)
    assert availability["busy_slots"] == []
    booking = api.book(token, start=start)
    assert booking["user_id"] == user_id and booking["status"] == "booked"
    expect(api.request("POST", "/bookings", token=other, json=api.payload(start=start)),
           409, "booking_conflict")
    availability = expect(api.request("GET", f"/rooms/{api.rooms['CS1']}/availability",
                                      params={"date": start.date().isoformat()}), 200)
    assert len(availability["busy_slots"]) >= 1


def test_concurrent_booking_persists_exactly_one(api):
    from app.models.booking import Booking

    tokens = [api.login(name)[0] for name in ("race-a", "race-b")]
    payload = api.payload()
    barrier = Barrier(2)

    def create(token):
        barrier.wait(timeout=10)
        return api.request("POST", "/bookings", token=token, json=payload)

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(create, tokens))
    assert sorted(r.status_code for r in responses) == [201, 409]
    loser = next(r for r in responses if r.status_code == 409)
    assert loser.json()["error"]["code"] == "booking_conflict"
    with Session(api.engine) as db:
        assert db.scalar(select(func.count()).select_from(Booking).where(
            Booking.room_id == api.rooms["CS1"], Booking.status == "booked"
        )) == 1


@pytest.mark.parametrize("minutes,expected", [(31, 204), (29, 409)])
def test_cancel_before_and_after_cutoff(api, minutes, expected):
    token, _ = api.login("cancel")
    booking = api.book(token, start=datetime.now(timezone.utc) + timedelta(minutes=minutes))
    expect(api.request("DELETE", f"/bookings/{booking['id']}", token=token), expected,
           "booking_cancel_window_closed" if expected == 409 else None)
    saved = expect(api.request("GET", f"/bookings/{booking['id']}", token=token), 200)
    assert saved["status"] == ("cancelled" if expected == 204 else "booked")


def test_student_forbidden_free_area_and_campus_separation(api):
    token, _ = api.login("rbac")
    expect(api.request("GET", "/admin/bookings", token=token), 403)
    expect(api.request("POST", "/bookings", token=token, json=api.payload(room="free")),
           422, "room_not_bookable")
    campus_ids = []
    for campus in ("CS1", "CS3"):
        rooms = expect(api.request("GET", "/rooms", params={"campus_code": campus, "limit": 100}), 200)["items"]
        assert rooms and all(room["campus_code"] == campus for room in rooms)
        ids = {room["id"] for room in rooms}
        assert api.rooms[campus] in ids
        campus_ids.append(ids)
    assert campus_ids[0].isdisjoint(campus_ids[1])


def test_otp_wrong_reuse_cooldown_and_logout(api):
    email = api.email("otp")
    expect(api.request("POST", "/auth/register", json={"email": email}), 202)
    code = api.otp(email)
    expect(api.request("POST", "/auth/register", json={"email": email}), 429)
    wrong = "000000" if code != "000000" else "111111"
    expect(api.request("POST", "/auth/login", json={"email": email, "otp": wrong}), 401)
    login = expect(api.request("POST", "/auth/login", json={"email": email, "otp": code}), 200)
    expect(api.request("POST", "/auth/login", json={"email": email, "otp": code}), 401)
    expect(api.request("POST", "/auth/logout", token=login["access_token"]), 204)
    expect(api.request("GET", "/auth/me", token=login["access_token"]), 401)


def test_expired_otp_and_attempt_limit(api):
    from app.models.login_code import LoginCode

    for name in ("expired", "attempts"):
        email = api.email(name)
        expect(api.request("POST", "/auth/register", json={"email": email}), 202)
        code = api.otp(email)
        if name == "expired":
            with Session(api.engine) as db, db.begin():
                challenge = db.scalar(select(LoginCode).where(LoginCode.email == email))
                challenge.created_at = datetime.now(timezone.utc) - timedelta(minutes=6)
                challenge.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        else:
            wrong = "000000" if code != "000000" else "111111"
            for _ in range(5):
                expect(api.request("POST", "/auth/login", json={"email": email, "otp": wrong}), 401)
        expect(api.request("POST", "/auth/login", json={"email": email, "otp": code}), 401)


@pytest.mark.parametrize("case", ["small-group", "over-capacity", "short", "past"])
def test_invalid_booking_does_not_persist(api, case):
    from app.models.booking import Booking

    token, _ = api.login("invalid")
    payload = api.payload(minutes=15 if case == "short" else 60,
                          start=datetime.now(timezone.utc) - timedelta(hours=1) if case == "past" else None)
    if case in {"small-group", "over-capacity"}:
        payload["participant_count"] = 6 if case == "small-group" else 21
    expect(api.request("POST", "/bookings", token=token, json=payload), 422)
    with Session(api.engine) as db:
        assert db.scalar(select(func.count()).select_from(Booking).where(
            Booking.room_id == api.rooms["CS1"]
        )) == 0


def test_daily_quota_ownership_and_cancel_releases_slot(api):
    owner, _ = api.login("quota")
    other, _ = api.login("not-owner")
    start = datetime.now(timezone.utc) + timedelta(days=1)
    booking = api.book(owner, start=start)
    expect(api.request("POST", "/bookings", token=owner,
                       json=api.payload(room="CS3", start=start)), 422, "daily_limit_exceeded")
    expect(api.request("GET", f"/bookings/{booking['id']}", token=other), 404)
    expect(api.request("DELETE", f"/bookings/{booking['id']}", token=other), 403)
    expect(api.request("DELETE", f"/bookings/{booking['id']}", token=owner), 204)
    assert api.book(other, start=start)["status"] == "booked"


def test_email_outside_allowlist_is_rejected(api):
    expect(api.request("POST", "/auth/register", json={"email": "seat74@example.org"}),
           422, "email_not_allowed")
