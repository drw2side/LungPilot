"""Fake localizer and guide, used until the real modules land.

Ayşegül's localization/ and Esra's guidance/ should expose classes with the
same methods, then server/main.py swaps them in.
"""
from __future__ import annotations

import math
import random
from typing import Optional

from .protocol import Candidate, Estimate, Observation

BRANCHES = ["Trachea", "RMB", "LMB", "RUL", "RB1", "RB2", "LUL", "LB1+2"]
TURNS = ["left", "right", "up", "down"]


class MockLocalizer:
    """Returns plausible-looking but made-up candidates. Ignores the image."""

    def __init__(self) -> None:
        self.reset()

    def reset(self) -> None:
        self.frames = 0

    def observe(self, obs: Observation) -> Estimate:
        self.frames += 1
        rng = random.Random(obs.seq // 10)  # stable for ~10 frames at a time
        picks = rng.sample(BRANCHES, 3)
        scores = sorted((round(rng.uniform(0.55, 0.9), 3) for _ in picks), reverse=True)
        uncertain = scores[0] - scores[1] < 0.05
        t = obs.seq / 20
        return Estimate(
            candidates=[Candidate(b, s) for b, s in zip(picks, scores)],
            uncertain=uncertain,
            proposed_turn=rng.choice(TURNS) if uncertain else None,
            pose={"position": [round(math.cos(t), 3), round(math.sin(t), 3), round(-t, 3)],
                  "direction": [0.0, 0.0, -1.0]},
        )


class MockGuide:
    """Turns an estimate into one step command. Holds guidance when unsure."""

    def next_step(self, est: Estimate) -> Optional[str]:
        if est.uncertain or not est.candidates:
            return None
        side = "right" if est.candidates[0].branch.startswith("R") else "left"
        return f"bend {side} 15°, advance 5 mm"


class Evaluator:
    """Keeps ground truth away from the localizer. Logs (estimate, truth) pairs."""

    def __init__(self) -> None:
        self.records: list[dict] = []

    def record(self, seq: int, est: Estimate, true_pose: Optional[dict]) -> None:
        self.records.append({"seq": seq,
                             "top": est.candidates[0].branch if est.candidates else None,
                             "uncertain": est.uncertain,
                             "true_pose": true_pose})
