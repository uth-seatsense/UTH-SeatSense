"""Private YOLO inference on Modal. Frames are processed in memory, never saved."""
from pathlib import Path
import modal
import os

CV = Path(__file__).resolve().parent.parent.parent / "cv"
GPU = os.getenv("SEATSENSE_GPU") or None

ROOT = Path(__file__).resolve().parent
image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("libgl1", "libglib2.0-0")
    .pip_install("fastapi>=0.115,<1", "ultralytics==8.4.191", "torch==2.11.0", "torchvision==0.26.0", "opencv-python-headless>=4.10,<5")
    .pip_install("lap>=0.5.12,<1")
    .add_local_file(CV / "models/yolo26n-p2-fullbody.pt", "/models/body.pt")
    .add_local_file(CV / "models/head-local.pt", "/models/head.pt")
    .add_local_dir(CV / "app" / "counting", "/opt/seatsense/cv_counting", ignore=["**/__pycache__/**"])
    .add_local_dir(CV / "app" / "detection", "/opt/seatsense/cv_detection", ignore=["**/__pycache__/**"])
    .add_local_file(ROOT / "webcam_api.py", "/opt/seatsense/webcam_api.py")
    .add_local_file(ROOT.parent.parent / "backend/app/assets/uth-logo.png", "/opt/seatsense/uth-logo.png")
)
app = modal.App("uth-seatsense-yolo", image=image)

@app.cls(cpu=int(os.getenv("CV_CPU", "2")), memory=int(os.getenv("CV_RAM_MB", "2048")), gpu=GPU, min_containers=0, max_containers=1, scaledown_window=60,
         timeout=180, secrets=[modal.Secret.from_name("uth-seatsense-yolo")])
@modal.concurrent(max_inputs=3)
class Yolo:
    @modal.enter()
    def load(self):
        from ultralytics import YOLO
        import torch
        self.device = "cuda:0" if torch.cuda.is_available() else "cpu"
        self.model = YOLO("/models/body.pt").to(self.device)
        self.head = YOLO("/models/head.pt").to(self.device)
        if self.head.names != {0: "head"}:
            raise RuntimeError("Expected a single head class")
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
            return {"status": "ok", "service": "yolo", "model_loaded": True, "head_loaded": True, "device": self.device}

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
                    iou=0.7, imgsz=640, device=self.device, verbose=False, max_det=300)[0].boxes.cpu().numpy()
                return {"xyxy": result.xyxy.tolist(), "confidence": result.conf.tolist(),
                        "classes": result.cls.tolist(), "frame_width": frame.shape[1],
                        "frame_height": frame.shape[0]}
            finally:
                lock.release()
        import sys
        sys.path.insert(0, "/opt/seatsense")
        from webcam_api import install
        install(web, self.model, self.classes, lock, self.head, self.device)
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
    from html import escape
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
            display_name = data.get("display_name", email.partition("@")[0])
            valid = (isinstance(email, str) and len(email) <= 254
                     and re.fullmatch(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@ut\.edu\.vn", email)
                     and isinstance(otp, str) and re.fullmatch(r"[0-9]{6}", otp)
                     and isinstance(display_name, str) and 1 <= len(display_name) <= 100
                     and type(ttl) is int and 1 <= ttl <= 15)
            if not valid:
                raise ValueError
        except (ValueError, KeyError, TypeError):
            raise HTTPException(422, "Invalid OTP email request") from None
        display_name = escape(display_name.strip() or email.partition("@")[0])
        message = EmailMessage()
        message["Subject"] = "Mã xác minh email · UTH-SeatSense"
        message["From"] = os.environ["SMTP_FROM_EMAIL"]
        message["To"] = email
        message.set_content(
            f"Xin ch\u00e0o {display_name},\n\n"
            f"Mã xác minh UTH-SeatSense của bạn là {otp}. "
            f"Mã có hiệu lực trong {ttl} phút "
            "và chỉ dùng một lần. Không chia sẻ mã này."
        )
        message.add_alternative(f"""<!doctype html>
<html lang="vi"><body style="margin:0;background:#f4f8f7;font-family:Arial,Helvetica,sans-serif;color:#173b36">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f8f7;padding:36px 12px"><tr><td align="center">
<table role="presentation" width="520" cellspacing="0" cellpadding="0" style="width:100%;max-width:520px;background:#fff;border:1px solid #e0ebe8;border-radius:16px;overflow:hidden">
<tr><td align="center" style="padding:30px 28px 24px;background:#e9f6f3">
<table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 auto"><tr><td valign="middle" style="padding-right:18px"><img src="cid:uth-logo" width="210" alt="UTH University of Transport Hochiminh City" style="display:block;width:210px;max-width:100%;height:auto;border:0"></td><td valign="middle" style="border-left:1px solid #c6e2dc;padding-left:18px;text-align:left"><div style="font-family:Arial,Helvetica,sans-serif;font-size:22px;line-height:1.2;font-weight:700;letter-spacing:-.3px;color:#00796b;text-align:center">UTH-SeatSense</div><div style="margin-top:5px;font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:.6px;color:#5e7d78;text-align:center">TRUNG T&#194;M TH&#212;NG TIN TH&#431; VI&#7878;N</div></td></tr></table>
</td></tr>
<tr><td style="padding:0 32px"><div style="height:1px;background:#e8efed"></div></td></tr>
<tr><td style="padding:26px 32px 30px"><p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#425953">Xin chào {display_name},</p>
<p style="margin:0 0 22px;font-size:14px;line-height:1.7;color:#425953">Nhập mã bên dưới để hoàn tất xác thực tài khoản UTH-SeatSense:</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:22px 12px;background:#eff9f6;border:1px solid #cce9e2;border-radius:10px;color:#00796b;font-family:Arial,Helvetica,sans-serif;font-size:32px;font-weight:700;letter-spacing:9px">{otp}</td></tr></table>
<p style="margin:20px 0 12px;font-size:13px;line-height:1.7;color:#425953">Mã có hiệu lực trong <strong style="color:#173b36">{ttl} phút</strong> và chỉ sử dụng được một lần. Không chia sẻ mã này với người khác.</p>
<p style="margin:0;font-size:12px;line-height:1.65;color:#82918d">Nếu bạn không yêu cầu mã này, hãy bỏ qua email.</p></td></tr>
<tr><td style="border-top:1px solid #e8efed;padding:17px 20px;text-align:center;color:#82918d;font-size:11px">Email tự động từ hệ thống UTH-SeatSense</td></tr>
</table></td></tr></table></body></html>""", subtype="html")
        html_part = message.get_payload()[-1]
        with open("/opt/seatsense/uth-logo.png", "rb") as logo_file:
            html_part.add_related(
                logo_file.read(), maintype="image", subtype="png",
                cid="<uth-logo>", filename="uth-logo.png",
            )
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
