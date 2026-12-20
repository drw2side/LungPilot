"""Airway graph for the server and page.

Routing comes from Esra's guidance/airway_graph.py (the one routing implementation).
This module only adds what the server needs on top: the page's view of the graph
(id, short code, name, parent, radius, points) and nearest_branch() for the evaluator.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Optional, Sequence

ROOT = Path(__file__).resolve().parent.parent
GRAPH_PATH = ROOT / "guidance" / "airway_graph.json"
CODES_PATH = ROOT / "sim" / "airway_graph_mm.json"

sys.path.insert(0, str(ROOT / "guidance"))
import airway_graph as esra  # noqa: E402


def _seg_dist(p: Sequence[float], a: Sequence[float], b: Sequence[float]) -> float:
    ab = [b[i] - a[i] for i in range(3)]
    ap = [p[i] - a[i] for i in range(3)]
    den = sum(x * x for x in ab) or 1e-9
    t = max(0.0, min(1.0, sum(ap[i] * ab[i] for i in range(3)) / den))
    return math.dist(p, [a[i] + t * ab[i] for i in range(3)])


class AirwayGraph:
    def __init__(self, path: Path = GRAPH_PATH) -> None:
        self.routing = esra.AirwayGraph.from_json(path)   # Esra's graph: route(), nearest_unvisited()
        codes = {}
        if CODES_PATH.exists():
            codes = {b["id"]: b.get("code") for b in json.loads(CODES_PATH.read_text())["branches"]}
        src = json.loads(Path(path).read_text())
        branches = [{"id": b["id"], "code": codes.get(b["id"]) or b["id"], "name": b.get("name", b["id"]),
                     "parent": b.get("parent_branch"),
                     "radius": sum(b["radii"]) / len(b["radii"]),
                     "points": b["points"]} for b in src["branches"]]
        self.raw = {"units": src.get("units"), "branches": branches}  # served at /graph
        for b in branches:  # segment openings, for the explore-all checklist
            b["segments"] = [s["name"] for s in self.routing.branches[b["id"]].segments]
        self.branches = {b["id"]: b for b in branches}

    def code(self, bid: Optional[str]) -> str:
        return self.branches[bid]["code"] if bid in self.branches else str(bid)

    def nearest_branch(self, pos: Sequence[float]) -> Optional[str]:
        best, best_d = None, math.inf
        for bid, b in self.branches.items():
            pts = b["points"]
            for a, c in zip(pts, pts[1:]):
                d = _seg_dist(pos, a, c)
                if d < best_d:
                    best, best_d = bid, d
        return best
