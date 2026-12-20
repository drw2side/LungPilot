"""Adapter: Ayşegül's lungloc (DINOv2 retrieval) behind the server's observe()/reset() interface.

Build the index first (see localization/README.md):
    cd sim && node scripts/render-album.mjs
    cd localization && ../.venv/bin/python -m lungloc.build_index ../sim/data/album_v0 data/index

The turn picker below is a simple stand-in for Ayşegül's best-turn picker (plan step 5):
for each look direction it takes the predicted next view of every candidate branch and
picks the direction whose predictions differ most (mean pairwise cosine distance).
"""
from __future__ import annotations

import io
import sys
from itertools import combinations
from pathlib import Path
from typing import Optional

from PIL import Image

from .protocol import Candidate, Estimate, Observation

ROOT = Path(__file__).resolve().parent.parent
INDEX_DIR = ROOT / "localization" / "data" / "index"
TOP_N = 3            # candidates shown and used by the turn picker

sys.path.insert(0, str(ROOT / "localization"))


def index_available(index_dir: Path = INDEX_DIR) -> bool:
    return (index_dir / "embeddings.npy").exists() and (index_dir / "viewpoints.json").exists()


class LunglocLocalizer:
    """Shared model and index; cheap per-page instances via .session()."""

    def __init__(self, index_dir: Path = INDEX_DIR) -> None:
        from lungloc import Localizer, ReferenceIndex
        from lungloc.encoder import DinoV2Encoder

        # Ayşegül's tuned cut-offs for album_v0 (validation seed 2); drop once aysegul/tune-thresholds is merged
        self.loc = Localizer(ReferenceIndex.load(index_dir), DinoV2Encoder(), min_margin=0.03, min_score=0.80)
        self.index = self.loc.index

    def reset(self) -> None:
        pass  # lungloc keeps no memory between frames

    def observe(self, obs: Observation) -> Estimate:
        if not obs.image_jpeg:
            return Estimate()
        image = Image.open(io.BytesIO(obs.image_jpeg)).convert("RGB")
        result = self.loc.observe(image)
        top = result.candidates[:TOP_N]
        est = Estimate(candidates=[Candidate(c.branch_id, round(c.score, 4)) for c in top],
                       uncertain=result.uncertain)
        if result.uncertain and len(top) > 1:
            est.proposed_turn, spread = self._pick_turn([c.viewpoint_id for c in top])
            if est.proposed_turn:
                est.reason = (f"{top[0].branch_id} and {top[1].branch_id} score {top[0].score:.3f} and "
                              f"{top[1].score:.3f}. Their predicted views differ most when looking "
                              f"{est.proposed_turn} (spread {spread:.3f}).")
        best = self.index.viewpoint(top[0].viewpoint_id) if top else None
        if best and best.position and best.direction:
            est.pose = {"position": best.position, "direction": best.direction}  # approximate
        return est

    def _pick_turn(self, viewpoint_ids: list[str]) -> tuple[Optional[str], float]:
        best_turn, best_spread = None, 0.0
        for action in ("left", "right", "up", "down"):
            preds = [p[1] for v in viewpoint_ids if (p := self.index.predict(v, action)) is not None]
            if len(preds) < 2:
                continue
            spread = sum(1 - float(a @ b) for a, b in combinations(preds, 2)) / (len(preds) * (len(preds) - 1) / 2)
            if spread > best_spread:
                best_turn, best_spread = action, spread
        return best_turn, best_spread
