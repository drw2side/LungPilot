"""Airway branch graph: nearest branch to a point, and shortest routes.

Reads Esra's agreed graph file guidance/airway_graph.json (BronchSim branch ids b0-b10)
and normalizes it to what the page needs: id, name, parent, radius, points.
The full routing (directions, lengths) lives in guidance/airway_graph.py.
"""
from __future__ import annotations

import json
import math
from collections import deque
from pathlib import Path
from typing import Optional, Sequence

GRAPH_PATH = Path(__file__).resolve().parent.parent / "guidance" / "airway_graph.json"

Vec = Sequence[float]


def _sub(a: Vec, b: Vec) -> list[float]:
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]


def _dot(a: Vec, b: Vec) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _seg_dist(p: Vec, a: Vec, b: Vec) -> float:
    ab, ap = _sub(b, a), _sub(p, a)
    t = max(0.0, min(1.0, _dot(ap, ab) / (_dot(ab, ab) or 1e-9)))
    c = [a[i] + t * ab[i] for i in range(3)]
    return math.dist(p, c)


class AirwayGraph:
    def __init__(self, path: Path = GRAPH_PATH) -> None:
        src = json.loads(Path(path).read_text())
        branches = [{"id": b["id"], "name": b.get("name", b["id"]),
                     "parent": b.get("parent_branch", b.get("parent")),
                     "radius": (sum(b["radii"]) / len(b["radii"])) if b.get("radii") else b.get("radius", 1.0),
                     "points": b["points"]} for b in src["branches"]]
        self.raw = {"units": src.get("units"), "branches": branches}  # served at /graph
        self.branches = {b["id"]: b for b in branches}
        self.adj: dict[str, set[str]] = {k: set() for k in self.branches}
        for b in branches:
            if b.get("parent"):
                self.adj[b["id"]].add(b["parent"])
                self.adj[b["parent"]].add(b["id"])

    def nearest_branch(self, pos: Vec) -> Optional[str]:
        best, best_d = None, math.inf
        for bid, b in self.branches.items():
            pts = b["points"]
            for a, c in zip(pts, pts[1:]):
                d = _seg_dist(pos, a, c)
                if d < best_d:
                    best, best_d = bid, d
        return best

    def route(self, start: str, goal: str) -> list[str]:
        """Shortest branch-to-branch path, inclusive of both ends."""
        prev: dict[str, Optional[str]] = {start: None}
        q = deque([start])
        while q:
            cur = q.popleft()
            if cur == goal:
                break
            for n in sorted(self.adj[cur]):
                if n not in prev:
                    prev[n] = cur
                    q.append(n)
        if goal not in prev:
            return []
        path, node = [], goal
        while node is not None:
            path.append(node)
            node = prev[node]
        return path[::-1]

    def nearest_unvisited(self, start: str, visited: set[str]) -> Optional[str]:
        seen, q = {start}, deque([start])
        while q:
            cur = q.popleft()
            if cur not in visited and cur != start:
                return cur
            for n in sorted(self.adj[cur]):
                if n not in seen:
                    seen.add(n)
                    q.append(n)
        return None
