import unittest

import numpy as np
from ultralytics.engine.results import Boxes

from app.counting.line_counter import LineConfig, LineCounter
from app.detection.tracker import DuplicateFilter
from app.services.video_service import d05_people


class D05Test(unittest.TestCase):
    def test_stable_track_suppresses_aligned_weak_copies_only(self):
        filt = DuplicateFilter()
        main = dict(track_id=20, confidence=.7794, bbox_xyxy=[914, 264, 1072, 476])
        copy = dict(track_id=82, confidence=.2619, bbox_xyxy=[992, 266, 1128, 455])
        for _ in range(3):
            filt.update([main])
        for identity in [None, 82, 82, 82, 82]:
            self.assertEqual(filt.update([dict(copy, track_id=identity), main]), [main])
        neighbor = dict(copy, bbox_xyxy=[950, 210, 1080, 415])
        strong = dict(copy, track_id=33, confidence=.72)
        self.assertEqual(filt.update([main, neighbor, strong]), [main, neighbor, strong])
        self.assertEqual(filt.update([copy]), [copy])
        self.assertEqual(filt.update([]), [])

    def test_two_established_tracks_are_kept_during_overlap(self):
        filt = DuplicateFilter()
        left = dict(track_id=1, confidence=.8, bbox_xyxy=[0, 0, 100, 200])
        right = dict(track_id=2, confidence=.3, bbox_xyxy=[110, 0, 210, 200])
        for _ in range(3):
            filt.update([left, right])
        right["bbox_xyxy"] = [40, 0, 140, 200]
        self.assertEqual(filt.update([left, right]), [left, right])

    def test_banner_filter_preserves_people_below_and_beside_it(self):
        boxes = Boxes(np.array([
            [490, 1, 539, 95, .74, 0],
            [496, 61, 555, 171, .75, 0],
            [260, 0, 320, 115, .55, 0],
        ], dtype=np.float32), (720, 1280))
        np.testing.assert_array_equal(d05_people(boxes).data, boxes.data[1:])
        self.assertEqual(len(d05_people(boxes[:0])), 0)

    def test_stair_travel_and_jitter(self):
        config = LineConfig((456/1920, 140/1080), (444/1920, 169/1080),
                            "positive-to-negative", deadband=.0015)
        for centers, expected in [([296, 296, 303, 304, 304], 0),
                                  ([286, 289, 296, 303, 312, 313, 321], 1)]:
            counter = LineCounter(config, anchor_fraction=.87, min_travel=.012)
            for i, x in enumerate(centers):
                detection = dict(track_id=6, confidence=.5, bbox_xyxy=[x-20, 0, x+20, 118])
                counter.update([detection], 1280, 720, 100*i)
            self.assertEqual((counter.in_count, counter.out_count), (expected, 0))

class FusionTest(unittest.TestCase):
    def test_tiles_and_history(self):
        from app.detection.d05_fusion import unique, vote
        a = [0, 0, 20, 20, .7]
        b = [1, 1, 21, 21, .4]
        c = [25, 1, 45, 21, .6]
        self.assertEqual(unique([b, c, a]), [a, c])
        self.assertEqual(vote([[a], [], [b, c]]), [b])
        self.assertEqual(vote([[a], [b], [c]]), [])
        self.assertEqual(vote([[a]]), [])

    def test_head_assignment_one_to_one(self):
        from app.detection.d05_fusion import assign
        bodies = [dict(bbox_xyxy=[0, 0, 100, 200]), dict(bbox_xyxy=[65, 0, 165, 200])]
        heads = [[65, 20, 85, 40], [20, 20, 40, 40], [25, 150, 45, 170]]
        self.assertEqual(assign(bodies, heads), [1, 0, -1])
        self.assertEqual(assign([], heads), [-1] * 3)
        self.assertEqual(assign(bodies, []), [])

    def test_refresh_interval_and_body_only_tracking(self):
        from app.detection.d05_fusion import D05Fusion
        from collections import deque
        from unittest.mock import Mock
        fusion = D05Fusion.__new__(D05Fusion)
        fusion.refresh = Mock()
        fusion.counts = deque(maxlen=5)
        fusion.edge_history = []
        fusion.head_history = [[[200, 0, 220, 20, .6]]] * 2
        bodies = [dict(track_id=2, bbox_xyxy=[0, 0, 100, 200])]
        for i in range(7):
            visible, meta = fusion.update(None, i, bodies)
            self.assertEqual(len(visible), 2)
            self.assertIsNone(visible[1]["track_id"])
            self.assertEqual(len(bodies), 1)
            self.assertEqual(meta["stable_count"], 2)
        self.assertEqual(fusion.refresh.call_count, 3)
