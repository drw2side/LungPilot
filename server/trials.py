"""Trial log: one record per Lose tracking -> Reveal cycle, appended to logs/trials.jsonl."""
from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Optional

ROOT = Path(__file__).resolve().parent.parent / "logs"


class TrialLog:
    def __init__(self, root: Path = ROOT) -> None:
        self.root = root
        self.current: Optional[dict] = None

    def start(self, pose_source: str) -> None:
        self.current = {"started": time.time(), "pose_source": pose_source,
                        "start_branch": None, "start_pose": None, "actions": [], "steps": []}

    def frame(self, seq: int, action: Optional[str], top: Optional[str], uncertain: bool,
              true_branch: Optional[str], true_pose: Optional[dict]) -> None:
        t = self.current
        if t is None:
            return
        if t["start_branch"] is None:
            t["start_branch"], t["start_pose"] = true_branch, true_pose
        if action:
            t["actions"].append(action)
            t["steps"].append({"seq": seq, "action": action, "top": top, "uncertain": uncertain})

    def finish(self, estimate: Optional[str], uncertain: bool, true_branch: Optional[str]) -> dict:
        outcome = "unresolved" if uncertain or estimate is None else (
            "correct" if estimate == true_branch else "wrong")
        result = {"true_branch": true_branch, "estimate": estimate, "uncertain": uncertain,
                  "outcome": outcome, "moves": len(self.current["actions"]) if self.current else 0}
        if self.current is not None:
            record = {**self.current, **result, "finished": time.time()}
            self.root.mkdir(parents=True, exist_ok=True)
            with open(self.root / "trials.jsonl", "a") as f:
                f.write(json.dumps(record) + "\n")
            self.current = None
        return result
