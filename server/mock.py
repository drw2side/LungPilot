"""Fake localizer and guide, used until the real modules land.

Ayşegül's localization/ and Esra's guidance/ should expose classes with the
same methods, then server/session.py swaps them in.
"""
from __future__ import annotations

import math
import random
from typing import Optional

from .graph import AirwayGraph
from .protocol import Candidate, Estimate, Guidance, Observation, Step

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


def _norm(v):
    n = math.sqrt(sum(x * x for x in v)) or 1e-9
    return [x / n for x in v]


def _cross(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def step_toward(pose: dict, point) -> Step:
    """Turn the camera-frame bearing of `point` into one bend + advance command."""
    pos = pose["position"]
    fwd = _norm(pose["direction"])
    up = _norm(pose.get("up") or [0, 1, 0])
    right = _norm(_cross(fwd, up))
    v = _norm([point[i] - pos[i] for i in range(3)])
    x, y, z = (sum(v[i] * right[i] for i in range(3)),
               sum(v[i] * up[i] for i in range(3)),
               sum(v[i] * fwd[i] for i in range(3)))
    if z < 0:  # the waypoint is behind the camera
        return Step("back", 0, -5, "pull back 5 mm")
    yaw, pitch = math.degrees(math.atan2(x, z)), math.degrees(math.atan2(y, z))
    if max(abs(yaw), abs(pitch)) < 7.5:
        return Step(None, 0, 5, "advance 5 mm")
    if abs(yaw) >= abs(pitch):
        turn, ang = ("right" if yaw > 0 else "left"), abs(yaw)
    else:
        turn, ang = ("up" if pitch > 0 else "down"), abs(pitch)
    ang = int(min(90, max(15, round(ang / 15) * 15)))
    return Step(turn, ang, 5, f"bend {turn} {ang}°, then advance 5 mm")


class MockGuide:
    """Routes to the target (or nearest unvisited branch) and gives one step command."""

    def plan(self, graph: AirwayGraph, branch: str, pose: Optional[dict],
             visited: set[str], target: Optional[str]) -> Guidance:
        goal = target if target and target != branch else graph.nearest_unvisited(branch, visited)
        if goal is None:
            return Guidance(route=[branch], step=None)
        route = graph.route(branch, goal)
        if pose is None or len(route) < 2:
            return Guidance(route=route, step=None)
        cur, nxt = graph.branches[branch], graph.branches[route[1]]
        if nxt.get("parent") == branch:      # going deeper: aim at the child's opening
            aim = nxt["points"][0] if math.dist(pose["position"], nxt["points"][0]) > 15.0 else nxt["points"][1]
        else:                                # going up: head back to this branch's start
            aim = cur["points"][0]
        return Guidance(route=route, step=step_toward(pose, aim))
