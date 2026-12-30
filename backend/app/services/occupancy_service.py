from datetime import datetime, timedelta, timezone

from sqlalchemy import Boolean, and_, case, func, literal_column, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.booking import Booking
from app.models.campus import Campus
from app.models.count_event import CountEvent
from app.models.audit_log import AuditLog
from app.models.counting_session import CountingSession
from app.models.cv_count_record import CVCountRecord
from app.models.occupancy_record import OccupancyRecord
from app.models.room import Room
from app.models.calibration import Calibration
from app.api.errors import api_error
from app.services.booking_service import _checkin_deadline, mark_booking_no_show


class CountEventConflictError(Exception):
    pass


class RoomNotFoundError(Exception):
    pass


TOPIC_ROOM_TYPES = ("topic_room", "group_study_room")


class OccupancyService:
    def __init__(self, occupancy_repo=None, room_repo=None):
        self.occupancy_repo = occupancy_repo
        self.room_repo = room_repo

    @staticmethod
    def _lock_room(db: Session, room_id: int):
        if db.scalar(select(Room.id).where(Room.id == room_id).with_for_update()) is None:
            raise RoomNotFoundError

    @staticmethod
    def end_counting_session(db: Session, room_id: int, session_id: int) -> CountingSession:
        OccupancyService._lock_room(db, room_id)
        session = db.scalar(select(CountingSession).where(
            CountingSession.id == session_id, CountingSession.room_id == room_id,
        ).with_for_update())
        if session is None or session.ended_at is not None:
            raise api_error(409, "session_not_open", "The counting session is not open")
        session.ended_at = datetime.now(timezone.utc)
        db.commit()
        return session

    @staticmethod
    def calibrate(db: Session, room_id: int, new_count: int, reason: str, user_id: int) -> Calibration:
        OccupancyService._lock_room(db, room_id)
        session = db.scalar(select(CountingSession).where(
            CountingSession.room_id == room_id, CountingSession.ended_at.is_(None),
        ).with_for_update())
        if session is None:
            raise api_error(409, "session_not_open", "Room has no open counting session")
        now = datetime.now(timezone.utc)
        delta = case((CountEvent.direction == "in", 1), (CountEvent.direction == "out", -1), else_=0)
        boundary = session.calibrated_at or session.started_at
        after_boundary = (CountEvent.event_time > boundary if session.calibrated_at
                          else CountEvent.event_time >= boundary)
        net = db.scalar(select(func.sum(delta)).where(
            CountEvent.room_id == room_id, after_boundary,
            CountEvent.event_time <= now, CountEvent.device_status == "online",
        )) or 0
        baseline = session.calibrated_count if session.calibrated_count is not None else session.initial_count
        record = Calibration(session_id=session.id, performed_by=user_id,
                             previous_count=max(0, baseline + net), new_count=new_count,
                             reason=reason.strip(), created_at=now)
        session.calibrated_count = new_count
        session.calibrated_at = now
        db.add(record)
        db.add(AuditLog(
            actor_id=user_id,
            action="manual_count_adjustment",
            entity_type="room",
            entity_id=room_id,
            changes={"previous_count": record.previous_count, "new_count": new_count, "reason": record.reason},
            created_at=now,
        ))
        db.commit()
        return record

    def calculate_occupancy(
        self,
        room_id: int,
        capacity: int,
        entries: int,
        exits: int,
        record_time=None,
    ) -> dict:
        raw_count = entries - exits
        warning = False
        if raw_count < 0:
            raw_count = 0
            warning = True

        available_seats = max(capacity - raw_count, 0)
        over_capacity = raw_count > capacity

        ratio = raw_count / capacity if capacity else 0.0
        if ratio <= settings.occupancy_low_threshold:
            level = "vang"
        elif ratio <= settings.occupancy_high_threshold:
            level = "vua"
        else:
            level = "dong"

        record = None
        if self.occupancy_repo:
            record = OccupancyRecord(
                room_id=room_id,
                current_count=raw_count,
                available_seats=available_seats,
                over_capacity=over_capacity,
                occupancy_level=level,
                source="cv",
                recorded_at=record_time or datetime.now(timezone.utc),
            )
            self.occupancy_repo.save(record)

        return {
            "room_id": room_id,
            "current_count": raw_count,
            "available_seats": available_seats,
            "over_capacity": over_capacity,
            "occupancy_level": level,
            "warning": warning,
            "recorded_at": str(record.recorded_at) if record else None,
        }

    @staticmethod
    def start_counting_session(
        db: Session, room_id: int, initial_count: int, user_id: int,
        *, manual_override: bool = False,
    ) -> CountingSession:
        # Serialize transitions for this room while closing the previous session.
        room = db.scalar(
            select(Room.id)
            .where(Room.id == room_id, Room.is_active.is_(True))
            .with_for_update()
        )
        if room is None:
            raise RoomNotFoundError

        started_at = datetime.now(timezone.utc)
        previous = db.scalar(
            select(CountingSession).where(
                CountingSession.room_id == room_id,
                CountingSession.ended_at.is_(None),
            )
        )
        if previous is not None:
            previous.ended_at = started_at
            db.flush()

        session = CountingSession(
            room_id=room_id,
            initial_count=initial_count,
            calibrated_count=initial_count if manual_override else None,
            calibrated_at=started_at if manual_override else None,
            started_by=user_id,
            started_at=started_at,
        )
        db.add(session)
        if manual_override:
            db.add(AuditLog(
                actor_id=user_id,
                action="manual_count_adjustment",
                entity_type="room",
                entity_id=room_id,
                changes={"new_count": initial_count, "reason": "Initial manual headcount"},
                created_at=started_at,
            ))
        db.commit()
        return session

    @staticmethod
    def current_room_counts(
        db: Session, *, room_id: int | None = None, campus: str | None = None
    ) -> list[dict]:
        now = datetime.now(timezone.utc)
        source = settings.cv_occupancy_source
        # The capacity fixture migration manages this column separately from the Room ORM.
        capacity_confirmed = literal_column("rooms.capacity_confirmed", Boolean)
        delta = case(
            (CountEvent.direction == "in", 1),
            (CountEvent.direction == "out", -1),
            else_=0,
        )
        last_cv_seen = (
            select(func.max(CVCountRecord.received_at))
            .where(
                CVCountRecord.room_id == Room.id,
                CVCountRecord.source_type == source,
            )
            .correlate(Room)
            .scalar_subquery()
        )
        last_cv_recorded = (
            select(func.max(CVCountRecord.recorded_at))
            .where(
                CVCountRecord.room_id == Room.id,
                CVCountRecord.source_type == source,
                CVCountRecord.recorded_at <= now,
            )
            .correlate(Room)
            .scalar_subquery()
        )
        latest_cv_people_count = (
            select(CVCountRecord.people_count)
            .where(
                CVCountRecord.room_id == Room.id,
                CVCountRecord.source_type == source,
                CVCountRecord.recorded_at <= now,
            )
            .order_by(CVCountRecord.recorded_at.desc(), CVCountRecord.id.desc())
            .limit(1)
            .correlate(Room)
            .scalar_subquery()
        )
        latest_cv_estimated_occupancy = (
            select(CVCountRecord.estimated_occupancy)
            .where(
                CVCountRecord.room_id == Room.id,
                CVCountRecord.source_type == source,
                CVCountRecord.recorded_at <= now,
            )
            .order_by(CVCountRecord.recorded_at.desc(), CVCountRecord.id.desc())
            .limit(1)
            .correlate(Room)
            .scalar_subquery()
        )
        latest_device_status = (
            select(CountEvent.device_status)
            .where(
                CountEvent.room_id == Room.id,
                CountEvent.event_time >= CountingSession.started_at,
                CountEvent.event_time <= now,
            )
            .order_by(CountEvent.event_time.desc(), CountEvent.received_at.desc(), CountEvent.event_id.desc())
            .limit(1)
            .correlate(Room, CountingSession)
            .scalar_subquery()
        )
        # The CV session_id identifies the sender, which can restart mid-session.
        # Assign events to the operator's room session using the occurrence time.
        query = (
            select(
                Room.id.label("room_id"),
                Room.code.label("room_code"),
                Room.name.label("room_name"),
                Room.room_type.label("room_type"),
                Campus.code.label("campus_code"),
                Campus.name.label("campus_name"),
                Room.capacity,
                capacity_confirmed.label("capacity_confirmed"),
                func.coalesce(CountingSession.calibrated_count, CountingSession.initial_count).label("initial_count"),
                CountingSession.started_at,
                CountingSession.calibrated_at,
                func.sum(delta).label("net_count"),
                func.max(CountEvent.event_time).label("last_event_at"),
                last_cv_seen.label("last_cv_seen_at"),
                last_cv_recorded.label("last_cv_recorded_at"),
                latest_cv_people_count.label("latest_cv_people_count"),
                latest_cv_estimated_occupancy.label("latest_cv_estimated_occupancy"),
                latest_device_status.label("device_status"),
            )
            .outerjoin(Campus, Campus.campus_id == Room.campus_id)
            # Operator sessions provide a valid baseline in both CV source modes.
            .outerjoin(
                CountingSession,
                and_(
                    CountingSession.room_id == Room.id,
                    CountingSession.ended_at.is_(None),
                ),
            )
            .outerjoin(
                CountEvent,
                and_(
                    CountEvent.room_id == Room.id,
                    case((CountingSession.calibrated_at.is_not(None), CountEvent.event_time > CountingSession.calibrated_at),
                         else_=CountEvent.event_time >= CountingSession.started_at),
                    CountEvent.event_time <= now,
                    CountEvent.device_status == "online",
                ),
            )
            .where(Room.is_active.is_(True))
            .group_by(
                Room.id,
                Room.code,
                Room.name,
                Room.room_type,
                Campus.code,
                Campus.name,
                Room.capacity,
                capacity_confirmed,
                CountingSession.initial_count,
                CountingSession.started_at,
                CountingSession.calibrated_count,
                CountingSession.calibrated_at,
            )
            .order_by(Room.id)
        )
        if room_id is not None:
            query = query.where(Room.id == room_id)
        if campus is not None:
            query = query.where(Campus.code == campus)

        rows = list(db.execute(query).mappings())
        topic_room_ids = [row.room_id for row in rows if row.room_type in TOPIC_ROOM_TYPES]
        active_bookings_by_room: dict[int, Booking] = {}
        if topic_room_ids:
            active_bookings = db.scalars(
                select(Booking)
                .where(
                    Booking.room_id.in_(topic_room_ids),
                    Booking.status.in_(("booked", "checked_in")),
                    ((Booking.status == "checked_in") | (Booking.start_time <= now)),
                    Booking.end_time > now,
                )
                .order_by(
                    case((Booking.status == "checked_in", 0), else_=1),
                    Booking.start_time.asc(),
                    Booking.booking_id.asc(),
                )
            ).all()
            for booking in active_bookings:
                if booking.status == "booked" and now >= _checkin_deadline(booking, settings):
                    mark_booking_no_show(db, booking, now, settings)
                    continue
                active_bookings_by_room.setdefault(booking.room_id, booking)
            if any(booking.status == "no_show" for booking in active_bookings):
                db.commit()

        rooms = []
        for row in rows:
            current_count = available_seats = None
            over_capacity = underflow = None
            observed_at = updated_at = None
            booking_status = active_booking_ends_at = None
            count_source = "booking" if row.room_type in TOPIC_ROOM_TYPES else "cv"
            #seat 93
            if row.room_type in TOPIC_ROOM_TYPES:
                if row.capacity_confirmed and row.capacity > 0:
                    active_booking = active_bookings_by_room.get(row.room_id)
                    if active_booking is not None and active_booking.status == "checked_in":
                        # Topic rooms normally use the booked participant count.
                        # If staff started/calibrated a counting session during
                        # this active check-in, use that actual headcount instead.
                        checkin_at = _as_utc(active_booking.checkin_at) if active_booking.checkin_at else None
                        manual_count_at = _as_utc(row.calibrated_at) if row.calibrated_at is not None else None
                        has_active_manual_count = (
                            checkin_at is not None
                            and manual_count_at is not None
                            and manual_count_at >= checkin_at
                        )
                        if has_active_manual_count:
                            manual_override_active = (
                                (now - manual_count_at).total_seconds()
                                < settings.manual_count_override_seconds
                            )
                            cv_observed_at = (
                                _as_utc(row.last_cv_recorded_at)
                                if row.last_cv_recorded_at is not None else None
                            )
                            if (
                                not manual_override_active
                                and row.latest_cv_people_count is not None
                                and cv_observed_at is not None
                                and cv_observed_at >= manual_count_at
                            ):
                                current_count = max(
                                    0,
                                    row.latest_cv_estimated_occupancy
                                    if row.latest_cv_estimated_occupancy is not None
                                    else row.latest_cv_people_count,
                                )
                                observed_at = cv_observed_at
                                updated_at = max(
                                    observed_at,
                                    _as_utc(row.last_cv_seen_at),
                                ) if row.last_cv_seen_at is not None else observed_at
                            elif manual_override_active:
                                current_count = max(0, (row.initial_count or 0) + (row.net_count or 0))
                                observed_at = max(
                                    manual_count_at,
                                    _as_utc(row.last_event_at) if row.last_event_at is not None else manual_count_at,
                                )
                                updated_at = observed_at
                            else:
                                current_count = (
                                    active_booking.participant_count
                                    if active_booking.participant_count is not None
                                    else 0
                                )
                        else:
                            current_count = (
                                active_booking.participant_count
                                if active_booking.participant_count is not None
                                else 0
                            )
                        available_seats = 0
                        booking_status = "in_use"
                        active_booking_ends_at = _as_utc(active_booking.end_time)
                    elif active_booking is not None and active_booking.status == "booked":
                        current_count = 0
                        available_seats = 0
                        booking_status = "awaiting_checkin"
                        active_booking_ends_at = _as_utc(active_booking.end_time)
                    elif row.calibrated_at is not None:
                        manual_count_at = _as_utc(row.calibrated_at)
                        manual_override_active = (
                            (now - manual_count_at).total_seconds()
                            < settings.manual_count_override_seconds
                        )
                        cv_observed_at = (
                            _as_utc(row.last_cv_recorded_at)
                            if row.last_cv_recorded_at is not None else None
                        )
                        if (
                            not manual_override_active
                            and row.latest_cv_people_count is not None
                            and cv_observed_at is not None
                            and cv_observed_at >= manual_count_at
                        ):
                            current_count = max(
                                0,
                                row.latest_cv_estimated_occupancy
                                if row.latest_cv_estimated_occupancy is not None
                                else row.latest_cv_people_count,
                            )
                            observed_at = cv_observed_at
                            updated_at = max(
                                observed_at,
                                _as_utc(row.last_cv_seen_at),
                            ) if row.last_cv_seen_at is not None else observed_at
                        elif manual_override_active:
                            current_count = max(0, (row.initial_count or 0) + (row.net_count or 0))
                            observed_at = manual_count_at
                            updated_at = observed_at
                        else:
                            current_count = 0
                        available_seats = max(0, row.capacity - current_count)
                        booking_status = "in_use" if current_count > 0 else "available"
                    else:
                        current_count = 0
                        available_seats = row.capacity
                        booking_status = "available"
                    over_capacity = current_count > row.capacity
                    underflow = False
                    if observed_at is None:
                        observed_at = now
                    if updated_at is None:
                        updated_at = now
            elif row.capacity_confirmed and row.capacity > 0:
                # A confirmed room always has a numeric baseline for display.
                # Before a counting session starts, treat the accounted count
                # as zero and expose the full room capacity as available.
                event_observed_at = max(
                    (_as_utc(value) for value in (row.last_event_at, row.calibrated_at) if value is not None),
                    default=None,
                )
                cv_observed_at = _as_utc(row.last_cv_recorded_at) if row.last_cv_recorded_at else None
                manual_override_active = (
                    row.calibrated_at is not None
                    and (now - _as_utc(row.calibrated_at)).total_seconds()
                    < settings.manual_count_override_seconds
                )
                if (
                    not manual_override_active
                    and row.latest_cv_people_count is not None
                    and cv_observed_at is not None
                    and (event_observed_at is None or cv_observed_at >= event_observed_at)
                ):
                    cv_count = (
                        row.latest_cv_estimated_occupancy
                        if row.latest_cv_estimated_occupancy is not None
                        else row.latest_cv_people_count
                    )
                    current_count = max(0, cv_count)
                    observed_at = cv_observed_at
                    updated_at = max(observed_at, _as_utc(row.last_cv_seen_at)) if row.last_cv_seen_at else observed_at
                else:
                    initial_count = row.initial_count if row.initial_count is not None else 0
                    net_count = row.net_count if row.net_count is not None else 0
                    total = initial_count + net_count
                    current_count = max(0, total)
                    underflow = total < 0
                    if row.started_at is not None and row.initial_count is not None:
                        session_started_at = _as_utc(row.started_at)
                        observed_at = max(
                            session_started_at,
                            _as_utc(row.last_event_at) if row.last_event_at is not None else session_started_at,
                            _as_utc(row.calibrated_at) if row.calibrated_at is not None else session_started_at,
                        )
                        updated_at = observed_at
                available_seats = max(0, row.capacity - current_count)
                over_capacity = current_count > row.capacity
            status_fields = OccupancyService.room_status(
                current_count, row.capacity, observed_at,
                device_status=None if source == "video" or row.room_type in TOPIC_ROOM_TYPES else row.device_status,
                now=now,
            )
            if row.room_type in TOPIC_ROOM_TYPES:
                status_fields["available_seats"] = available_seats
            rooms.append(
                {
                    "room_id": row.room_id,
                    "room_code": row.room_code,
                    "room_name": row.room_name,
                    "room_type": row.room_type,
                    "campus_code": row.campus_code,
                    "campus_name": row.campus_name,
                    "capacity": row.capacity,
                    "capacity_confirmed": row.capacity_confirmed,
                    "current_count": current_count,
                    "available_seats": available_seats,
                    "over_capacity": over_capacity,
                    "underflow": underflow,
                    "observed_at": observed_at,
                    "updated_at": updated_at,
                    "count_source": count_source,
                    "booking_status": booking_status,
                    "active_booking_ends_at": active_booking_ends_at,
                    **status_fields,
                }
            )
        return rooms

    @staticmethod
    def room_status(
        count: int | None, capacity: int | None, recorded_at: datetime | None,
        *, device_status: str | None = None, now: datetime | None = None,
    ) -> dict:
        sufficient = count is not None and capacity is not None and capacity > 0
        data_status = "insufficient"
        crowd_level = available_seats = over_capacity = None
        if sufficient:
            if recorded_at is not None:
                age = ((now or datetime.now(timezone.utc)) - _as_utc(recorded_at)).total_seconds()
                if device_status in {"offline", "error"} or age >= settings.device_offline_seconds:
                    data_status = "offline"
                elif age >= settings.occupancy_stale_seconds:
                    data_status = "stale"
                else:
                    data_status = "fresh"
            ratio = count / capacity
            crowd_level = (
                "high" if ratio >= settings.occupancy_crowded_threshold
                else "low" if ratio <= settings.occupancy_sparse_threshold
                else "medium"
            )
            available_seats = max(0, capacity - count)
            over_capacity = count > capacity
        return {
            "data_status": data_status,
            "crowd_level": crowd_level,
            "available_seats": available_seats,
            "over_capacity": over_capacity,
            "recorded_at": recorded_at,
        }

    @staticmethod
    def receive_count_event(db: Session, incoming) -> tuple:
        OccupancyService._lock_room(db, incoming.room_id)
        existing = db.get(CountEvent, incoming.event_id)
        if existing is not None:
            same = (
                existing.session_id == incoming.session_id
                and existing.room_id == incoming.room_id
                and existing.device_id == incoming.device_id
                and existing.direction == incoming.direction
                and _as_utc(existing.event_time) == incoming.event_time
                and existing.device_status == incoming.device_status
            )
            if same:
                return existing, False
            raise CountEventConflictError
        latest_session = db.scalar(select(CountingSession).where(
            CountingSession.room_id == incoming.room_id,
        ).order_by(CountingSession.started_at.desc()).limit(1))
        if latest_session is not None and latest_session.ended_at is not None:
            if (
                incoming.device_status != "online"
                or incoming.event_time <= _as_utc(latest_session.ended_at)
            ):
                raise api_error(
                    409, "session_not_open", "Event is outside the open counting session"
                )
            latest_session = None
        if latest_session is None and incoming.device_status == "online":
            db.add(CountingSession(
                room_id=incoming.room_id,
                initial_count=0,
                started_at=incoming.event_time,
                started_by=None,
            ))
        event = CountEvent(
            event_id=incoming.event_id,
            session_id=incoming.session_id,
            device_id=incoming.device_id,
            device_status=incoming.device_status,
            room_id=incoming.room_id,
            direction=incoming.direction,
            event_time=incoming.event_time,
            source="cv",
        )
        db.add(event)
        try:
            db.commit()
            db.refresh(event)
            return event, True
        except IntegrityError:
            db.rollback()
            existing = db.get(CountEvent, incoming.event_id)
            if existing is None:
                raise
            same = (
                existing.session_id == incoming.session_id
                and existing.room_id == incoming.room_id
                and existing.device_id == incoming.device_id
                and existing.direction == incoming.direction
                and _as_utc(existing.event_time) == incoming.event_time
                and existing.device_status == incoming.device_status
            )
            if same:
                return existing, False
            raise CountEventConflictError from None

    def get_room_occupancy(self, room_id: int):
        if self.occupancy_repo:
            return self.occupancy_repo.get_latest_by_room(room_id)
        return None

    @staticmethod
    def calculate_data_status(
        recorded_at: datetime | None,
        device_status: str | None = None
    ) -> str | None:
        """
        Calculate data freshness status based on recorded_at timestamp and device_status.

        Returns:
            - "fresh": data is recent and device is online
            - "stale": data exceeds stale threshold
            - "disconnected": data exceeds disconnected threshold or device is offline/error
            - None: no data available
        """
        if recorded_at is None:
            return None

        now = datetime.now(timezone.utc)
        age_seconds = (now - recorded_at).total_seconds()

        # Device explicitly offline or error -> disconnected
        if device_status in ("offline", "error"):
            return "disconnected"

        # Check time-based thresholds
        if age_seconds >= settings.device_offline_seconds:
            return "disconnected"
        elif age_seconds >= settings.occupancy_stale_seconds:
            return "stale"
        else:
            return "fresh"


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)
