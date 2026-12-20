"""Guidance (taken over from Esra, plan tasks 5 and 6): route plus one step command.

- Target mode: route to the branch clicked on the map.
- Coverage mode (no target): route to the nearest unvisited branch.
Routes come from Esra's guidance/airway_graph.py. The step is computed from the route's
centerline: find where the scope is on it, look LOOKAHEAD_MM further along, and turn the
bearing of that point into "bend <dir> <angle>°, then advance 5 mm".
"""
from __future__ import annotations

import math
from typing import Optional

from .graph import AirwayGraph
from .protocol import Guidance, Step

LOOKAHEAD_MM = 10.0
STEP_MM = 5


def _norm(v):
    n = math.sqrt(sum(x * x for x in v)) or 1e-9
    return [x / n for x in v]


def _cross(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def step_toward(pose: dict, point) -> Step:
    """Bearing of `point` in the camera frame -> one bend + advance command."""
    pos, fwd = pose["position"], _norm(pose["direction"])
    up = _norm(pose["up"])
    right = _norm(_cross(fwd, up))
    up = _cross(right, fwd)  # re-orthogonalise
    v = _norm([point[i] - pos[i] for i in range(3)])
    x = sum(v[i] * right[i] for i in range(3))
    y = sum(v[i] * up[i] for i in range(3))
    z = sum(v[i] * fwd[i] for i in range(3))
    if z < 0:
        return Step("back", 0, -STEP_MM, f"pull back {STEP_MM} mm")
    yaw, pitch = math.degrees(math.atan2(x, z)), math.degrees(math.atan2(y, z))
    if max(abs(yaw), abs(pitch)) < 7.5:
        return Step(None, 0, STEP_MM, f"advance {STEP_MM} mm")
    if abs(yaw) >= abs(pitch):
        turn, ang = ("right" if yaw > 0 else "left"), abs(yaw)
    else:
        turn, ang = ("up" if pitch > 0 else "down"), abs(pitch)
    ang = int(min(90, max(15, round(ang / 15) * 15)))
    return Step(turn, ang, STEP_MM, f"bend {turn} {ang}°, then advance {STEP_MM} mm")


class Guide:
    def plan(self, graph: AirwayGraph, branch: str, pose: Optional[dict],
             visited: set[str], target: Optional[str]) -> Guidance:
        g = graph.routing
        if target and target == branch:
            return Guidance(route=[branch], step=Step(None, 0, 0, f"at target {graph.code(branch)}"))
        route = g.route(branch, target) if target else g.nearest_unvisited(branch, visited)
        if route is None:
            return Guidance(route=[branch], step=Step(None, 0, 0, "all branches visited"))
        ids = route.branch_ids
        if pose is None or not all(pose.get(k) for k in ("position", "direction", "up")):  # no guessing the roll
            return Guidance(route=ids, step=None)
        line = route.polyline()
        pos = pose["position"]
        # where the scope is on the route: nearest centerline point within the current branch
        here = min((p for p in line if p.branch == branch), key=lambda p: math.dist(p.xyz, pos),
                   default=line[0])
        ahead = next((p for p in line if p.mm >= here.mm + LOOKAHEAD_MM), line[-1])
        return Guidance(route=ids, step=step_toward(pose, ahead.xyz))
