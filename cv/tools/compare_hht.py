"""Merge HHT observations with matching frame-level D05 fusion JSONL, offline."""
import json
import cv2
from hht_d05 import CASES, ROOT, CV
from app.detection.d05_fusion import center, near, assign


def supplement(base, sample, previous):
    # Require a stable HHT ID and a current detector hit, not just a prediction.
    visible = base["detections"]
    known = base["fusion"]["heads"]
    accepted = []
    audit = {}
    for identity, box in sample["tracks"].items():
        x, y = center(box)
        w, h = box[2]-box[0], box[3]-box[1]
        if identity not in previous or not any(near(box,b) for b in sample["boxes"]):
            reason = "unconfirmed"
        elif any(abs(x-u)<12 and abs(y-v)<12 for u,v in [(369,26),(418,29),(515,15),(546,21)]):
            reason = "poster"
        elif any(abs(x-b["x"])<.6*w and abs(y-b["y"])<.6*h for b in known):
            reason = "head"
        elif assign(visible, [box])[0] >= 0:
            reason = "body"
        elif any(near(box,b) for b in accepted):
            reason = "duplicate"
        else:
            accepted.append(box)
            reason = "extra"
        audit[identity] = reason
    return accepted, audit


def compare(name, baseline):
    path, _, _ = CASES[name]
    records = {r["frame_index"]:r for r in map(json.loads, baseline.read_text().splitlines())}
    samples = list(map(json.loads,(ROOT/(name+"-hht.jsonl")).read_text().splitlines()))
    previous = {}
    rows = []
    for s in samples:
        base = records[s["index"]]
        extra, audit = supplement(base, s, previous)
        previous = s["tracks"]
        rows.append(dict(frame=s["index"], baseline=base["people_count"], tracks=len(previous),
                         combined=base["people_count"]+len(extra), extra=extra, audit=audit))
    if len(rows) != 5:
        raise RuntimeError(f"Incomplete HeadHunter-T run for {name}")
    (ROOT/(name+"-merged.json")).write_text(json.dumps(rows,indent=2))
    print(name, len(rows)/sum(s["seconds"] for s in samples), rows[-1])
    cap = cv2.VideoCapture(str(path))
    cap.set(1,s["index"])
    ok, frame = cap.read()
    cap.release()
    for d in base["detections"]:
        x,y,r,b = map(round,d["bbox_xyxy"])
        cv2.rectangle(frame,(x,y),(r,b),(90,222,115),1)
    for k,box in s["tracks"].items():
        x,y,r,b = map(round,box)
        col = (255,45,240) if audit[k]=="extra" else (20,190,255)
        cv2.rectangle(frame,(x,y),(r,b),col,2)
        cv2.putText(frame,"T"+k,(x,max(y-3,12)),cv2.FONT_HERSHEY_SIMPLEX,.45,col,2)
    cv2.imwrite(str(ROOT/(name+"-merged.jpg")),frame)


if __name__ == "__main__":
    for name, (_, _, prefix) in CASES.items():
        if (ROOT/(name+"-hht.jsonl")).exists():
            compare(name,next((CV/"outputs").glob(prefix+"*/*/results.jsonl")))
