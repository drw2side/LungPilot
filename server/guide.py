"""Guidance (taken over from Esra, plan tasks 5 and 6): route plus one step command.

- Explore all (no target): route to the nearest unvisited branch.
- Branch target: route to the branch clicked on the map.
- CT target: route to the airway point nearest a nodule, then aim at the nodule through the wall.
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
ARRIVE_MM = 10.0        # within this of the exit point ...
ARRIVE_DEG = 30.0       # ... and facing the nodule within this angle = biopsy position reached
FINAL_APPROACH_MM = 15.0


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
        side = math.hypot(x, y)
        if side < 0.5:  # straight behind (within 30° of the back): pulling back follows the airway
            return Step("back", 0, -STEP_MM, f"pull back {STEP_MM} mm")
        # behind but off to one side, e.g. the tip is facing a wall: pulling back only pushes the tip
        # into the opposite wall (Kayra's report), so turn toward the opening first, without advancing
        turn = ("right" if x > 0 else "left") if abs(x) >= abs(y) else ("up" if y > 0 else "down")
        return Step(turn, 90, 0, f"bend {turn} 90° (the way on is behind you)")
    yaw, pitch = math.degrees(math.atan2(x, z)), math.degrees(math.atan2(y, z))
    if max(abs(yaw), abs(pitch)) < 7.5:
        return Step(None, 0, STEP_MM, f"advance {STEP_MM} mm")
    if abs(yaw) >= abs(pitch):
        turn, ang = ("right" if yaw > 0 else "left"), abs(yaw)
    else:
        turn, ang = ("up" if pitch > 0 else "down"), abs(pitch)
    ang = int(min(90, max(15, round(ang / 15) * 15)))
    return Step(turn, ang, STEP_MM, f"bend {turn} {ang}°, then advance {STEP_MM} mm")


def _angle_to(pose: dict, point) -> float:
    fwd = _norm(pose["direction"])
    v = _norm([point[i] - pose["position"][i] for i in range(3)])
    return math.degrees(math.acos(max(-1.0, min(1.0, sum(fwd[i] * v[i] for i in range(3))))))


class Guide:
    def plan(self, graph: AirwayGraph, branch: str, pose: Optional[dict],
             visited: set[str], target: Optional[str], nodule: Optional[dict] = None,
             exact: bool = True) -> Guidance:
        if nodule:
            return self.plan_nodule(graph, branch, pose, nodule, exact)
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

    def plan_nodule(self, graph: AirwayGraph, branch: str, pose: Optional[dict], nodule: dict,
                    exact: bool = True) -> Guidance:
        """Route to the nodule's exit point, then aim at the nodule through the wall.
        `exact`: the pose is confirmed by the picture (refined, or the simulator fallback). "Reached"
        is only said then; a counted or rough pose can be 10+ mm off (Egemen's report)."""
        exit_b, exit_p, nod = nodule["exit"]["branch"], nodule["exit"]["position"], nodule["position"]
        route = graph.routing.route(branch, exit_b)
        ids = route.branch_ids
        if pose is None or not all(pose.get(k) for k in ("position", "direction", "up")):
            return Guidance(route=ids, step=None)
        line = route.polyline()
        pos = pose["position"]
        here = min((p for p in line if p.branch == branch), key=lambda p: math.dist(p.xyz, pos), default=line[0])
        goal = min((p for p in line if p.branch == exit_b), key=lambda p: math.dist(p.xyz, exit_p), default=line[-1])
        to_exit = math.dist(pos, exit_p) if branch == exit_b else max(0.0, goal.mm - here.mm)
        angle = _angle_to(pose, nod)
        close = branch == exit_b and to_exit <= ARRIVE_MM and angle <= ARRIVE_DEG
        reached = close and exact
        final = branch == exit_b and to_exit <= FINAL_APPROACH_MM
        approach = {"nodule": nodule["id"], "label": nodule["label"], "to_exit_mm": round(to_exit, 1),
                    "to_nodule_mm": round(math.dist(pos, nod), 1), "angle_deg": round(angle),
                    "final": final, "reached": reached, "confirming": close and not exact}
        if reached:
            return Guidance(route=ids, step=Step(None, 0, 0, "Biopsy position reached"), approach=approach)
        if close:  # looks reached, but only on a counted or rough pose: let the exact match confirm it
            return Guidance(route=ids, step=Step(None, 0, 0, "hold still: confirming position"), approach=approach)
        if final and to_exit > ARRIVE_MM:
            return Guidance(route=ids, step=step_toward(pose, exit_p), approach=approach)
        if final:  # at the exit point: turn the tip toward the nodule behind the wall
            st = step_toward(pose, nod)
            text = "turn around toward the nodule" if st.turn == "back" else f"aim {st.turn} {st.angle}° at the nodule"
            return Guidance(route=ids, step=Step(st.turn, st.angle, 0, text), approach=approach)
        ahead = next((p for p in line if here.mm + LOOKAHEAD_MM <= p.mm <= goal.mm), goal)
        return Guidance(route=ids, step=step_toward(pose, ahead.xyz), approach=approach)
