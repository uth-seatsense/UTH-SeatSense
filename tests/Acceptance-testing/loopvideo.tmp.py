import cv2

source = "/tmp/sprint6-test.mp4"
target = "/tmp/sprint6-loop-3x.mp4"
capture = cv2.VideoCapture(source)
if not capture.isOpened():
    raise SystemExit("cannot open source")
fps = capture.get(cv2.CAP_PROP_FPS)
width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH))
height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
writer = cv2.VideoWriter(target, cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height))
if not writer.isOpened():
    raise SystemExit("cannot open loop output")
frames = 0
for _ in range(3):
    capture.set(cv2.CAP_PROP_POS_FRAMES, 0)
    while True:
        ok, frame = capture.read()
        if not ok:
            break
        writer.write(frame)
        frames += 1
capture.release()
writer.release()
print(f"fps={fps:.6f},width={width},height={height},frames={frames},duration_s={frames / fps:.3f}")
