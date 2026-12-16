"""Local import for Modal tests. The image mounts this same CV module directly."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "cv/app/counting"))
try:
    from line_counter import LineConfig, LineCounter
finally:
    sys.path.pop(0)

__all__ = ["LineConfig", "LineCounter"]
