"""Move tracking ("step counter"): keeps the pose going from the moves made since the last
confirmed position, so guidance does not stop where neighbouring branches look alike.

Uses only what the localizer may use: its own earlier pose estimates (rough or refined)
and the last action. Never the simulator's true pose.
Action meanings match sim/src/airway-sim.js: turns are 15° in the camera frame
(left = yaw toward -right, up = pitch toward up), advance/retreat move 5 mm along the view,
and the tip is kept inside the airway the same way the simulator does.
"""
from __future__ import annotations

import math
from typing import Optional

from .graph import AirwayGraph

TURN_DEG = 15.0
STEP_MM = 5.0
MAX_MOVES = 40  # moves without fresh picture evidence before we stop trusting the count


def _unit(v):
    n = math.sqrt(sum(x * x for x in v)) or 1e-9
    return [x / n for x in v]


def _cross(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def _comb(a, ka, b, kb):
    return [a[i] * ka + b[i] * kb for i in range(3)]


class MoveTracker:
    def __init__(self, graph: AirwayGraph) -> None:
        self.graph = graph
        # centerline balls, as in the simulator's keepInside
        self.balls = [(p, b["radius"] - min(1.0, b["radius"] * 0.4))
                      for b in graph.branches.values() for p in b["points"]]
        self.pose: Optional[dict] = None
        self.moves = 0

    def reset(self) -> None:
        self.pose, self.moves = None, 0

    def set(self, pose: Optional[dict]) -> None:
        """Fresh evidence from the picture (a confirmed rough pose or an exact refined pose)."""
        if pose and all(pose.get(k) for k in ("position", "direction", "up")):
            d = _unit(pose["direction"])
            up = _unit(_comb(pose["up"], 1, d, -sum(pose["up"][i] * d[i] for i in range(3))))
            self.pose = {"position": list(pose["position"]), "direction": d, "up": up}
            self.moves = 0

    @property
    def usable(self) -> bool:
        return self.pose is not None and self.moves <= MAX_MOVES

    def branch(self) -> Optional[str]:
        return self.graph.nearest_branch(self.pose["position"]) if self.pose else None

    def _keep_inside(self, p):
        best, gap = None, math.inf
        for c, room in self.balls:
            g = math.dist(c, p) - room
            if g < gap:
                gap, best = g, (c, room)
        if gap > 0:
            c, room = best
            v = _unit([p[i] - c[i] for i in range(3)])
            p = [c[i] + v[i] * room for i in range(3)]
        return p

    def apply(self, action: Optional[str]) -> None:
        if not self.pose or not action:
            return
        d, up = self.pose["direction"], self.pose["up"]
        right = _cross(d, up)
        c, s = math.cos(math.radians(TURN_DEG)), math.sin(math.radians(TURN_DEG))
        if action.startswith("turn_left"):
            d = _comb(d, c, right, -s)
        elif action.startswith("turn_right"):
            d = _comb(d, c, right, s)
        elif action.startswith("turn_up"):
            d, up = _comb(d, c, up, s), _comb(up, c, d, -s)
        elif action.startswith("turn_down"):
            d, up = _comb(d, c, up, -s), _comb(up, c, d, s)
        elif action.startswith(("advance", "retreat")):
            mm = STEP_MM if action.startswith("advance") else -STEP_MM
            p = self.pose["position"]
            n = int(math.ceil(abs(mm) / 0.25))
            for _ in range(n):
                p = self._keep_inside([p[i] + d[i] * mm / n for i in range(3)])
            self.pose["position"] = p
        self.pose["direction"], self.pose["up"] = _unit(d), _unit(up)
        self.moves += 1
