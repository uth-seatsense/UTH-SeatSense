from datetime import datetime, timedelta, timezone
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import get_session_factory
from app.repositories.cv_count_repository import CVCountRepository
from app.models.occupancy_record import OccupancyRecord
from app.models.room import Room
from app.models.counting_session import CountingSession
from app.schemas.cv_count import CVCountInput, CVCountRead
from sqlalchemy import select


class RoomNotFoundError(Exception):
    pass


class OccupancyNotFoundError(Exception):
    pass


class CVCountService:
    def __init__(self, session_factory=None):
        # Resolve the application database lazily so importing the API does not
        # require a configured database or make a connection during startup.
        self.factory = session_factory

    def _factory(self):
        return self.factory if self.factory is not None else get_session_factory()

    def save(self, payload):
        return self.save_many([payload])[0]

    def save_many(self, payloads):
        return [record for record, _ in self.save_many_with_status(payloads)]

    def save_many_with_status(
        self, payloads, *, session: Session | None = None
    ) -> list[tuple[CVCountRead, bool]]:
        if not 1 <= len(payloads) <= 1000:
            raise ValueError('Batch must contain 1..1000 records')
        records = [CVCountInput.model_validate(item) for item in payloads]

        if session is not None:
            with session.begin():
                saved = self._save_validated(session, records)
        else:
            with self._factory().begin() as owned_session:
                saved = self._save_validated(owned_session, records)
        return [
            (CVCountRead.model_validate(record), duplicate)
            for record, duplicate in saved
        ]

    @staticmethod
    def _save_validated(session: Session, records: list[CVCountInput]):
        repository = CVCountRepository(session)
        for record in records:
            if record.room_id is not None and repository.get_room_by_code(record.room_id) is None:
                raise RoomNotFoundError
        saved = []
        for payload in records:
            record, duplicate = repository.save(payload)
            if not duplicate and payload.source_type == 'webcam' and record.room_id is not None:
                room = session.get(Room, record.room_id)
                if room is not None:
                    if payload.frame_index == 0 and payload.initial_occupancy is not None:
                        counting = session.scalar(
                            select(CountingSession)
                            .where(
                                CountingSession.room_id == room.id,
                                CountingSession.ended_at.is_(None),
                            )
                            .order_by(CountingSession.started_at.desc())
                            .limit(1)
                            .with_for_update()
                        )
                        if counting is None:
                            counting = CountingSession(
                                room_id=room.id,
                                initial_count=payload.initial_occupancy,
                                calibrated_count=payload.initial_occupancy,
                                calibrated_at=payload.recorded_at,
                                started_at=payload.recorded_at,
                            )
                            session.add(counting)
                        else:
                            counting.calibrated_count = payload.initial_occupancy
                            counting.calibrated_at = payload.recorded_at
                    # A frame's visible people are not the room occupancy.
                    # Use the frame-zero baseline plus subsequent line crossings.
                    count = payload.estimated_occupancy
                    if count is None:
                        count = payload.people_count
                    ratio = count / room.capacity if room.capacity else 0.0
                    level = 'vang' if ratio <= 0.3 else 'vua' if ratio <= 0.7 else 'dong'
                    session.add(OccupancyRecord(
                        observation_id=uuid5(NAMESPACE_URL, f'cv:{payload.session_id}:{payload.frame_index}'),
                        room_id=room.id,
                        current_count=count,
                        available_seats=max(0, room.capacity - count),
                        recorded_at=payload.recorded_at,
                        source='cv',
                        over_capacity=count > room.capacity,
                        occupancy_level=level,
                        density_ratio=ratio,
                    ))
            saved.append((record, duplicate))
        return saved

    def history(self, **filters):
        with self._factory()() as session:
            return [
                CVCountRead.model_validate(row)
                for row in CVCountRepository(session).history(**filters)
            ]

    def latest(self, **filters):
        if 'limit' in filters or 'offset' in filters:
            raise ValueError('latest does not accept pagination')
        records = self.history(**filters, limit=1)
        return records[0] if records else None

    def latest_live_for_room(self, session: Session, room_id: int) -> CVCountRead:
        repository = CVCountRepository(session)
        if repository.get_room(room_id) is None:
            raise RoomNotFoundError
        record = repository.get_latest_for_room(room_id, settings.cv_occupancy_source)
        if record is None:
            raise OccupancyNotFoundError
        return CVCountRead.model_validate(record)


def is_stale(received_at: datetime, *, now: datetime | None = None) -> bool:
    current_time = now or datetime.now(timezone.utc)
    timestamp = received_at
    if timestamp.tzinfo is None or timestamp.utcoffset() is None:
        timestamp = timestamp.replace(tzinfo=timezone.utc)
    return current_time.astimezone(timezone.utc) - timestamp.astimezone(
        timezone.utc
    ) > timedelta(seconds=30)
