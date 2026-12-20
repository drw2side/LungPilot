"""Adapter: Ayşegül's lungloc (DINOv2 retrieval + tracking) behind the server's observe()/reset() interface.

Build the index first, from the full album (see localization/README.md):
    cd sim && node scripts/render-album.mjs --name full_v1 --spacing 2 --max-turn 30 --grid --backward
    cd localization && ../.venv/bin/python -m lungloc.build_index ../sim/data/full_v1 data/index

The model and index are loaded once (LunglocLocalizer). Each page or eval run gets its own
memory from .session(): lungloc's Tracker combines the views seen since reset() and picks
the next look. Sharing one memory between pages would mix their views.
"""
from __future__ import annotations

import io
import sys
from pathlib import Path

from PIL import Image

from .protocol import Candidate, Estimate, Observation

ROOT = Path(__file__).resolve().parent.parent
INDEX_DIR = ROOT / "localization" / "data" / "index"
TOP_N = 3            # candidates shown and used by the turn picker

sys.path.insert(0, str(ROOT / "localization"))


def index_available(index_dir: Path = INDEX_DIR) -> bool:
    return (index_dir / "embeddings.npy").exists() and (index_dir / "viewpoints.json").exists()


class LunglocLocalizer:
    """Shared model and index. Call .session() for each page or run."""

    def __init__(self, index_dir: Path = INDEX_DIR) -> None:
        from lungloc import Localizer, ReferenceIndex
        from lungloc.encoder import DinoV2Encoder

        self.loc = Localizer(ReferenceIndex.load(index_dir), DinoV2Encoder())
        self.index = self.loc.index

    def session(self) -> "LunglocSession":
        return LunglocSession(self.loc)


class LunglocSession:
    """One page's or run's localizer: observe(obs) -> Estimate and reset()."""

    def __init__(self, loc) -> None:
        from lungloc import Tracker

        self.index = loc.index
        self.tracker = Tracker(loc)

    def reset(self) -> None:
        self.tracker.reset()

    def observe(self, obs: Observation) -> Estimate:
        if not obs.image_jpeg:
            return Estimate()
        image = Image.open(io.BytesIO(obs.image_jpeg)).convert("RGB")
        result = self.tracker.observe(image, obs.last_action)   # combines the views since reset()
        top = result.candidates[:TOP_N]
        est = Estimate(candidates=[Candidate(c.branch_id, round(c.score, 4)) for c in top],
                       uncertain=result.uncertain)
        if result.uncertain and len(top) > 1:
            est.proposed_turn, spread = self.tracker.propose_look(TOP_N)
            if est.proposed_turn:
                est.reason = (f"{top[0].branch_id} and {top[1].branch_id} score {top[0].score:.3f} and "
                              f"{top[1].score:.3f} over {self.tracker.frames} view(s). Their predicted views "
                              f"differ most when looking {est.proposed_turn} (spread {spread:.3f}).")
        best = self.index.viewpoint(top[0].viewpoint_id) if top else None
        if best and best.position and best.direction:
            # approximate; "up" is required, or guidance would assume the head is up and turn the wrong way
            est.pose = {"position": best.position, "direction": best.direction, "up": best.up} if best.up else None
        return est
