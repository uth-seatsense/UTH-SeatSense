"""One pending frame. The decoder owns the clock, never the detector."""
from collections import deque
from threading import Event, Thread
from time import perf_counter


class Playback:
    def __init__(self, capture, fps, preview):
        self.capture, self.fps, self.preview = capture, fps, preview
        self.pending = deque(maxlen=1)
        self.stop = Event()
        self.done = Event()
        self.available = Event()
        self.count = 0
        self.error = None
        self.worker = Thread(target=self.decode, daemon=True)

    def decode(self):
        try:
            start = perf_counter()
            while not self.stop.is_set():
                ok, frame = self.capture.read()
                if not ok:
                    break
                i = self.count
                if self.stop.wait(max(0, start + i/self.fps - perf_counter())):
                    break
                self.count += 1
                self.pending.append((i,frame))
                self.available.set()
                self.preview(i, i*1000/self.fps, frame)
        except Exception as err:
            self.error = err
        finally:
            self.done.set()
            self.available.set()

    def read(self):
        if not self.count and not self.worker.ident:
            # First inference loads both networks before the playback clock starts.
            ok, frame = self.capture.read()
            if not ok:
                return None, None
            self.count = 1
            return 0, frame
        if not self.worker.ident:
            self.worker.start()
        while True:
            self.available.clear()
            if self.pending:
                return self.pending.pop()
            if self.done.is_set():
                if self.pending:
                    return self.pending.pop()
                if self.error:
                    raise self.error
                return None, None
            self.available.wait()

    def close(self):
        self.stop.set()
        if self.worker.ident:
            self.worker.join()
