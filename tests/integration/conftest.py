"""SEAT-93 live Docker integration harness.

Tests are deliberately opt-in and only accept the local Docker database.  Each
fixture uses a UUID namespace and removes only rows it created.
"""
import os
from uuid import uuid4

import httpx
import psycopg
import pytest


@pytest.fixture(scope="session")
def base_url():
    return os.getenv("SEAT93_BASE_URL", "http://backend:8000/api/v1")


@pytest.fixture(scope="session")
def cv_key():
    return os.environ["SEAT93_CV_API_KEY"]


@pytest.fixture
def live_room(request):
    """Use CV-based counting unless a test explicitly requests a topic room."""
    room_type = getattr(request, "param", "free_area")
    tag = f"SEAT93-{uuid4().hex[:10]}"
    dsn = os.environ["SEAT93_DATABASE_URL"]
    with psycopg.connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.execute("""INSERT INTO rooms (code,name,room_type,capacity,status,is_active,campus_id)
                VALUES (%s,%s,%s,12,'active',true,
                  (SELECT campus_id FROM campuses WHERE code='CS1')) RETURNING id""", (tag, tag, room_type))
            room_id = cur.fetchone()[0]
            # Count events require a baseline.  This is the equivalent of a
            # librarian calibration, seeded directly to keep the HTTP test
            # independent of OTP/email infrastructure.
            cur.execute("UPDATE rooms SET capacity_confirmed=true WHERE id=%s", (room_id,))
            cur.execute("""INSERT INTO counting_sessions
                (room_id,initial_count,started_at,started_by)
                VALUES (%s,0,now(),NULL)""", (room_id,))
        conn.commit()
    try:
        yield {"id": room_id, "code": tag}
    finally:
        with psycopg.connect(dsn) as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM count_events WHERE room_id=%s", (room_id,))
                cur.execute("DELETE FROM occupancy_records WHERE room_id=%s", (room_id,))
                cur.execute("DELETE FROM counting_sessions WHERE room_id=%s", (room_id,))
                cur.execute("DELETE FROM rooms WHERE id=%s", (room_id,))
            conn.commit()


@pytest.fixture
def client(base_url):
    with httpx.Client(base_url=base_url, timeout=20) as value:
        yield value
