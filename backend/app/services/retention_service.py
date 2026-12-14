"""Bounded cleanup for high-volume camera aggregates and occupancy snapshots."""
import asyncio
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.db.session import get_session_factory

logger = logging.getLogger(__name__)
RETENTION_DAYS = 30
CLEANUP_INTERVAL_SECONDS = 24 * 60 * 60
BATCH_SIZE = 10_000


def purge_expired_records(*, now: datetime | None = None) -> dict[str, int]:
    cutoff = (now or datetime.now(timezone.utc)) - timedelta(days=RETENTION_DAYS)
    factory = get_session_factory()
    deleted = {"cv_count_records": 0, "occupancy_records": 0, "count_events": 0}
    with factory.begin() as session:
        for table, column, key in (
            ("cv_count_records", "recorded_at", "id"),
            ("occupancy_records", "recorded_at", "id"),
            ("count_events", "event_time", "event_id"),
        ):
            while True:
                result = session.execute(text(
                    f"WITH expired AS (SELECT {key} FROM {table} WHERE {column} < :cutoff "
                    f"ORDER BY {column} LIMIT :batch FOR UPDATE SKIP LOCKED) "
                    f"DELETE FROM {table} WHERE {key} IN (SELECT {key} FROM expired)"
                ), {"cutoff": cutoff, "batch": BATCH_SIZE})
                count = result.rowcount or 0
                deleted[table] += count
                if count < BATCH_SIZE:
                    break
    return deleted


async def run_retention_worker(stop: asyncio.Event) -> None:
    while not stop.is_set():
        try:
            deleted = await asyncio.to_thread(purge_expired_records)
            if any(deleted.values()):
                logger.info("Purged expired occupancy history: %s", deleted)
        except (SQLAlchemyError, ValueError):
            logger.exception("Unable to purge expired occupancy history")
        try:
            await asyncio.wait_for(stop.wait(), timeout=CLEANUP_INTERVAL_SECONDS)
        except asyncio.TimeoutError:
            continue
