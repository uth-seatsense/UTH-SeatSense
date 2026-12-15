import json
import logging
import os
from functools import lru_cache
from pathlib import Path
from urllib.request import Request, urlopen

from dotenv import dotenv_values


logger = logging.getLogger(__name__)


@lru_cache(maxsize=1)
def video_backend() -> tuple[str, str]:
    if "BACKEND_URL" in os.environ:
        return os.environ["BACKEND_URL"].strip(), os.getenv("CV_API_KEY", "").strip()

    # Host CV cannot resolve the Docker service name. Only use the local published port.
    env = dotenv_values(Path(__file__).resolve().parents[3] / ".env", interpolate=False)
    if (env.get("APP_ENV") or "").lower() not in {"development", "local"}:
        return "", ""
    port = int(env.get("BACKEND_PORT") or 8000)
    key = env.get("CV_INGEST_API_KEY") or env.get("CV_API_KEY") or ""
    return f"http://127.0.0.1:{port}", key


def send_count_records(records: list[dict]) -> bool:
    backend_url, api_key = video_backend()
    if not backend_url:
        return False

    url = f"{backend_url.rstrip('/')}/api/v1/cv/count-records"
    allowed = {
        "schema_version", "session_id", "camera_id", "room_id", "source_type",
        "frame_index", "timestamp_ms", "recorded_at", "people_count",
        "tracked_count", "line_enabled", "in_count", "out_count",
        "initial_occupancy", "estimated_occupancy", "occupancy_underflow",
    }
    batch = [{k: v for k, v in record.items() if k in allowed} for record in records]
    body = json.dumps({"records": batch}).encode("utf-8")
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if api_key:
        headers["X-API-Key"] = api_key

    try:
        request = Request(url, data=body, headers=headers, method="POST")
        with urlopen(request, timeout=2) as response:
            return 200 <= response.status < 300
    except Exception as exc:
        logger.warning("Could not send CV count to Backend: %s", exc)
        return False
