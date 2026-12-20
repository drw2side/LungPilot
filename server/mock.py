"""Fake localizer, used when the DINOv2 index has not been built (or LUNGPILOT_LOCALIZER=mock)."""
from __future__ import annotations

import random
from .protocol import Candidate, Estimate, Observation

TURNS = ["left", "right", "up", "down"]


class MockLocalizer:
    """Made-up candidates. Ignores the image. Uncertain for the first 3 moves after a reset,
    then confident, so the Find me flow can be exercised."""

    def __init__(self, branch_ids: list[str]) -> None:
        self.branch_ids = branch_ids
        self.resets = 0
        self.reset()

    def reset(self) -> None:
        self.resets += 1
        self.moves = 0

    def observe(self, obs: Observation) -> Estimate:
        if obs.last_action:
            self.moves += 1
        rng = random.Random(self.resets * 100 + self.moves)
        picks = rng.sample(self.branch_ids, 3)
        uncertain = self.moves < 3
        top = round(rng.uniform(0.70, 0.80), 3) if uncertain else round(rng.uniform(0.85, 0.93), 3)
        gap = rng.uniform(0.005, 0.03) if uncertain else rng.uniform(0.10, 0.2)
        scores = [top, round(top - gap, 3), round(top - gap - rng.uniform(0.05, 0.1), 3)]
        turn = rng.choice(TURNS) if uncertain else None
        return Estimate(
            candidates=[Candidate(b, s) for b, s in zip(picks, scores)],
            uncertain=uncertain,
            proposed_turn=turn,
            reason=(f"{picks[0]} and {picks[1]} look alike straight ahead. "
                    f"Their predicted views differ most when looking {turn}. (mock)") if turn else None,
            pose=None,  # the mock cannot estimate a pose
        )
