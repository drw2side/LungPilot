"""Score labelled starts against an index:  python -m lungloc.evaluate INDEX_DIR STARTS_DIR [--sweep]

STARTS_DIR is a folder from `render-album.mjs --eval N` (images plus truth.jsonl).
The localizer only ever gets the pixels. truth.jsonl is read here, for scoring.
Use --sweep on validation starts to choose min_margin. Keep the test starts for
the final check, so the cut-off is not fitted to them.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from PIL import Image

from .localizer import Localizer
from .retrieve import DEFAULT_MIN_MARGIN, DEFAULT_MIN_SCORE


def score_starts(localizer: Localizer, starts_dir: str | Path) -> list[dict]:
    """One row per start: true branch, top branch, top score and margin."""
    starts_dir = Path(starts_dir)
    rows = []
    with open(starts_dir / "truth.jsonl") as f:
        for line in f:
            if not line.strip():
                continue
            truth = json.loads(line)
            with Image.open(starts_dir / truth["image"]) as im:
                result = localizer.observe(im.convert("RGB"))
            rows.append({
                "id": truth["id"],
                "true": truth["branch_id"],
                "near_junction": truth.get("near_junction", False),
                "top": result.candidates[0].branch_id,
                "score": result.candidates[0].score,
                "margin": result.margin,
            })
    return rows


def summarize(rows: list[dict], min_margin: float, min_score: float) -> dict:
    """Counts at one pair of cut-offs. A start is confident when it clears both."""
    confident = [r for r in rows if r["margin"] >= min_margin and r["score"] >= min_score]
    right = sum(r["top"] == r["true"] for r in rows)
    confident_right = sum(r["top"] == r["true"] for r in confident)
    return {
        "starts": len(rows),
        "top_right": right,
        "confident": len(confident),
        "confident_right": confident_right,
        "confident_wrong": len(confident) - confident_right,
        "uncertain": len(rows) - len(confident),
    }


def main() -> None:
    from .encoder import DinoV2Encoder
    from .index import ReferenceIndex

    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("index")
    parser.add_argument("starts")
    parser.add_argument("--min-margin", type=float, default=DEFAULT_MIN_MARGIN)
    parser.add_argument("--min-score", type=float, default=DEFAULT_MIN_SCORE)
    parser.add_argument("--sweep", action="store_true", help="also print the counts for a range of min_margin")
    args = parser.parse_args()

    rows = score_starts(Localizer(ReferenceIndex.load(args.index), DinoV2Encoder()), args.starts)
    s = summarize(rows, args.min_margin, args.min_score)
    junction = [r for r in rows if r["near_junction"]]
    print(f"starts: {s['starts']}")
    print(f"top branch right: {s['top_right']}/{s['starts']} "
          f"(near a split {sum(r['top'] == r['true'] for r in junction)}/{len(junction)})")
    print(f"lowest top score: {min(r['score'] for r in rows):.3f}")
    print(f"at min_margin {args.min_margin}, min_score {args.min_score}: "
          f"confident {s['confident']} (right {s['confident_right']}, wrong {s['confident_wrong']}), "
          f"uncertain {s['uncertain']}")
    if args.sweep:
        print("min_margin  confident  right  wrong")
        for m in (0.0, 0.005, 0.01, 0.015, 0.02, 0.025, 0.03, 0.035, 0.04, 0.05):
            t = summarize(rows, m, args.min_score)
            print(f"{m:10.3f}  {t['confident']:9d}  {t['confident_right']:5d}  {t['confident_wrong']:5d}")


if __name__ == "__main__":
    main()
