import csv
import matplotlib.pyplot as plt

fps_rows = list(csv.DictReader(open("/tmp/sprint6-fps-1s.csv", newline="", encoding="utf-8-sig")))
fps = [int(row["frames_completed"]) for row in fps_rows]
x = list(range(1, len(fps) + 1))

plt.style.use("seaborn-v0_8-whitegrid")
fig, axes = plt.subplots(1, 2, figsize=(12, 4.8), constrained_layout=True)
ax = axes[0]
positions = [0, 1]
width = 0.34
ax.bar([p - width / 2 for p in positions], [5, 3], width, label="Manual reference", color="#4c78a8")
ax.bar([p + width / 2 for p in positions], [2, 1], width, label="CV retest", color="#f58518")
ax.set_xticks(positions, ["IN", "OUT"])
ax.set_ylabel("Crossings")
ax.set_title("AT-01 · One session · error 62.5% (target ≤10%)")
ax.legend(frameon=False, loc="upper right")

ax = axes[1]
ax.plot(x, fps, color="#2a9d8f", linewidth=1.5, label="Frames completed per second")
ax.axhline(5, color="#d62728", linestyle="--", linewidth=1.5, label="SRS threshold: 5 FPS")
ax.axhline(18, color="#264653", linestyle=":", linewidth=1.5, label="Median: 18 FPS")
ax.set_xlabel("Measured second after 60 s warm-up")
ax.set_ylabel("FPS")
ax.set_title("AT-03 · 60 one-second bins")
ax.set_xlim(1, 60)
ax.text(59.5, 26.6, "Median: 18 FPS", ha="right", va="top", color="#264653", fontsize=9, bbox={"facecolor": "white", "edgecolor": "none", "alpha": 0.75, "pad": 2})
ax.text(59.5, 5.3, "SRS threshold: 5 FPS", ha="right", va="bottom", color="#d62728", fontsize=9, bbox={"facecolor": "white", "edgecolor": "none", "alpha": 0.75, "pad": 2})

fig.suptitle("SEAT-97 Sprint 6 experimental evidence · 416 px · CPU")
fig.savefig("/tmp/sprint6-metrics.png", dpi=180, bbox_inches="tight")

