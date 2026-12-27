import os
import subprocess


def test_services_are_healthy_and_backend_db_health(client):
    health = client.get("/health/db")
    assert health.status_code == 200
    result = subprocess.run(["docker", "compose", "ps", "--format", "json"], capture_output=True, text=True, check=True)
    assert '"State":"running"' in result.stdout
