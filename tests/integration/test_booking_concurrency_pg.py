"""TC-07: PostgreSQL exclusion constraint permits exactly one overlapping booking."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import pytest


@pytest.mark.skip(reason="Requires five independent student JWTs; covered by SEAT-74 live SMTP fixture until Mailpit is added to compose.")
def test_five_concurrent_booking_requests_yield_one_201_and_four_409():
    """Reserved test specification retained to prevent a false claim without Mailpit."""
