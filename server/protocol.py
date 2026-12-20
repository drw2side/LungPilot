"""Shared message shapes between the page (app/) and the server, over one WebSocket at /ws.

Page -> server
  {"type": "frame", "seq": 12, "image": "<base64 JPEG>", "last_action": "turn_right_15" | null,
   "true_pose": {"position": [x,y,z], "direction": [..], "up": [..]}}   # evaluator ONLY
  {"type": "lost"}                  # Lose tracking: clear estimate and movement history, start a trial
  {"type": "reveal"}                # compare estimate with the true branch, end the trial
  {"type": "refined_pose", "seq": 12, "pose": {"position", "direction", "up"}}
                                    # exact pose from sim/src/refine.js, computed in the page from the
                                    # frame of `seq` and rough_pose only; used for guidance until the next move
  {"type": "set_target", "branch": "RUL" | null}
  {"type": "set_mode", "nodule": "rul_apical" | null}   # CT target mode / explore all (GET /nodules)
  {"type": "set_fallback", "on": true}   # use simulator pose instead of the localizer
  {"type": "record", "on": true}         # start / stop saving frames to recordings/
  {"type": "reset"}

Server -> page
  {"type": "estimate", "seq": 12,
   "candidates": [{"branch": "RB1", "score": 0.82}, ...],   # ranked similarity scores
   "uncertain": true, "proposed_turn": "right" | null, "reason": "..." | null,
   "stuck": false, "undo_turn": "left" | null,   # after 3 unanswered looks or a score < 0.80: turn back
   "located": "RMB" | null,                 # branch the system believes it is in (null when unsure)
   "pose_source": "localizer" | "simulator",
   "rough_pose": {"position", "direction", "up"} | null,   # best album view, sent for refinement
   "pose_refined": false,                    # guidance used the refined pose
   "route": ["RMB", "RUL"], "target": "RUL" | null,
   "mode": "explore" | "ct_target", "nodule": "rul_apical" | null,
   "approach": {"nodule", "label", "to_exit_mm", "to_nodule_mm", "angle_deg", "final", "reached"} | null,
   "step": {"turn": "right" | "left" | "up" | "down" | "back" | null, "angle": 30, "advance_mm": 5, "text": "..."} | null,
   "guidance": "bend right 30°, then advance 5 mm" | null,
   "visited": ["Trachea", "RMB"], "recording": false}
  {"type": "reveal", "true_branch": "RUL", "estimate": "RUL" | null, "uncertain": false,
   "outcome": "correct" | "wrong" | "unresolved", "moves": 2, "route": [...]}

Rule: true_pose goes to the evaluator, the recorder and the fallback switch, never to the localizer.
"""
from __future__ import annotations

from dataclasses import dataclass, field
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
    reason: Optional[str] = None
    pose: Optional[dict] = None


@dataclass
class Step:
    turn: Optional[str]
    angle: int
    advance_mm: int
    text: str


@dataclass
class Guidance:
    route: list[str]
    step: Optional[Step]
    approach: Optional[dict] = None   # CT target mode: distances, arrival, bearing to the nodule
