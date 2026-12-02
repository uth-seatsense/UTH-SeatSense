"""Audit/apply the additive migrations required by the connected web UI.

Usage: backend/.venv/Scripts/python.exe scripts/upgrade-web-db.py [--apply]
Existing data is backed up using pg_dump before any migration is applied.
"""
import argparse
from datetime import datetime, timezone
from pathlib import Path
import subprocess
import sys

import psycopg

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = [
    ("counting_sessions", {"id", "room_id", "initial_count", "started_at", "started_by"},
     "06_counting_session.sql"),
    ("rooms", {"capacity_confirmed"}, "06_counting_session.sql"),
    ("check_ins", {"verified_by_user_id"}, "009_add_checkin_verifier.sql"),
    ("occupancy_records", {"observation_id", "over_capacity", "occupancy_level"},
     "013_count_event_to_occupancy.sql"),
    ("users", {"student_code", "notify_reminder", "notify_release"},
     "018_user_profile_preferences.sql"),
]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    config = {}
    for line in (ROOT / ".env").read_text(encoding="utf-8-sig").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            key, value = line.split("=", 1)
            config[key.strip()] = value.strip().strip('"').strip("'")
    with psycopg.connect(
        host="localhost", port=int(config.get("POSTGRES_PORT", "5432")),
        dbname=config["POSTGRES_DB"], user=config["POSTGRES_USER"],
        password=config["POSTGRES_PASSWORD"], autocommit=True,
        connect_timeout=10,
    ) as db:
        pending = []
        for table, required, filename in MIGRATIONS:
            columns = {row[0] for row in db.execute(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = 'public' AND table_name = %s", (table,)
            )}
            if not required <= columns and filename not in pending:
                pending.append(filename)
                print(f"Pending: {filename}")
        if not pending:
            print("Web schema is up to date.")
            return
        if not args.apply:
            print("Audit only. Pass --apply to back up and apply these migrations.")
            return
        directory = ROOT / ".local" / "db-backups"
        directory.mkdir(parents=True, exist_ok=True)
        backup = directory / f"before-web-{datetime.now(timezone.utc):%Y%m%dT%H%M%S%fZ}.dump"
        with backup.open("xb") as output:
            result = subprocess.run(
                ["docker", "compose", "exec", "-T", "db", "sh", "-c",
                 'exec pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"'],
                cwd=ROOT, stdout=output, stderr=subprocess.PIPE, timeout=120,
                check=False,
            )
        if result.returncode or backup.stat().st_size == 0:
            raise RuntimeError("Backup failed; no migrations were applied.")
        print(f"Backup: {backup.relative_to(ROOT)}")
        for filename in pending:
            sql = (ROOT / "database" / "init" / filename).read_text(encoding="utf-8-sig")
            db.execute(sql, prepare=False)
            print(f"Applied: {filename}")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # Driver exceptions can embed credentials or private database values.
        print(f"Upgrade failed ({type(error).__name__}). Check database/Docker access.", file=sys.stderr)
        sys.exit(1)
