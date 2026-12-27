import hashlib
import hmac
import os
import time
from pathlib import Path

import psycopg
import pytest


PROJECT_ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = PROJECT_ROOT / ".env"


def _load_env_file() -> dict[str, str]:
    values: dict[str, str] = {}
    if not ENV_FILE.exists():
        return values
    for raw_line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip().strip('"').strip("'")
    return values


ENV_VALUES = _load_env_file()


def config_value(name: str, default: str | None = None) -> str:
    value = os.getenv(name)
    if value is not None:
        return value
    if name in ENV_VALUES:
        return ENV_VALUES[name]
    if default is None:
        raise RuntimeError(f"Missing required test configuration: {name}")
    return default


def get_test_otp(email: str, timeout_seconds: float = 10) -> str:
    """Read the latest real OTP challenge and recover its test-only 6-digit code."""
    configured_otp = os.getenv("E2E_TEST_OTP")
    if configured_otp:
        return configured_otp

    secret = config_value("OTP_HASH_SECRET")
    host = config_value("E2E_DATABASE_HOST", "localhost")
    port = int(config_value("E2E_DATABASE_PORT", "5432"))
    database = config_value("POSTGRES_DB", "seatsense")
    user = config_value("POSTGRES_USER", "seatsense")
    password = config_value("POSTGRES_PASSWORD", "seatsense")
    deadline = time.monotonic() + timeout_seconds

    while time.monotonic() < deadline:
        with psycopg.connect(
            host=host,
            port=port,
            dbname=database,
            user=user,
            password=password,
            connect_timeout=2,
        ) as connection:
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    SELECT otp_hash
                    FROM email_otp_challenges
                    WHERE lower(email) = lower(%s)
                      AND consumed_at IS NULL
                    ORDER BY created_at DESC
                    LIMIT 1
                    """,
                    (email,),
                )
                row = cursor.fetchone()
        if row:
            expected = row[0]
            for number in range(1_000_000):
                otp = f"{number:06d}"
                digest = hmac.new(
                    secret.encode("utf-8"),
                    f"{email.lower()}:{otp}".encode("utf-8"),
                    hashlib.sha256,
                ).hexdigest()
                if hmac.compare_digest(digest, expected):
                    return otp
            raise AssertionError("The latest OTP challenge did not contain a 6-digit code")
        time.sleep(0.2)

    raise AssertionError(f"No unconsumed OTP challenge found for {email}")


@pytest.fixture
def test_email() -> str:
    return os.getenv("E2E_TEST_EMAIL") or config_value(
        "DEV_TEST_LIBRARIAN_EMAIL",
        "student-e2e@ut.edu.vn",
    )


@pytest.fixture
def librarian_email() -> str:
    return os.getenv("E2E_LIBRARIAN_EMAIL", "librarian-test@ut.edu.vn")


@pytest.fixture
def backend_url() -> str:
    return os.getenv("E2E_BACKEND_URL", "http://localhost:8000").rstrip("/")


@pytest.fixture
def cv_api_key() -> str:
    return os.getenv("E2E_CV_API_KEY") or config_value("CV_API_KEY")


@pytest.fixture
def occupancy_room_id() -> int:
    return int(os.getenv("E2E_OCCUPANCY_ROOM_ID", "2"))


@pytest.fixture
def otp_getter():
    return get_test_otp


@pytest.fixture
def artifact_dir() -> Path:
    path = PROJECT_ROOT / "tests" / "e2e" / "artifacts"
    path.mkdir(parents=True, exist_ok=True)
    return path


@pytest.fixture
def browser_context_args(artifact_dir: Path):
    return {
        "viewport": {"width": 1440, "height": 900},
        "record_video_dir": str(artifact_dir),
    }


def pytest_configure(config) -> None:
    if getattr(config.option, "base_url", None) is None:
        config.option.base_url = os.getenv(
            "E2E_BASE_URL",
            "http://localhost:3000",
        )
