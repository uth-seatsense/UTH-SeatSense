"""Finite normalized line crossing using tracked bbox bottom centers."""
from dataclasses import dataclass
import math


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
    origin_confirmed: bool = False
    reach: float = 0
    frames: int = 0
    crosses_segment: bool = False
    last_event: float = -math.inf


class LineCounter:
    def __init__(self, config):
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
        seen = set()
        for detection in detections:
            identity = detection["track_id"]
            if identity is None or identity in seen:
                continue
            seen.add(identity)
            x1, _, x2, y2 = detection["bbox_xyxy"]
            point = ((x1 + x2) / (2 * width), y2 / height)
            distance = (dx * (point[1] - ay) - dy * (point[0] - ax)) / length
            track = self.states.setdefault(identity, _Track(timestamp_ms))
            track.last_seen = timestamp_ms
            gap = abs(distance)
            if gap <= cfg.deadband:
                # A new track can enter the buffer on its second frame.
                if track.side and not track.frames:
                    track.origin_confirmed = True
                track.frames = 0
                continue
            side = 1 if distance > 0 else -1
            if not track.side or side == track.side:
                track.origin_confirmed = bool(track.side)
                track.side = side
                track.reach = max(track.reach, gap)
                track.anchor = point
                track.frames = 0
                continue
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
            if track.origin_confirmed and track.reach + gap < 3 * cfg.deadband:
                continue
            if track.origin_confirmed and track.crosses_segment:
                is_in = (side == 1) == (cfg.in_direction == "negative-to-positive")
                self.in_count += int(is_in)
                self.out_count += int(not is_in)
                events.append({"track_id": identity, "direction": "IN" if is_in else "OUT", "confidence": detection["confidence"]})
                track.last_event = timestamp_ms
            track.side, track.anchor, track.frames = side, point, 0
            track.reach, track.origin_confirmed = gap, True
        for identity, track in self.states.items():
            if identity not in seen:
                track.frames = 0
                if not track.origin_confirmed:
                    track.side, track.anchor, track.reach = 0, None, 0
        return events
