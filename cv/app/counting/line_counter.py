"""Finite normalized line crossing using tracked bbox bottom centers."""
from dataclasses import dataclass, field
from collections import deque
from statistics import median
import math


@dataclass(frozen=True)
class LineConfig:
    start: tuple[float, float]
    end: tuple[float, float]
    in_direction: str = "negative-to-positive"
    deadband: float = 0.025
    max_gap_ms: float = 1000
    cooldown_ms: float = 500
    path: tuple = ()
    floor_gap_ms: float = 400
    floor_history_ms: float = 700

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
    trail: deque = field(default_factory=lambda: deque(maxlen=18))


def floor_distance(path, point):
    from bisect import bisect_right
    x,y = point
    i = min(len(path)-2,max(0,bisect_right(path,(x,math.inf))-1))
    a,b = path[i]
    c,d = path[i+1]
    return y - (b+(x-a)*(d-b)/(c-a))


def crosses_floor(path, p, q):
    # Clip the motion to each finite segment before testing for intersection.
    if p[0] > q[0]:
        p,q = q,p
    x,y = p
    u,v = q
    if x == u:
        return path[0][0] <= x <= path[-1][0] and floor_distance(path,p)*floor_distance(path,q)<=0
    for (a,b),(c,d) in zip(path,path[1:]):
        left,right = max(a,x),min(c,u)
        if left <= right:
            def diff(t):
                return y+(v-y)*(t-x)/(u-x)-b-(d-b)*(t-a)/(c-a)
            if diff(left)*diff(right)<=0:
                return True
    return False


class LineCounter:
    def __init__(self, config, *, anchor_fraction=1.0, min_travel=0.0):
        self.anchor_fraction = anchor_fraction
        self.min_travel = min_travel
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
            x1, y1, x2, y2 = detection["bbox_xyxy"]
            anchor_y = y1 + (y2 - y1) * self.anchor_fraction
            point = ((x1 + x2) / (2 * width), anchor_y / height)
            distance = (dx * (point[1] - ay) - dy * (point[0] - ax)) / length
            if cfg.path:
                distance = floor_distance(cfg.path, point)
            track = self.states.setdefault(identity, _Track(timestamp_ms))
            if cfg.path:
                if timestamp_ms-track.last_seen > cfg.floor_gap_ms:
                    track = self.states[identity] = _Track(timestamp_ms, last_event=track.last_event)
                track.trail.append((timestamp_ms,point,distance))
                while track.trail[0][0] < timestamp_ms-cfg.floor_history_ms:
                    track.trail.popleft()
                detection["floor_anchor"] = [point[0]*width,point[1]*height]
                if len(track.trail)>=3:
                    _,point,distance = sorted(list(track.trail)[-3:],key=lambda sample:sample[2])[1]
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
            if track.frames == 1 and cfg.path and track.anchor is not None:
                track.crosses_segment = crosses_floor(cfg.path,track.anchor,point)
            elif track.frames == 1 and track.anchor is not None:
                old = track.anchor
                old_distance = dx * (old[1] - ay) - dy * (old[0] - ax)
                ratio = old_distance / (old_distance - distance * length)
                crossing = (old[0] + ratio * (point[0] - old[0]), old[1] + ratio * (point[1] - old[1]))
                projection = ((crossing[0] - ax) * dx + (crossing[1] - ay) * dy) / (length * length)
                track.crosses_segment = 0 <= projection <= 1
            if cfg.path:
                # Require a directed approach on this same track, across the actual finite path.
                origin = [s for t,p,s in track.trail if s*side < -cfg.deadband]
                if not origin or gap + max(map(abs,origin)) < self.min_travel:
                    continue
                if track.last_event > -math.inf and track.reach < .026:
                    continue
            if track.frames < (2 if cfg.path else 3):
                continue
            # A brief reversal must not re-arm the counter on the wrong side.
            if timestamp_ms - track.last_event < cfg.cooldown_ms:
                continue
            if track.origin_confirmed and track.reach + gap < max(3 * cfg.deadband, self.min_travel):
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
