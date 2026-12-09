"""Private YOLO inference on Modal. Frames are processed in memory, never saved."""
from pathlib import Path
import modal

ROOT = Path(__file__).resolve().parent
image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("libgl1", "libglib2.0-0")
    .pip_install("fastapi>=0.115,<1", "ultralytics==8.4.191", "torch==2.11.0", "torchvision==0.26.0", "opencv-python-headless>=4.10,<5")
    .pip_install("lap>=0.5.12,<1")
    .add_local_file(ROOT / "best.pt", "/models/best.pt")
    .add_local_file(ROOT / "webcam_api.py", "/opt/seatsense/webcam_api.py")
    .add_local_file(ROOT / "webcam_counter.py", "/opt/seatsense/webcam_counter.py")
)
app = modal.App("uth-seatsense-yolo", image=image)

@app.cls(cpu=2, memory=2048, min_containers=0, max_containers=1, scaledown_window=60,
         timeout=180, secrets=[modal.Secret.from_name("uth-seatsense-yolo")])
@modal.concurrent(max_inputs=2)
class Yolo:
    @modal.enter()
    def load(self):
        from ultralytics import YOLO
        self.model = YOLO("/models/best.pt")
        self.classes = [k for k, v in self.model.names.items() if v == "person"]
        if not self.classes:
            raise RuntimeError("Weights contain no person class")

    @modal.asgi_app()
    def api(self):
        import hmac
        import os
        import threading
        import cv2
        import numpy as np
        from fastapi import FastAPI, Request, HTTPException
        web = FastAPI(title="SeatSense YOLO", docs_url=None, redoc_url=None, openapi_url=None)
        lock = threading.Lock()

        @web.get("/health")
        def health():
            return {"status": "ok", "service": "yolo", "model_loaded": True}

        @web.post("/infer")
        async def infer(request: Request):
            key = os.environ.get("YOLO_API_KEY", "")
            if len(key) < 32:
                raise HTTPException(503, "Inference auth is not configured")
            if not hmac.compare_digest(request.headers.get("Authorization", ""), "Bearer " + key):
                raise HTTPException(401, "Unauthorized")
            if request.headers.get("content-type", "").split(";")[0] != "image/jpeg":
                raise HTTPException(415, "Send image/jpeg")
            body = bytearray()
            async for chunk in request.stream():
                body.extend(chunk)
                if len(body) > 2 * 1024 * 1024:
                    raise HTTPException(413, "Frame exceeds 2 MiB")
            frame = cv2.imdecode(np.frombuffer(body, np.uint8), cv2.IMREAD_COLOR)
            if frame is None or max(frame.shape[:2]) > 1920:
                raise HTTPException(422, "Invalid frame or dimension exceeds 1920")
            if not lock.acquire(blocking=False):
                raise HTTPException(429, "Model is busy")
            try:
                result = self.model.predict(frame, classes=self.classes, conf=0.1,
                    iou=0.7, imgsz=416, device="cpu", verbose=False, max_det=300)[0].boxes.cpu().numpy()
                return {"xyxy": result.xyxy.tolist(), "confidence": result.conf.tolist(),
                        "classes": result.cls.tolist(), "frame_width": frame.shape[1],
                        "frame_height": frame.shape[0]}
            finally:
                lock.release()
        import sys
        sys.path.insert(0, "/opt/seatsense")
        from webcam_api import install
        install(web, self.model, self.classes, lock)
        return web


@app.function(cpu=0.25, memory=256, min_containers=0, max_containers=1,
              scaledown_window=30, timeout=40,
              secrets=[modal.Secret.from_name("uth-seatsense-mail")])
@modal.asgi_app()
def mail_relay():
    import hmac
    import json
    import os
    import re
    import smtplib
    import ssl
    from email.message import EmailMessage
    from fastapi import FastAPI, Request, HTTPException, Response

    web = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    @web.post("/send-otp")
    async def send_otp(request: Request):
        key = os.environ.get("OTP_EMAIL_API_KEY", "")
        if len(key) < 32 or not hmac.compare_digest(request.headers.get("Authorization", ""), "Bearer " + key):
            raise HTTPException(401, "Unauthorized")
        body = bytearray()
        async for chunk in request.stream():
            body.extend(chunk)
            if len(body) > 1024:
                raise HTTPException(413, "Request too large")
        try:
            data = json.loads(body)
            email, otp, ttl = data["email"], data["otp"], data["ttl_minutes"]
            valid = (isinstance(email, str) and len(email) <= 254
                     and re.fullmatch(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@ut\.edu\.vn", email)
                     and isinstance(otp, str) and re.fullmatch(r"[0-9]{6}", otp)
                     and type(ttl) is int and 1 <= ttl <= 15)
            if not valid:
                raise ValueError
        except (ValueError, KeyError, TypeError):
            raise HTTPException(422, "Invalid OTP email request") from None
        message = EmailMessage()
        message["Subject"] = "M\u00e3 x\u00e1c minh UTH-SeatSense"
        message["From"] = os.environ["SMTP_FROM_EMAIL"]
        message["To"] = email
        message.set_content(
            f"M\u00e3 x\u00e1c minh UTH-SeatSense c\u1ee7a b\u1ea1n l\u00e0 {otp}. "
            f"M\u00e3 c\u00f3 hi\u1ec7u l\u1ef1c trong {ttl} ph\u00fat "
            f"v\u00e0 ch\u1ec9 d\u00f9ng m\u1ed9t l\u1ea7n. Kh\u00f4ng chia s\u1ebb m\u00e3 n\u00e0y."
        )
        message.add_alternative(f"""<!doctype html>
<html lang="vi"><body style="margin:0;background:#f2f5fb;font-family:Arial,Helvetica,sans-serif;color:#173654">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f2f5fb;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="520" cellspacing="0" cellpadding="0" style="width:100%;max-width:520px;background:#fff;border:1px solid #dce5ef;border-radius:16px;overflow:hidden">
<tr><td style="background:#17436f;padding:24px 28px;color:#fff"><span style="font-size:22px;font-weight:700">UTH-SeatSense</span><span style="font-size:13px;color:#d9e8f8"> &#183; H&#7895; tr&#7907; th&#432; vi&#7879;n</span></td></tr>
<tr><td style="padding:28px"><h1 style="margin:0 0 18px;font-size:22px;color:#173654">X&#225;c th&#7921;c email &#273;&#259;ng k&#253;</h1>
<p style="margin:0 0 16px;font-size:14px;line-height:1.6">Xin ch&#224;o,</p>
<p style="margin:0 0 22px;font-size:14px;line-height:1.7">Nh&#7853;p m&#227; d&#432;&#7899;i &#273;&#226;y v&#224;o trang x&#225;c th&#7921;c &#273;&#7875; ho&#224;n t&#7845;t &#273;&#259;ng k&#253; t&#224;i kho&#7843;n UTH-SeatSense:</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:22px 12px;background:#eef6fc;border:1px solid #d5e5f1;border-radius:12px;color:#1680bd;font-family:Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:9px">{otp}</td></tr></table>
<p style="margin:20px 0 12px;font-size:13px;line-height:1.7">M&#227; c&#243; hi&#7879;u l&#7921;c trong <strong>{ttl} ph&#250;t</strong> v&#224; ch&#7881; s&#7917; d&#7909;ng &#273;&#432;&#7907;c m&#7897;t l&#7847;n. Kh&#244;ng chia s&#7867; m&#227; n&#224;y v&#7899;i ng&#432;&#7901;i kh&#225;c.</p>
<p style="margin:0;font-size:12px;line-height:1.6;color:#78899a">N&#7871;u b&#7841;n kh&#244;ng y&#234;u c&#7847;u m&#227; &#273;&#259;ng nh&#7853;p UTH-SeatSense, h&#227;y b&#7887; qua email n&#224;y.</p></td></tr>
<tr><td style="border-top:1px solid #e8edf3;padding:18px;text-align:center;color:#8291a0;font-size:11px">Email t&#7921; &#273;&#7897;ng t&#7915; h&#7879; th&#7889;ng UTH-SeatSense.</td></tr>
</table></td></tr></table></body></html>""", subtype="html")
        try:
            with smtplib.SMTP(os.environ["SMTP_HOST"], int(os.environ.get("SMTP_PORT", "587")), timeout=10) as smtp:
                smtp.starttls(context=ssl.create_default_context())
                smtp.login(os.environ["SMTP_USERNAME"], os.environ["SMTP_PASSWORD"])
                if smtp.send_message(message):
                    raise HTTPException(503, "Mail delivery unavailable")
        except (OSError, smtplib.SMTPException):
            raise HTTPException(503, "Mail delivery unavailable") from None
        return Response(status_code=204)

    return web
