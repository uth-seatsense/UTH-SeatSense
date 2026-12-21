"""A fresh ByteTrack instance is created for each video."""
from types import SimpleNamespace


class PersonTracker:
    def __init__(self, fps):
        from ultralytics.trackers.byte_tracker import BYTETracker

        self.tracker = BYTETracker(SimpleNamespace(
            track_high_thresh=0.25, track_low_thresh=0.1,
            new_track_thresh=0.25, track_buffer=max(1, round(fps)),
            match_thresh=0.8, fuse_score=True,
        ))

    def update(self, boxes, frame):
        tracks = self.tracker.update(boxes, frame)
        return {int(track[-1]): int(track[4]) for track in tracks}


class DuplicateFilter:
    """Prefer confirmed tracks over weaker, aligned copies in D05 video."""

    def __init__(self):
        self.streaks = {}

    @staticmethod
    def _overlaps(strong, weak):
        if strong["confidence"] - weak["confidence"] < 0.15:
            return False
        x, y, right, bottom = strong["bbox_xyxy"]
        a, b, c, d = weak["bbox_xyxy"]
        w, h = right - x, bottom - y
        if min(w, h, c - a, d - b) <= 0:
            return False
        # Nearby rows can overlap heavily but have different vertical extents.
        if (abs(y - b) > 0.10 * h or abs(bottom - d) > 0.30 * h
                or abs((x + right - a - c) / 2) > 0.50 * w):
            return False
        intersection = max(0, min(right, c) - max(x, a)) * max(0, min(bottom, d) - max(y, b))
        union = w * h + (c - a) * (d - b) - intersection
        return intersection / union >= 0.28

    def update(self, detections):
        stable = {key for key, count in self.streaks.items() if count >= 3}
        anchors = [d for d in detections if d["track_id"] in stable]
        kept = [
            d for d in detections
            if d["track_id"] in stable or d["confidence"] > 0.52
            or not any(self._overlaps(anchor, d) for anchor in anchors)
        ]
        # Only accepted detections can establish an independent track.
        self.streaks = {d["track_id"]: self.streaks.get(d["track_id"], 0) + 1
                        for d in kept if d["track_id"] is not None}
        return kept
