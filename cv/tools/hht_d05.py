"""CPU adapter for the CroHD checkpoint, torchvision 0.26 and D05 frames."""
from pathlib import Path
import sys
import hashlib
import time
import json

import cv2
import torch
import numpy as np
from torchvision.models import resnet50
from torchvision.models.detection import FasterRCNN
from torchvision.models.detection.rpn import AnchorGenerator
from torchvision.ops import MultiScaleRoIAlign

CV = Path(__file__).resolve().parents[1]
ROOT = CV / "outputs/ab"
sys.path[:0] = [str(ROOT/"hht_cpu"), str(ROOT/"deps"), str(CV)]
from hh_net import BackBoneWithFPN
from tracker import Tracker


class Detector:
    def __init__(self):
        backbone = BackBoneWithFPN(resnet50(weights=None),
            {f"layer{i+1}":str(i) for i in range(4)}, [256,512,1024,2048], 256,
            context_module="cpm")
        self.net = FasterRCNN(backbone, num_classes=2, min_size=720, max_size=1280,
            image_mean=[v/255 for v in (117,110,105)],
            image_std=[v/255 for v in (67.1,65.45,66.23)],
            rpn_anchor_generator=AnchorGenerator(((12,), (32,), (64,), (112,)), ((.5,1.,1.5),)*4),
            box_roi_pool=MultiScaleRoIAlign(["0","1","2","3"],7,2),
            box_score_thresh=.10, box_nms_thresh=.5, box_detections_per_img=300)
        path = ROOT / "hh.download"
        with path.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if digest != "08d30ac34f6bda74bbbb5fb7842fdb32f96437d5e18c2a626dc4b32e1f545f4b":
            raise ValueError("Unexpected CroHD checkpoint")
        weights = torch.load(path, map_location="cpu", weights_only=True)
        self.net.load_state_dict({k.removeprefix("module."):v for k,v in weights.items()}, strict=True)
        self.net.eval()

    def predict_box(self, rgb):
        net = self.net
        images, _ = net.transform([torch.from_numpy(rgb).permute(2,0,1).float()/255])
        self.features = net.backbone(images.tensors)
        self.sizes = images.image_sizes
        proposals, _ = net.rpn(images, self.features)
        detections, _ = net.roi_heads(self.features, proposals, self.sizes)
        out = detections[0]
        return out["boxes"], out["scores"]

    def regress_boxes(self, rgb, boxes):
        roi = self.net.roi_heads
        proposals = [torch.as_tensor(boxes, dtype=torch.float32)]
        pooled = roi.box_roi_pool(self.features, proposals, self.sizes)
        logits, offsets = roi.box_predictor(roi.box_head(pooled))
        return roi.box_coder.decode(offsets, proposals)[:,1], logits.softmax(-1)[:,1].numpy()


def create_tracker(detector):
    return Tracker(detector, dict(inactive_patience=25, use_reid=True, n_particles=100),
        dict(regression_thresh=.1, detection_confidence=.6,
             detection_nms_thresh=.3, regression_nms_thresh=.3),
        dict(n_iterations=100,termination_eps=1e-5), (720,1280,3), cam_motion=False)


CASES = {
    "morning": (ROOT/"D05_20261215093932_15s.mp4", 145, "a3439389"),
    "crowd": (CV/"outputs/crowd/D05_20261215_140942.mp4", 107, "db994d8f"),
    "stairs": (CV/"outputs/crowd/D05_stairs_073452.mp4", 37, "33f4c054")
}


@torch.inference_mode()
def run():
    torch.set_num_threads(4)
    np.random.seed(12)
    detector = Detector()
    for name, (path, start, _) in CASES.items():
        if len(sys.argv)>1 and name not in sys.argv[1:]:
            continue
        tracker = create_tracker(detector)
        cap = cv2.VideoCapture(str(path))
        cap.set(1,start)
        with (ROOT/(name+"-hht.jsonl")).open("w") as out:
            for i in range(start, start+5):
                ok, frame = cap.read()
                if not ok or frame.shape != (720,1280,3):
                    raise ValueError("Expected D05 test clip at 1280x720")
                t = time.perf_counter()
                tracker.step(cv2.cvtColor(frame,cv2.COLOR_BGR2RGB))
                dt = time.perf_counter()-t
                tracks = {str(tr.id): np.asarray(tr.pos).tolist() for tr in tracker.tracks}
                print(json.dumps(dict(index=i, seconds=dt, boxes=tracker.detections.tolist(),
                                      tracks=tracks)), file=out, flush=True)
                print(name, i, len(tracker.boxes), len(tracks), round(dt,2),flush=True)
        cap.release()


if __name__ == "__main__":
    run()
