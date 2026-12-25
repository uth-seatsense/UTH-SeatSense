"""Browser JPEG frames with a per-session tracker and streaming exports."""
import csv
import json
import time
from datetime import datetime, timezone
from threading import Lock
import cv2
import numpy as np
from app.detection.detector import PersonDetector
from app.detection.tracker import PersonTracker
from app.counting.line_counter import LineCounter
from app.schemas.count_result import CountResult, CrossingEvent
from app.services.backend_ingest import BackendCountSender, BackendIngestError, resolve_room_id
from app.event_client import EventClient

# //sửa dùng 416px và 5 FPS cho webcam
class WebcamSession:
    def __init__(self, manager, job):
        self.lock = Lock()
        self.job = job
        self.options = job['options']
        self.detector = PersonDetector(manager.model, manager.device, self.options['confidence'], image_size=416)
        factory = getattr(manager, "create_fusion", None)
        self.fusion = factory(self.detector) if factory else None
        self.tracker = PersonTracker(25 if str(manager.device).startswith("cuda") else 5)
        self.counter = LineCounter(self.options['line_config']) if self.options['line_config'] else None
        self.initial_occupancy = self.options['initial_occupancy']
        self.started = time.monotonic()
        self.index = 0
        self.peak = 0
        self.streams = {}
        self.sender = BackendCountSender(batch_size=1, timeout=10)
        self.event_client = None
        room_code = self.options['room_id']
        if self.sender.enabled:
            if room_code not in {'B301A-L1', 'B301A-L2', 'CS3-TK1'} or self.counter is None:
                raise ValueError('Live sync requires a configured room code and counting line')
            room_id = resolve_room_id(self.sender.backend_url, room_code)
            self.event_client = EventClient(room_id=room_id, device_id=self.options['camera_id'],
                queue_path=job['directory']/'event-queue.json', retry_delays=(), timeout=10, total_timeout=10)
        try:
            for name in ['counts.csv','backend_counts.jsonl','results.jsonl','events.jsonl']:
                self.streams[name] = (job['directory']/name).open('w',encoding='utf-8',newline='')
            self.csv = csv.DictWriter(self.streams['counts.csv'],fieldnames=list(CountResult.model_fields))
            self.csv.writeheader()
        except BaseException:
            for stream in self.streams.values():
                stream.close()
            raise

    def process(self, content):
        frame = cv2.imdecode(np.frombuffer(content,np.uint8),cv2.IMREAD_COLOR)
        if frame is None or max(frame.shape[:2]) > 1920:
            raise ValueError('Frame JPEG khong hop le hoac vuot 1920 pixel')
        start = time.perf_counter()
        timestamp = round((time.monotonic()-self.started)*1000,3)
        boxes = self.detector.detect(frame)
        ids = self.tracker.update(boxes,frame)
        detections = [dict(track_id=ids.get(i),confidence=round(float(score),4),bbox_xyxy=[round(float(v),2) for v in xyxy]) for i,(xyxy,score) in enumerate(zip(boxes.xyxy,boxes.conf)) if float(score)>=self.detector.confidence]
        line_bodies = detections
        detail = None
        if self.fusion:
            detections, detail = self.fusion.update(frame, self.index, detections)
        if self.counter and self.initial_occupancy is None:
            # Use people visible in the first frame as the session baseline.
            self.initial_occupancy = len(detections)
        initial = self.initial_occupancy
        if self.counter and self.index == 0:
            self.counter.initial_count = initial
        events = self.counter.update(line_bodies,frame.shape[1],frame.shape[0],timestamp) if self.counter else []
        raw = None if initial is None else initial+self.counter.in_count-self.counter.out_count
        payload = CountResult(session_id=self.job['id'],camera_id=self.options['camera_id'],room_id=self.options['room_id'],source_type='webcam',frame_index=self.index,timestamp_ms=timestamp,recorded_at=datetime.now(timezone.utc),people_count=len(detections),tracked_count=sum(d['track_id'] is not None for d in detections),line_enabled=self.counter is not None,in_count=self.counter.in_count if self.counter else None,out_count=self.counter.out_count if self.counter else None,initial_occupancy=initial,estimated_occupancy=None if raw is None else max(0,raw),occupancy_underflow=raw is not None and raw<0).model_dump(mode='json')
        record = dict(payload,fusion=detail,detections=detections,frame_width=frame.shape[1],frame_height=frame.shape[0],processing_ms=round((time.perf_counter()-start)*1000,3))
        if self.event_client:
            try:
                for event in events:
                    self.event_client.enqueue_crossing(event['direction'], event_time=datetime.now(timezone.utc))
                self.event_client.flush()
                if len(self.event_client.queue):
                    raise BackendIngestError('Crossing events have not been acknowledged')
            except Exception:
                raise BackendIngestError('Could not sync crossing events') from None
        self.sender.add(payload)
        self.csv.writerow(payload)
        self.streams['backend_counts.jsonl'].write(json.dumps(payload)+'\n')
        self.streams['results.jsonl'].write(json.dumps(record)+'\n')
        for event in events:
            item = CrossingEvent(**event,event_id=f"{self.job['id']}:{self.index}:{event['track_id']}:{event['direction']}",**{key:payload[key] for key in ['session_id','camera_id','room_id','frame_index','timestamp_ms','recorded_at']})
            self.streams['events.jsonl'].write(item.model_dump_json()+'\n')
        self.index += 1
        self.peak = max(self.peak,len(detections))
        return record, events

    def close(self):
        self.sender.flush()
        if self.event_client:
            try:
                self.event_client.flush()
            except Exception:
                pass
        for stream in self.streams.values():
            stream.close()
        summary = dict(session_id=self.job['id'],status='completed',source_type='webcam',frames_processed=self.index,peak_count=self.peak)
        summary.update(camera_id=self.options['camera_id'], room_id=self.options['room_id'],
                       in_count=self.counter.in_count if self.counter else None,
                       out_count=self.counter.out_count if self.counter else None)
        if self.counter:
            summary.update(self.counter.out_stats())
        (self.job['directory']/'summary.json').write_text(json.dumps(summary),encoding='utf-8')
        self.detector.close()
        self.detector = None
        self.fusion = None
        self.tracker = None
        return summary
