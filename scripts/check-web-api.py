"""Read-only HTTP smoke check through the web proxy; never sends OTP or writes data."""
import argparse
import json
import sys
import urllib.error
import urllib.request


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://localhost:3000")
    args = parser.parse_args()
    checks = [
        ("/api/v1/health", 200, "status"),
        ("/api/v1/rooms?limit=1", 200, "items"),
        ("/api/v1/occupancy/current?campus=CS1", 200, "current_count"),
        ("/api/v1/occupancy/rooms/status?campus=CS1", 200, "rooms"),
        ("/api/v1/dashboard/me", 401, "error"),
        ("/api/v1/auth/me/preferences", 401, "error"),
    ]
    failed = False
    for path, expected, field in checks:
        try:
            try:
                response = urllib.request.urlopen(args.base_url.rstrip("/") + path, timeout=10)
            except urllib.error.HTTPError as error:
                response = error
            with response:
                status = response.status
                payload = json.load(response)
                valid = status == expected and isinstance(payload, dict) and field in payload
                failed |= not valid
                print(f"{'PASS' if valid else 'FAIL'} {status} {path}")
        except (OSError, ValueError):
            failed = True
            print(f"FAIL connection or invalid JSON: {path}")
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
