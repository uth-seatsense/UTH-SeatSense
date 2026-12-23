# SeatSense on Modal

Use the two verified weights from `start-cv.bat` in `cv/models/`:
`yolo26n-p2-fullbody.pt` and `head-local.pt`. Both are required. Run
`python -m pytest deploy/modal/test_webcam_api.py` with the CV and test dependencies
installed. The real model test skips when the weights are missing.

Configure the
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

## Rollout

1. Deploy Modal first. By default it requests 2 CPU cores, 2048 MiB and no GPU.
   Set CV_CPU, CV_RAM_MB or SEATSENSE_GPU (e.g. T4) in the deploy shell only
   after checking the budget. Verify both models in the health response.
2. Deploy the Render backend with APP_ENV=production. Keep one Modal container
   because trackers and fusion histories belong to individual sessions in RAM.
3. Build Pages with `npm ci` and `npm run build` under frontend. Pushing frontend
   changes to feat-deploy triggers the Pages workflow. Test each room before use.

The browser streams sampled JPEGs from either source. Signed browser video
uses a video-web- camera ID on the live webcam channel so the production
dashboard sees it. Archived uploads from offline CV Lab are separate.
Video with no baseline publishes visible people. An initial count enables
baseline + IN - OUT. Active streams replace the previous room session.
Public demo mode allows anyone with the room URL to change occupancy.
Keep it disabled for normal operation. Exports are held in browser memory.
