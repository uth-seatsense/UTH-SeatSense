"""Finite normalized line crossing using tracked bbox bottom centers."""
from dataclasses import dataclass
import logging
import math

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class LineConfig:
    start: tuple[float, float]
    end: tuple[float, float]
    in_direction: str = "negative-to-positive"
    deadband: float = 0.025
    max_gap_ms: float = 1000
    cooldown_ms: float = 500

    def __post_init__(self):
        if len(self.start) != 2 or len(self.end) != 2 or not all(math.isfinite(v) and 0 <= v <= 1 for v in (*self.start, *self.end)):
            raise ValueError("Line endpoints must be normalized coordinates in [0,1]")
        if self.start == self.end:
            raise ValueError("Line endpoints must differ")
        if self.in_direction not in {"negative-to-positive", "positive-to-negative"}:
            raise ValueError("Invalid IN direction")
        if not all(math.isfinite(v) and v >= 0 for v in (self.deadband, self.max_gap_ms, self.cooldown_ms)) or self.max_gap_ms == 0:
            raise ValueError("Invalid line timing or deadband")


@dataclass
class _Track:
    last_seen: float
    side: int = 0
    anchor: tuple[float, float] | None = None
    approach: tuple[float, float] | None = None
    candidate_side: int = 0
    candidate_since: float = 0
    reach: float = 0
    frames: int = 0
    crosses_segment: bool = False
    last_event: float = -math.inf


def _overlaps(a, b):
    w = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    h = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    union = (a[2]-a[0])*(a[3]-a[1]) + (b[2]-b[0])*(b[3]-b[1]) - w*h
    return union > 0 and w*h >= 0.7 * union


class LineCounter:
    def __init__(self, config, initial_count=0):
        if initial_count < 0:
            raise ValueError("Negative initial count")
        self.initial_count = initial_count
        self.untracked = None
        self.raw_out_count = 0
        self.pending_out = []
        self.rejected_out_count = 0
        self.config = config
        self.states = {}
        self.in_count = 0
        self.out_count = 0

    def update(self, detections, width, height, timestamp_ms):
        cfg = self.config
        self.states = {k: s for k, s in self.states.items() if timestamp_ms - s.last_seen <= cfg.max_gap_ms}
        ax, ay = cfg.start
        dx, dy = cfg.end[0] - ax, cfg.end[1] - ay
        length = math.hypot(dx, dy)
        events = []
        # ByteTrack can assign an ID one frame late. Only link unambiguous
        # single-person frames, never guess among nearby people.
        previous = self.untracked
        self.untracked = None
        seen = set()
        for detection in detections:
            identity = detection["track_id"]
            if identity in seen:
                continue
            seen.add(identity)
            x1, _, x2, y2 = detection["bbox_xyxy"]
            point = ((x1 + x2) / (2 * width), y2 / height)
            distance = (dx * (point[1] - ay) - dy * (point[0] - ax)) / length
            if identity is None:
                if len(detections) == 1:
                    self.untracked = (timestamp_ms, detection["bbox_xyxy"], distance)
                continue
            if previous and len(detections) == 1 and identity not in self.states:
                when, box, old_distance = previous
                if (0 < timestamp_ms - when <= min(300, cfg.max_gap_ms)
                        and abs(old_distance) > cfg.deadband and abs(distance) > cfg.deadband
                        and old_distance * distance > 0 and abs(distance) < abs(old_distance)
                        and _overlaps(box, detection["bbox_xyxy"])):
                    self.states[identity] = _Track(timestamp_ms, approach=point,
                        reach=abs(old_distance), candidate_side=1 if distance > 0 else -1, frames=1)
            track = self.states.setdefault(identity, _Track(timestamp_ms))
            track.last_seen = timestamp_ms
            gap = abs(distance)
            if gap <= cfg.deadband:
                # Two matching approach boxes plus the buffer confirm the origin.
                # The destination still needs three consecutive frames.
                if track.approach and not track.side and track.frames == 2:
                    track.side, track.anchor = track.candidate_side, track.approach
                track.approach = None
                track.frames = 0
                continue
            side = 1 if distance > 0 else -1
            if side == track.side:
                track.reach = max(track.reach, gap)
                track.anchor = point
                track.frames = 0
                continue
            if track.frames == 0 or side != track.candidate_side:
                track.approach = None
                track.candidate_side = side
                track.candidate_since = timestamp_ms
                track.frames = 0
                track.crosses_segment = False
            track.frames += 1
            # Check the first crossing, not the position several frames later.
            if track.frames == 1 and track.anchor is not None:
                old = track.anchor
                old_distance = dx * (old[1] - ay) - dy * (old[0] - ax)
                ratio = old_distance / (old_distance - distance * length)
                crossing = (old[0] + ratio * (point[0] - old[0]), old[1] + ratio * (point[1] - old[1]))
                projection = ((crossing[0] - ax) * dx + (crossing[1] - ay) * dy) / (length * length)
                track.crosses_segment = 0 <= projection <= 1
            if track.frames < 3:
                continue
            # A brief reversal must not re-arm the counter on the wrong side.
            if timestamp_ms - track.last_event < cfg.cooldown_ms:
                continue
            if track.side and track.reach + gap < 3 * cfg.deadband:
                continue
            if track.side and track.crosses_segment:
                is_in = (side == 1) == (cfg.in_direction == "negative-to-positive")
                events.append((track.candidate_since, {
                    "track_id": identity, "direction": "IN" if is_in else "OUT",
                    "confidence": detection["confidence"],
                }))
                track.last_event = timestamp_ms
            track.side, track.anchor, track.frames = side, point, 0
            track.reach = gap
        for identity, track in self.states.items():
            if identity not in seen:
                track.frames = 0
        return self._reconcile(events, timestamp_ms)

    def out_stats(self):
        return {
            "raw_out_count": self.raw_out_count,
            "pending_out_count": len(self.pending_out),
            "rejected_out_count": self.rejected_out_count,
        }

    def _reconcile(self, events, now):
        # Only an IN already crossing at the time of a disputed OUT can resolve it.
        while self.pending_out and now - self.pending_out[0][0] >= 5000:
            _, expired = self.pending_out.pop(0)
            self.rejected_out_count += 1
            logger.warning("Discarded unmatched OUT track=%s", expired["track_id"])
        accepted = []
        for started, event in events:
            if event["direction"] != "IN":
                continue
            self.in_count += 1
            accepted.append(event)
            for i, (observed, pending) in enumerate(self.pending_out):
                if started <= observed and event["track_id"] != pending["track_id"]:
                    self.pending_out.pop(i)
                    self.out_count += 1
                    accepted.append(pending)
                    break
        for _, event in events:
            if event["direction"] != "OUT":
                continue
            self.raw_out_count += 1
            if self.out_count < self.initial_count + self.in_count:
                self.out_count += 1
                accepted.append(event)
            else:
                self.pending_out.append((now, event))
        return accepted
