import os
import unittest
from unittest.mock import patch

import httpx
import numpy as np

from app.detection.detector import PersonDetector
from app.detection.tracker import PersonTracker


class RemoteDetectorTests(unittest.TestCase):
    def detector(self, handler):
        client = httpx.Client(transport=httpx.MockTransport(handler), follow_redirects=False)
        self.addCleanup(client.close)
        with patch.dict(os.environ, {"YOLO_API_URL": "https://model.test/infer", "YOLO_API_KEY": "k" * 48}), patch(
            "app.detection.detector.httpx.Client", return_value=client
        ):
            return PersonDetector("missing.pt", image_size=416)

    def test_remote_boxes_work_with_existing_tracker(self):
        def infer(request):
            self.assertEqual(request.headers["Authorization"], "Bearer " + "k" * 48)
            self.assertEqual(request.headers["Content-Type"], "image/jpeg")
            self.assertTrue(request.content.startswith(b"\xff\xd8"))
            return httpx.Response(200, json={"xyxy": [[10, 10, 80, 90]], "confidence": [0.9],
                "classes": [0], "frame_width": 100, "frame_height": 100})

        frame = np.zeros((100, 100, 3), np.uint8)
        boxes = self.detector(infer).detect(frame)
        self.assertEqual(boxes.xyxy.shape, (1, 4))
        self.assertIn(0, PersonTracker(5).update(boxes, frame))

    def test_empty_detections_work(self):
        detector = self.detector(lambda _: httpx.Response(200, json={"xyxy": [], "confidence": [],
            "classes": [], "frame_width": 100, "frame_height": 100}))
        self.assertEqual(len(detector.detect(np.zeros((100, 100, 3), np.uint8))), 0)

    def test_http_failures_and_bad_results_are_sanitized(self):
        for status, payload in [(302, {}), (401, {}), (503, {}), (200, {"xyxy": []})]:
            with self.subTest(status=status, payload=payload):
                detector = self.detector(lambda _, s=status, p=payload: httpx.Response(s, json=p))
                with self.assertRaises(RuntimeError) as error:
                    detector.detect(np.zeros((100, 100, 3), np.uint8))
                self.assertNotIn("k" * 48, str(error.exception))

    def test_remote_configuration_requires_https_and_key(self):
        for url, key in [("http://model.test/infer", "k" * 48), ("https://model.test/infer", "")]:
            with patch.dict(os.environ, {"YOLO_API_URL": url, "YOLO_API_KEY": key}):
                with self.assertRaises(ValueError):
                    PersonDetector("missing.pt")
