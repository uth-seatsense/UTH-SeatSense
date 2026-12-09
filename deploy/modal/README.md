# SeatSense on Modal

Place the SeatSense YOLO weights at `deploy/modal/best.pt`. Configure the
`uth-seatsense-yolo` Modal secret with `YOLO_API_KEY` and the
`uth-seatsense-mail` secret with `OTP_EMAIL_API_KEY`, `SMTP_HOST`, `SMTP_PORT`,
`SMTP_USERNAME`, `SMTP_PASSWORD` and `SMTP_FROM_EMAIL`.

Deploy with `modal deploy deploy/modal/modal_app.py`. On Render, set
`YOLO_API_URL` to the inference URL ending in `/infer` and `OTP_EMAIL_API_URL`
to the mail relay URL ending in `/send-otp`. Set the matching keys in the Render
environment. Keep credentials and model weights out of Git.

Cloudflare Pages includes `frontend/public/_worker.js` in the Vite build.
It proxies API requests to Render and serves the three room webcam URLs.
The backend requires room assignments by default. For a temporary public demo,
set `CV_WEBCAM_PUBLIC=true` and configure `CV_WEBCAM_PUBLIC_ACTOR_ID` with the ID
of a dedicated inactive account. An existing Supabase role rule is managed in
the database separately from this deployment.
