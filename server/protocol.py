"""Shared message shapes between the page (app/) and the server.

Page -> server, one JSON message per frame:
    {"type": "frame",
     "seq": 12,                         # increasing frame counter
     "image": "<base64 JPEG>",          # clean RGB view, no HUD
     "last_action": "turn_right_15",    # relative command since last frame, or null
     "true_pose": {...}}                # simulator ground truth, evaluator ONLY

Server -> page, one JSON reply per frame:
    {"type": "estimate",
     "seq": 12,
     "candidates": [{"branch": "RB1", "score": 0.82}, ...],  # ranked, scores are similarities
     "uncertain": true,
     "proposed_turn": "right" | "left" | "up" | "down" | null,
     "guidance": "bend right 15°, advance 5 mm" | null,
     "pose": {"position": [x, y, z], "direction": [dx, dy, dz]} | null}

Rule: true_pose is passed to the evaluator and never to the localizer or guide.
"""
from __future__ import annotations

from dataclasses import dataclass, field, asdict
from typing import Optional


@dataclass
class Observation:
    seq: int
    image_jpeg: bytes
    last_action: Optional[str]


@dataclass
class Candidate:
    branch: str
    score: float


@dataclass
class Estimate:
    candidates: list[Candidate] = field(default_factory=list)
    uncertain: bool = True
    proposed_turn: Optional[str] = None
    pose: Optional[dict] = None


def estimate_message(seq: int, est: Estimate, guidance: Optional[str]) -> dict:
    return {
        "type": "estimate",
        "seq": seq,
        "candidates": [asdict(c) for c in est.candidates],
        "uncertain": est.uncertain,
        "proposed_turn": est.proposed_turn,
        "guidance": guidance,
        "pose": est.pose,
    }
