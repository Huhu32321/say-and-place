"""Symbolic references vs model-computed coordinates (grouped bars, min-max over runs as whiskers).
Run automatically by core/eval/run.ts as: python eval/plot.py OUT_DIR
"""
import csv
import os
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.ticker import PercentFormatter  # noqa: E402

out_dir = sys.argv[1]
rows = list(csv.DictReader(open(os.path.join(out_dir, "summary.csv"), newline="", encoding="utf8")))
by = {(r["condition"], r["metric"]): r for r in rows if r["mean"]}
GROUPS = [("step_ok", "Command done right\n(scene matches)"), ("count_ok", "Right objects,\nright number"),
          ("pos_ok", "Positions within\n0.6 m"), ("rot_ok", "Facing within\n30°"), ("chain_ok", "Whole 5-command\nsession right")]
CONDS = [("symbolic", "Model returns references, code places objects", "#257de0"),
         ("coords", "Model computes coordinates and angles itself", "#f47230")]

fig, ax = plt.subplots(figsize=(7.4, 3.8), dpi=150)
bw = 0.38
for j, (c, label, color) in enumerate(CONDS):
    xs, ys, lo, hi = [], [], [], []
    for i, (m, _) in enumerate(GROUPS):
        r = by.get((c, m))
        if not r:
            continue
        y = float(r["mean"])
        xs.append(i + (j - 0.5) * bw)
        ys.append(y)
        lo.append(y - float(r["min"]))
        hi.append(float(r["max"]) - y)
    ax.bar(xs, ys, bw * 0.94, color=color, label=label)
    ax.errorbar(xs, ys, yerr=[lo, hi], fmt="none", ecolor="#333", elinewidth=0.8, capsize=2)
    for x, y, h in zip(xs, ys, hi):
        ax.text(x, y + h + 0.02, f"{y:.0%}", ha="center", va="bottom", fontsize=7)
ax.set_xticks(range(len(GROUPS)), [g[1] for g in GROUPS], fontsize=7.5)
ax.set_ylim(0, 1.14)
ax.yaxis.set_major_formatter(PercentFormatter(1.0))
r0 = next(iter(by.values()))
ax.set_title(f"Who should do the geometry? ({r0['runs']} runs × {r0['cases']} sessions × 5 commands, deepseek-chat)", loc="left", fontsize=9)
ax.grid(axis="y", color="#e6e8eb")
ax.set_axisbelow(True)
ax.spines[["top", "right"]].set_visible(False)
ax.legend(fontsize=7.5, frameon=False, loc="upper left", bbox_to_anchor=(0, -0.2))
fig.tight_layout()
fig.savefig(os.path.join(out_dir, "geometry.png"))
print("wrote", os.path.join(out_dir, "geometry.png"))
