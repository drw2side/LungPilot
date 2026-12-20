"""Synthetic CT targets ("fake nodules") for the CT target mode.

Each nodule sits NODULE_DEPTH_MM beyond a named segment opening, pointing away from the
airway, i.e. in the lung tissue past where that segment starts. Its exit point is the
nearest airway centerline point: where the scope stops and a needle would go through the wall.
These are made-up teaching targets, not patient data.
"""
from __future__ import annotations

import math

from .graph import AirwayGraph

NODULE_DEPTH_MM = 15.0
SPECS = [  # id, label, size in mm, segment it sits past
    ("rul_apical", "RUL apical nodule, 14 mm", 14, "RUL: Apical"),
    ("rll_superior", "RLL superior nodule, 11 mm", 11, "RLL: Superior"),
    ("lingula", "Lingula nodule, 9 mm", 9, "Lingula: Inferior"),
]


def _unit(v):
    n = math.sqrt(sum(x * x for x in v)) or 1e-9
    return [x / n for x in v]


def build_nodules(graph: AirwayGraph) -> list[dict]:
    segs = {s["name"]: (s["p"], b.id) for b in graph.routing.branches.values() for s in b.segments}
    centerline = [(bid, i, p) for bid, b in graph.branches.items() for i, p in enumerate(b["points"])]
    out = []
    for nid, label, size, seg in SPECS:
        if seg not in segs:
            continue
        sp, _ = segs[seg]
        near = min(centerline, key=lambda c: math.dist(c[2], sp))[2]
        outward = _unit([sp[i] - near[i] for i in range(3)])
        pos = [round(sp[i] + NODULE_DEPTH_MM * outward[i], 2) for i in range(3)]
        bid, idx, exit_p = min(centerline, key=lambda c: math.dist(c[2], pos))
        out.append({"id": nid, "label": label, "size_mm": size, "segment": seg, "position": pos,
                    "exit": {"branch": bid, "index": idx, "position": exit_p,
                             "wall_mm": round(math.dist(exit_p, pos), 1)}})
    return out
