from app.counting.d01 import FLOOR
from app.counting.line_counter import LineCounter, LineConfig


def trajectory(offsets, initial_count=0):
    config = LineConfig(FLOOR[0], FLOOR[-1], "positive-to-negative",
                        deadband=.008, cooldown_ms=1200, path=FLOOR)
    counter = LineCounter(config, initial_count=initial_count, anchor_fraction=.85, min_travel=.035)
    events = []
    for i, y in enumerate(offsets):
        detection = dict(track_id=1, bbox_xyxy=[300, 680+y, 360, 880+y], confidence=.9)
        events.extend(counter.update([detection], 1920, 1080, i*40))
    return [event["direction"] for event in events]


def test_floor_direction_jitter_and_cooldown():
    assert trajectory([80]*5 + [-60]*40 + [80]*5) == ["IN", "OUT"]
    assert not trajectory([-12]*4 + [24]*4 + [-12]*4)
    outbound = [-80]*5 + [50]*4 + [-40]*4
    assert not trajectory(outbound)
    assert trajectory(outbound, initial_count=1) == ["OUT"]
