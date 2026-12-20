"""Branch graph and routing for LungPilot (guidance, tasks 1 and 2).

Reads the labeled centerlines from BronchSim's ``airway.data.js`` and builds a
branch graph. A branch is an edge between two nodes (bifurcations, the tree
root at the top of the trachea, or the tip of a terminal branch). The airway
is a tree, so there is exactly one route between any two branches.

Standard library only. Run ``python airway_graph.py --help`` for the CLI.

Units and axes are copied from the source file and not changed. Distances are
in millimetres and +x is the patient's left, +y the back, +z the head (confirmed
by Egemen in QUESTIONS.md). BronchSim draws everything 1.2x larger on screen;
do not apply that factor to these numbers.

Source data: BronchSim by Andrea Jonas, Henry Guo and Chris Le Castillo,
CC BY 4.0 (https://github.com/andreajonas/bronchsimulator).
"""

from __future__ import annotations

import argparse
import heapq
import json
import math
import sys
from dataclasses import dataclass, field
from pathlib import Path

FORMAT_NAME = "lungpilot-airway-graph/0.1"

# Traversal directions along a branch. "down" goes from parent_node to
# child_node (toward the lungs); "up" goes the other way (toward the mouth).
DOWN = "down"
UP = "up"


def _polyline_length(points):
    return sum(math.dist(a, b) for a, b in zip(points, points[1:]))


@dataclass
class Branch:
    id: str
    name: str
    lobe: str
    parent_node: str
    child_node: str
    points: list  # [(x, y, z), ...] ordered parent_node -> child_node
    radii: list
    segments: list = field(default_factory=list)  # [{"name", "p": (x, y, z)}]
    parent_branch: str | None = None
    children: list = field(default_factory=list)

    @property
    def length(self):
        return _polyline_length(self.points)

    def other_node(self, node):
        if node == self.parent_node:
            return self.child_node
        if node == self.child_node:
            return self.parent_node
        raise ValueError(f"{node} is not an end of {self.id}")

    def direction_leaving(self, node):
        """Direction of travel when starting at ``node`` and crossing the branch."""
        if node == self.parent_node:
            return DOWN
        if node == self.child_node:
            return UP
        raise ValueError(f"{node} is not an end of {self.id}")


@dataclass
class Step:
    branch: str
    direction: str  # DOWN or UP
    name: str = ""  # branch name, e.g. "Left main bronchus"

    def __iter__(self):
        yield self.branch
        yield self.direction


@dataclass
class RoutePoint:
    xyz: tuple  # (x, y, z), source units
    radius: float
    branch: str
    direction: str  # DOWN or UP, the way this branch is travelled
    mm: float  # distance along the route from its first point (source units)


@dataclass
class Route:
    start: str
    goal: str
    steps: list  # [Step, ...], first is `start`, last is `goal`
    interior_length: float  # centerline length of branches strictly between start and goal
    hops: int  # number of branch-to-branch transitions

    graph: "AirwayGraph | None" = field(default=None, repr=False, compare=False)

    @property
    def branch_ids(self):
        return [s.branch for s in self.steps]

    @property
    def branch_names(self):
        return [s.name for s in self.steps]

    def polyline(self):
        """Centerline points along the route, in travel order.

        Returns a list of ``RoutePoint``. Every step contributes its whole
        branch (the start and goal branches are not trimmed, because the
        scope's position inside them is not known here). Points that repeat at
        a junction are kept once. ``mm`` is the distance from the first point.
        """
        out, total = [], 0.0
        for step in self.steps:
            br = self.graph.branches[step.branch]
            pts = list(zip(br.points, br.radii))
            if step.direction == UP:
                pts.reverse()
            for i, (p, r) in enumerate(pts):
                if out and i == 0 and out[-1].xyz == p:
                    continue  # shared junction point
                if out:
                    total += math.dist(out[-1].xyz, p)
                out.append(RoutePoint(p, r, step.branch, step.direction, total))
        return out

    def __str__(self):
        text = " -> ".join(f"{s.branch}({s.direction})" for s in self.steps)
        return f"{text}  [{self.hops} hops, {self.interior_length:.1f} between ends]"


class AirwayGraph:
    def __init__(self, branches, meta=None):
        self.branches = {b.id: b for b in branches}
        self.meta = meta or {}
        self._by_node = {}
        for b in branches:
            for n in (b.parent_node, b.child_node):
                self._by_node.setdefault(n, []).append(b.id)
        self._link_tree()
        self._check()

    # ---------- building ----------

    def _link_tree(self):
        by_child = {b.child_node: b for b in self.branches.values()}
        for b in self.branches.values():
            parent = by_child.get(b.parent_node)
            b.parent_branch = parent.id if parent else None
            b.children = []
        for b in self.branches.values():
            if b.parent_branch:
                self.branches[b.parent_branch].children.append(b.id)

    def _check(self):
        roots = [b.id for b in self.branches.values() if b.parent_branch is None]
        if len(roots) != 1:
            raise ValueError(f"expected one root branch, found {roots}")
        nodes = set(self._by_node)
        if len(self.branches) != len(nodes) - 1:
            raise ValueError("branches and nodes do not form a tree")
        seen, stack = set(), [roots[0]]
        while stack:
            bid = stack.pop()
            seen.add(bid)
            stack.extend(self.branches[bid].children)
        if seen != set(self.branches):
            raise ValueError(f"branches not reachable from root: {set(self.branches) - seen}")

    @classmethod
    def from_bronchsim(cls, path):
        """Parse BronchSim's ``airway.data.js`` (``window.AIRWAY_DATA = {...};``)."""
        text = Path(path).read_text(encoding="utf-8")
        start = text.index("AIRWAY_DATA")
        start = text.index("{", start)
        data, _ = json.JSONDecoder().raw_decode(text[start:])
        branches = []
        for raw in data["branches"]:
            branches.append(
                Branch(
                    id=raw["id"],
                    name=raw["name"],
                    lobe=raw["lobe"],
                    parent_node=raw["parentNode"],
                    child_node=raw["childNode"],
                    points=[tuple(p["p"]) for p in raw["points"]],
                    radii=[p["r"] for p in raw["points"]],
                    segments=[
                        {"name": s["name"], "p": tuple(s["p"])} for s in raw.get("segments", [])
                    ],
                )
            )
        return cls(branches, meta=data.get("meta", {}))

    @classmethod
    def from_json(cls, path):
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        if data.get("format") != FORMAT_NAME:
            raise ValueError(f"unknown format {data.get('format')!r}")
        branches = [
            Branch(
                id=b["id"],
                name=b["name"],
                lobe=b["lobe"],
                parent_node=b["parent_node"],
                child_node=b["child_node"],
                points=[tuple(p) for p in b["points"]],
                radii=b["radii"],
                segments=[{"name": s["name"], "p": tuple(s["p"])} for s in b["segments"]],
            )
            for b in data["branches"]
        ]
        return cls(branches, meta=data.get("source", {}))

    # ---------- export ----------

    def to_json_dict(self):
        def kind(node):
            incident = self._by_node[node]
            as_parent = [i for i in incident if self.branches[i].parent_node == node]
            as_child = [i for i in incident if self.branches[i].child_node == node]
            if not as_child:
                return "root"
            if not as_parent:
                return "leaf"
            return "bifurcation"

        return {
            "format": FORMAT_NAME,
            "units": "mm",
            "axes": "+x patient left, +y back, +z head (BronchSim airway.data.js, not re-oriented)",
            "source": {
                "file": "airway.data.js",
                "project": "BronchSim",
                "authors": "Andrea Jonas, Henry Guo, Chris Le Castillo",
                "license": "CC BY 4.0",
                "url": "https://github.com/andreajonas/bronchsimulator",
                "note": "Derived from the source; branch ids and names are BronchSim's own.",
            },
            "nodes": [{"id": n, "kind": kind(n)} for n in sorted(self._by_node, key=_natural)],
            "branches": [
                {
                    "id": b.id,
                    "name": b.name,
                    "lobe": b.lobe,
                    "parent_node": b.parent_node,
                    "child_node": b.child_node,
                    "parent_branch": b.parent_branch,
                    "children": b.children,
                    "length": round(b.length, 3),
                    "points": [list(p) for p in b.points],
                    "radii": b.radii,
                    "segments": [{"name": s["name"], "p": list(s["p"])} for s in b.segments],
                }
                for b in sorted(self.branches.values(), key=lambda b: _natural(b.id))
            ],
        }

    # ---------- routing ----------

    def route(self, start, goal, cost="length"):
        """Route from branch ``start`` to branch ``goal``.

        The route leaves ``start`` through the end that faces ``goal`` and
        enters ``goal`` through its nearer end. ``cost`` picks the metric used
        to choose among ends ("length" = centerline distance, "hops" = branch
        count). In a tree the branch sequence is the same either way.
        """
        if start not in self.branches or goal not in self.branches:
            raise KeyError(f"unknown branch: {start!r} or {goal!r}")
        if cost not in ("length", "hops"):
            raise ValueError("cost must be 'length' or 'hops'")
        if start == goal:
            return Route(start, goal, [Step(start, DOWN, a_name(self, start))], 0.0, 0, self)

        a, b = self.branches[start], self.branches[goal]
        best = None
        for exit_node in (a.parent_node, a.child_node):
            for entry_node in (b.parent_node, b.child_node):
                found = self._node_path(exit_node, entry_node, forbidden={start, goal}, cost=cost)
                if found is None:
                    continue
                key, interior = found
                if best is None or key < best[0]:
                    best = (key, exit_node, entry_node, interior)
        if best is None:
            raise ValueError(f"no route from {start} to {goal}")
        _, exit_node, entry_node, interior = best

        steps = [Step(start, a.direction_leaving(a.other_node(exit_node)), a.name)]
        node = exit_node
        for bid in interior:
            br = self.branches[bid]
            steps.append(Step(bid, br.direction_leaving(node), br.name))
            node = br.other_node(node)
        steps.append(Step(goal, b.direction_leaving(entry_node), b.name))
        length = sum(self.branches[i].length for i in interior)
        return Route(start, goal, steps, length, len(steps) - 1, self)

    def _node_path(self, src, dst, forbidden, cost):
        """Dijkstra over nodes; edges are branches. Returns (key, [branch ids]) or None."""
        weight = (lambda br: br.length) if cost == "length" else (lambda br: 1.0)
        heap = [(0.0, 0, src, [])]
        done = {}
        tie = 0
        while heap:
            d, _, node, path = heapq.heappop(heap)
            if node in done:
                continue
            done[node] = d
            if node == dst:
                length = sum(self.branches[i].length for i in path)
                return (d, length, len(path)), path
            for bid in self._by_node[node]:
                if bid in forbidden:
                    continue
                br = self.branches[bid]
                nxt = br.other_node(node)
                if nxt not in done:
                    tie += 1
                    heapq.heappush(heap, (d + weight(br), tie, nxt, path + [bid]))
        return None

    def nearest_unvisited(self, current, visited, cost="length"):
        """Closest branch not in ``visited`` (ties broken by hops, then id). None if all visited."""
        best = None
        for bid in self.branches:
            if bid == current or bid in visited:
                continue
            r = self.route(current, bid, cost=cost)
            key = (r.interior_length, r.hops) if cost == "length" else (r.hops, r.interior_length)
            key = key + (_natural(bid),)
            if best is None or key < best[0]:
                best = (key, r)
        return best[1] if best else None

    def branch_of_segment(self, segment_name):
        for b in self.branches.values():
            if any(s["name"] == segment_name for s in b.segments):
                return b.id
        raise KeyError(segment_name)

    def print_tree(self, file=sys.stdout):
        root = next(b for b in self.branches.values() if b.parent_branch is None)

        def walk(bid, depth):
            b = self.branches[bid]
            segs = f"  segments: {', '.join(s['name'] for s in b.segments)}" if b.segments else ""
            print(f"{'  ' * depth}{b.id}  {b.name}  ({b.length:.1f} long, "
                  f"{b.parent_node}->{b.child_node}){segs}", file=file)
            for c in sorted(b.children, key=_natural):
                walk(c, depth + 1)

        walk(root.id, 0)


def a_name(graph, branch_id):
    return graph.branches[branch_id].name


def _natural(text):
    digits = "".join(c for c in text if c.isdigit())
    return (text.rstrip("0123456789"), int(digits) if digits else 0)


def main(argv=None):
    here = Path(__file__).resolve().parent
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--source", default=str(here / "source" / "airway.data.js"))
    p.add_argument("--export", metavar="OUT.json", help="write the proposed graph JSON")
    p.add_argument("--route", nargs=2, metavar=("FROM", "TO"), help="print the route between branches")
    p.add_argument("--points", action="store_true", help="with --route, also print the centerline points")
    p.add_argument("--cost", choices=("length", "hops"), default="length")
    p.add_argument("--tree", action="store_true", help="print the branch tree")
    args = p.parse_args(argv)

    g = AirwayGraph.from_bronchsim(args.source)
    if args.tree:
        g.print_tree()
    if args.route:
        r = g.route(*args.route, cost=args.cost)
        print(r)
        print("names: " + " -> ".join(r.branch_names))
        if args.points:
            for pt in r.polyline():
                x, y, z = pt.xyz
                print(f"{pt.mm:7.1f} mm  {pt.branch:>3} {pt.direction:<4}  "
                      f"({x:8.2f}, {y:7.2f}, {z:7.2f})  r={pt.radius:.2f}")
    if args.export:
        Path(args.export).write_text(json.dumps(g.to_json_dict(), indent=1) + "\n", encoding="utf-8")
        print(f"wrote {args.export}")
    if not (args.tree or args.route or args.export):
        p.print_help()


if __name__ == "__main__":
    main()
