"""Makes the input for check-refine.mjs: test starts plus their best-matching album views.

Run from the repo root, after building localization/data/index from the full album:
    .venv/bin/python sim/scripts/make-refine-input.py 110
"""
import json
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "sim" / "data"
sys.path.insert(0, str(ROOT / "localization"))
from lungloc import Localizer, ReferenceIndex  # noqa: E402
from lungloc.encoder import DinoV2Encoder  # noqa: E402

count = int(sys.argv[1]) if len(sys.argv) > 1 else 110
views = {v["id"]: v for v in map(json.loads, open(DATA / "full_v1" / "views.jsonl"))}
localizer = Localizer(ReferenceIndex.load(ROOT / "localization" / "data" / "index"), DinoV2Encoder())
starts = [json.loads(line) for line in open(DATA / "val_v0" / "truth.jsonl")][:count]
with open(DATA / "refine_input.jsonl", "w") as out:
    for t in starts:
        path = DATA / "val_v0" / t["image"]
        found = localizer.observe(Image.open(path).convert("RGB")).candidates[:3]
        row = {k: t[k] for k in ("id", "position", "direction", "up", "branch_id", "near_junction")}
        row["image"] = str(path)
        row["candidates"] = [{"branch_id": c.branch_id, "score": c.score, "position": views[c.viewpoint_id]["position"],
                              "quaternion": views[c.viewpoint_id]["quaternion"]} for c in found]
        out.write(json.dumps(row) + "\n")
print(f"wrote {len(starts)} starts to {DATA / 'refine_input.jsonl'}")
