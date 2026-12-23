"""Optional D05 visitor estimates. Only original full-frame bodies enter ByteTrack."""
from collections import deque
from pathlib import Path
import os

import lap
import numpy as np


def center(box):
    return (box[0] + box[2]) / 2, (box[1] + box[3]) / 2


def near(a, b):
    x, y = center(a)
    u, v = center(b)
    return (abs(x-u) < .45 * max(a[2]-a[0], b[2]-b[0])
            and abs(y-v) < .45 * max(a[3]-a[1], b[3]-b[1]))


def unique(boxes):
    result = []
    for box in sorted(boxes, key=lambda b: -b[4]):
        if not any(near(box, other) for other in result):
            result.append(box)
    return result


def vote(samples):
    """Require independent observations in at least two of three refreshes."""
    # Anchor on this sample so a moving head cannot leave a second copy behind.
    if not samples:
        return []
    return [box for box in samples[-1]
            if any(near(box, old) for group in list(samples)[:-1] for old in group)]


def assign(bodies, heads):
    """Maximum cardinality one-to-one matching, then minimum relative distance."""
    if not bodies or not heads:
        return [-1] * len(heads)
    cost = np.full((len(heads), len(bodies)), 1e6)
    for j, body in enumerate(bodies):
        l, t, r, b = body["bbox_xyxy"]
        if r <= l or b <= t:
            continue
        for i, head in enumerate(heads):
            x, y = center(head)
            dx, dy = abs(x-(l+r)/2)/(r-l), (y-t)/(b-t)
            if dx <= .55 and -.08 <= dy <= .42:
                cost[i, j] = dx + 2 * abs(dy-.17)
    return lap.lapjv(cost, extend_cost=True, cost_limit=2*len(heads)+1)[1].tolist()


def predict(model, image, size, device, offset=(0, 0)):
    boxes = model.predict(image, imgsz=size, conf=.2, iou=.55, device=device, half=str(device).startswith("cuda"),
                          verbose=False)[0].boxes.data.cpu().tolist()
    x, y = offset
    return [[l+x, t+y, r+x, b+y, score] for l,t,r,b,score,_ in boxes]


class D05Fusion:
    def __init__(self, detector, d05=False):
        self.d05 = d05
        from ultralytics import YOLO
        if detector.remote_url:
            raise ValueError("D05 fusion requires local inference")
        path = Path(os.getenv("CV_HEAD_MODEL_PATH") or
                    Path(__file__).resolve().parents[2] / "models/head-local.pt")
        if not path.is_file():
            raise FileNotFoundError("Missing D05 head weights")
        self.bind(detector.model, YOLO(str(path)), detector.device)

    @classmethod
    def shared(cls, body, head, device, d05=False):
        instance = cls.__new__(cls)
        instance.d05 = d05
        instance.bind(body, head, device)
        return instance

    def bind(self, body, head, device):
        self.head = head
        if self.head.names != {0: "head"}:
            raise ValueError("Expected a single head class")
        self.body, self.device = body, device
        self.head_history = deque(maxlen=3)
        self.edge_history = deque(maxlen=3)
        self.counts = deque(maxlen=5)

    def refresh(self, frame):
        h, w = frame.shape[:2]
        heads = predict(self.head, frame, 960, self.device)
        if not self.d05:
            self.head_history.append(unique(b for b in heads if b[4] >= .25))
            return
        # Overlap the distant rows. Ignore detections cut by an internal tile seam.
        for start in (.15, .45):
            x, stop, bottom = round(w*start), round(w*(start+.375)), round(h/3)
            tile = frame[:bottom, x:stop]
            heads.extend(b for b in predict(self.head, tile, 768, self.device, (x, 0))
                         if b[0] > x+1 and b[2] < stop-1 and b[3] < bottom-1)
        def valid(box):
            x, y = center(box)
            return box[4] >= .25 and not any(
                abs(x/w*1280-u) < 12 and abs(y/h*720-v) < 12
                for u,v in [(369,26),(418,29),(515,15),(546,21)])
        self.head_history.append(unique(filter(valid, heads)))

        # Only accept a clipped torso when the tile resolves a separate neighbor.
        side = min(round(h*280/720), w)
        crops = predict(self.body, frame[h-side:, :side], 640, self.device, (0, h-side))
        edge = [a for a in crops if a[0] < .04*side and a[2] < .7*side
                and a[3] > h-.15*side and a[4] >= .25
                and any(b[4] >= .45 and b[2]-a[2] > .2*side
                        and b[1]-a[1] > .1*side for b in crops)]
        self.edge_history.append(unique(edge))

    def update(self, frame, index, bodies):
        if index % 3 == 0:
            self.refresh(frame)
        heads = vote(self.head_history)
        matches = assign(bodies, heads)
        extras = []
        for box, match in zip(heads, matches):
            if match < 0:
                extras.append((box, "head"))
        for edge in vote(self.edge_history):
            if not any(near(edge, b["bbox_xyxy"]) and b["bbox_xyxy"][1] <=
                       edge[1]+.15*(edge[3]-edge[1]) for b in bodies):
                extras.append((edge, "edge"))
        visible = bodies + [dict(bbox_xyxy=box[:4], confidence=box[4], track_id=None,
                                 source=kind) for box, kind in extras]
        self.counts.append(len(visible))
        meta = dict(heads=[dict(x=center(b)[0], y=center(b)[1], body=j)
                           for b,j in zip(heads,matches)],
                    body_count=len(bodies), sample_frame=index-index%3,
                    stable_count=sorted(self.counts)[len(self.counts)//2])
        return visible, meta
