import threading
from types import SimpleNamespace
from uuid import uuid4

import cv2
import numpy as np
from fastapi import FastAPI
from fastapi.testclient import TestClient
from ultralytics.engine.results import Boxes

from webcam_api import install


def test_real_tracker_and_counter_crossing_and_idempotent_frame(monkeypatch):
    monkeypatch.setenv("YOLO_API_KEY", "k" * 48)
    class Model:
        def __init__(self):
            self.positions = iter([40, 42, 45, 55, 58, 60])
        def predict(self, image, **kwargs):
            x = next(self.positions)
            boxes = Boxes(np.array([[x-20, 5, x+20, 95, 0.95, 0]], dtype=np.float32), (100, 100))
            return [SimpleNamespace(boxes=boxes)]
    app = FastAPI()
    install(app, Model(), [0], threading.Lock())
    client = TestClient(app)
    identity = str(uuid4())
    options = dict(session_id=identity, room_code="B301A-L1", room_id=1, camera_id="test", initial_count=1)
    assert client.post('/webcam/sessions', json=options).status_code == 401
    auth = {"Authorization": "Bearer " + "k"*48}
    assert client.post('/webcam/sessions', json=options, headers=auth).status_code == 200
    _, jpeg = cv2.imencode('.jpg', np.zeros((100, 100, 3), np.uint8))
    route = f'/webcam/sessions/{identity}/frames'
    headers = {**auth, "Content-Type": "image/jpeg"}
    results = []
    for index in range(6):
        response = client.post(route+f'?frame_index={index}', content=jpeg.tobytes(), headers=headers)
        assert response.status_code == 200
        results.append(response.json())
    assert results[-1]['record']['in_count'] == 1
    assert results[-1]['record']['estimated_occupancy'] == 2
    assert len(results[-1]['events']) == 1
    assert client.post(route+'?frame_index=5', content=jpeg.tobytes(), headers=headers).json() == results[-1]
    assert client.post(route+'?frame_index=0', content=jpeg.tobytes(), headers=headers).status_code == 409

    # Simulate a fresh Modal worker, then restore totals without restoring stale tracks.
    app = FastAPI()
    install(app, Model(), [0], threading.Lock())
    client = TestClient(app)
    def frame(index):
        return client.post(route+f'?frame_index={index}', content=jpeg.tobytes(), headers=headers)
    assert frame(6).status_code == 410
    resume = dict(options, resume=dict(next_frame=6, timestamp_ms=500, in_count=1, out_count=1))
    assert client.post('/webcam/sessions', json=resume, headers=auth).status_code == 200
    assert frame(5).status_code == 409
    restored = frame(6).json()
    assert restored["record"]["in_count"] == restored["record"]["out_count"] == 1
    assert restored["record"]["estimated_occupancy"] == 1
    assert restored["record"]["timestamp_ms"] >= 500
    assert restored["events"] == []
    assert client.post('/webcam/sessions', json=resume, headers=auth).status_code == 200
    assert frame(6).json() == restored
    other = dict(resume, session_id=str(uuid4()))
    assert client.post('/webcam/sessions', json=other, headers=auth).status_code == 409
