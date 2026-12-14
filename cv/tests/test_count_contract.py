import unittest
from pydantic import ValidationError
from app.counting.line_counter import LineConfig, LineCounter
from app.schemas.count_result import CountResult


def detection(x, y=0.5, identity=1):
    return {"track_id": identity, "confidence": 0.9, "bbox_xyxy": [x * 100 - 2, y * 100 - 10, x * 100 + 2, y * 100]}


class LineTests(unittest.TestCase):
    def setUp(self):
        # Downward vertical line: right is negative, left is positive.
        self.counter = LineCounter(LineConfig((0.5, 0.2), (0.5, 0.8)))

    def move(self, x, time, y=0.5, identity=1):
        return self.counter.update([detection(x, y, identity)], 100, 100, time)

    def test_both_directions_and_cooldown(self):
        for i, x in enumerate([.6, .6, .4, .4]):
            self.assertEqual(self.move(x, i * 50), [])
        self.assertEqual(self.move(.4, 200)[0]["direction"], "IN")
        for t in [250, 300, 350]:
            self.assertEqual(self.move(.6, t), [])
        for t in [400, 600, 800]:
            self.assertEqual(self.move(.4, t), [])
        self.move(.6, 900)
        self.move(.6, 950)
        self.assertEqual(self.move(.6, 1000)[0]["direction"], "OUT")
        self.assertEqual((self.counter.in_count, self.counter.out_count), (1, 1))

    def test_three_people_jitter_and_one_frame_jump(self):
        from math import sin, pi
        for line in (.25, .5, .75):
            for amplitude in (0, 6, 12, 20):
                counter = LineCounter(LineConfig((line, .1), (line, .9)))
                for i in range(300):
                    items = []
                    for k in range(3):
                        offset = amplitude * sin(2 * pi * i / 60 + k)
                        if i == 120:
                            offset = -75
                        x, y = line * 720 + offset, 300 + 200 * k
                        items.append(dict(track_id=k, bbox_xyxy=[x-40, y-200, x+40, y], confidence=.9))
                    self.assertEqual(counter.update(items, 720, 1280, i * 1000 / 30), [])

    def test_missing_frame_resets_confirmation_and_duplicates_do_not_advance_it(self):
        for i, x in enumerate([.65, .65, .35, .35, None, .35, .35, .35]):
            items = [] if x is None else [detection(x)] * 3
            events = self.counter.update(items, 100, 100, i * 50)
            self.assertEqual(len(events), int(i == 7))

    def test_horizontal_and_diagonal_lines(self):
        for end in [(1, .5), (1, .8)]:
            counter = LineCounter(LineConfig((0, .5), end))
            for i, y in enumerate([.2, .2, .9, .9, .9]):
                counter.update([detection(.5, y)], 100, 100, i * 40)
            self.assertEqual((counter.in_count, counter.out_count), (1, 0))

    def test_deadband_does_not_count_jitter(self):
        self.move(0.6, 0)
        for time, x in enumerate([0.505, 0.495, 0.501, 0.6], 1):
            self.assertEqual(self.move(x, time * 100), [])
        self.assertEqual(self.counter.in_count, 0)

    def test_crossing_beyond_endpoint_is_ignored(self):
        for i, x in enumerate([.6, .6, .4, .4, .4]):
            self.assertEqual(self.move(x, i * 50, y=.95), [])

    def test_missing_track_expires_and_new_identity_does_not_cross(self):
        self.move(0.6, 0)
        self.assertEqual(self.move(0.4, 1100), [])
        self.assertEqual(self.move(0.6, 1200, identity=2), [])
        self.assertEqual(self.move(0.4, 1300, identity=None), [])

    def test_reverse_direction(self):
        counter = LineCounter(LineConfig((0.5, 0), (0.5, 1), in_direction="positive-to-negative"))
        for i, x in enumerate([.6, .6, .4, .4, .4]):
            events = counter.update([detection(x)], 100, 100, i * 50)
        self.assertEqual(events[0]["direction"], "OUT")

    def test_config_validation(self):
        for start, end in [((0, 0), (0, 0)), ((-1, 0), (1, 1)), ((float('nan'), 0), (1, 1))]:
            with self.assertRaises(ValueError):
                LineConfig(start, end)


class ContractTests(unittest.TestCase):
    def payload(self, **changes):
        data = dict(session_id="test", camera_id="cam-01", frame_index=0, timestamp_ms=0,
                    recorded_at="2026-10-30T00:00:00Z", people_count=0, tracked_count=0, line_enabled=False)
        data.update(changes)
        return data

    def test_zero_and_no_line_are_valid(self):
        data = CountResult(**self.payload()).model_dump(mode="json")
        self.assertEqual(data["people_count"], 0)
        self.assertIsNone(data["estimated_occupancy"])

    def test_invalid_payloads(self):
        for changes in [dict(people_count=-1), dict(tracked_count=1), dict(recorded_at="2026-10-30T00:00:00"), dict(timestamp_ms=float('nan')), dict(line_enabled=True), dict(in_count=0), dict(camera_id=""), dict(unknown=1)]:
            with self.subTest(changes=changes), self.assertRaises(ValidationError):
                CountResult(**self.payload(**changes))

    def test_underflow_is_flagged_and_clamped(self):
        CountResult(**self.payload(line_enabled=True, in_count=0, out_count=1,
                                  initial_occupancy=0, estimated_occupancy=0, occupancy_underflow=True))
        with self.assertRaises(ValidationError):
            CountResult(**self.payload(line_enabled=True, in_count=0, out_count=1,
                                      initial_occupancy=0, estimated_occupancy=0))


if __name__ == "__main__":
    unittest.main()
