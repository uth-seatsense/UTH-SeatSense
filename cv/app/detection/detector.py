"""YOLO person detector. Weights stay local and are never downloaded implicitly."""
from pathlib import Path
import os
from urllib.parse import urlsplit
import httpx


class PersonDetector:
    def __init__(self, model_path, device="cpu", confidence=0.32, image_size=640, iou=0.7):
        if not 0.1 <= confidence <= 1:
            raise ValueError("confidence must be between 0.1 and 1")
        if image_size < 32:
            raise ValueError("image_size must be at least 32")
        self.confidence = confidence
        self.iou = iou
        self.image_size = image_size
        self.remote_url = os.getenv("YOLO_API_URL", "").strip()
        if self.remote_url:
            url = urlsplit(self.remote_url)
            self.api_key = os.getenv("YOLO_API_KEY", "")
            if url.scheme != "https" or not url.hostname or url.username or url.password or url.fragment:
                raise ValueError("YOLO_API_URL must be a credential-free HTTPS URL")
            if len(self.api_key) < 32:
                raise ValueError("YOLO_API_KEY must contain at least 32 characters")
            self.http = httpx.Client(timeout=30, follow_redirects=False)
            return
        path = Path(model_path)
        if not path.is_file():
            raise FileNotFoundError(f"Model not found: {path}")
        from ultralytics import YOLO

        self.model = YOLO(str(path))
        self.person_classes = [key for key, value in self.model.names.items() if value == "person"]
        if not self.person_classes:
            raise ValueError("Model has no person class")
        self.device = device
        self.confidence = confidence
        self.image_size = image_size

    def detect(self, frame):
        if self.remote_url:
            import cv2
            import numpy as np
            from ultralytics.engine.results import Boxes

            ok, jpeg = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 80])
            if not ok or jpeg.nbytes > 2 * 1024 * 1024:
                raise ValueError("Cannot encode frame within 2 MiB")
            try:
                response = self.http.post(self.remote_url, content=jpeg.tobytes(), headers={
                    "Content-Type": "image/jpeg", "Authorization": "Bearer " + self.api_key,
                })
                response.raise_for_status()
                if len(response.content) > 128 * 1024:
                    raise ValueError("Remote response too large")
                result = response.json()
                xyxy = np.asarray(result["xyxy"], dtype=np.float32).reshape(-1, 4)
                scores = np.asarray(result["confidence"], dtype=np.float32).reshape(-1)
                classes = np.asarray(result["classes"], dtype=np.float32).reshape(-1)
                boxes = np.column_stack((xyxy, scores, classes))
                if (len(boxes) > 300 or not np.isfinite(boxes).all()
                        or ((scores < 0) | (scores > 1)).any()
                        or result["frame_width"] != frame.shape[1]
                        or result["frame_height"] != frame.shape[0]):
                    raise ValueError("Invalid remote detections")
            except (httpx.HTTPError, ValueError, KeyError, TypeError):
                raise RuntimeError("YOLO HTTPS inference failed; check connectivity and configuration") from None
            return Boxes(boxes, orig_shape=frame.shape[:2]).numpy()
        return self.model.predict(
            frame, classes=self.person_classes, conf=0.1, iou=self.iou,
            imgsz=self.image_size, device=self.device, half=str(self.device).startswith("cuda"), verbose=False, max_det=300,
        )[0].boxes.cpu().numpy()

    def close(self):
        if self.remote_url:
            self.http.close()
