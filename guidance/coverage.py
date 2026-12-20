"""Coverage tracking for LungPilot (guidance, task 3).

Coverage is built ONLY from what the localizer reports: a best-guess branch,
a score and an uncertain flag. It never sees the simulator's true branch.
Ground truth is used only by ``grade``, which is for tests and evaluation.

Rules
- A branch becomes **visited** (confirmed) only when the localizer is confident.
- An uncertain step is recorded as **unknown**. If it names a guess, that branch
  is shown as **uncertain** (amber) unless it is already visited. It is never
  counted as a visit.
- The scope cannot teleport. A confident guess further away than the unknown
  steps since the last confirmed branch allow is a **jump**: it is flagged and
  not counted. Two confident readings in a row on the same new branch are
  accepted as a relocation (event ``jump_accepted``).
- ``reset_tracking()`` is for the "Lose tracking" button: the visit history is
  kept (it is needed for routing) but the position and jump check start over.
- Visits are counted per branch (a new visit starts when the confirmed branch
  changes), not as a share of the airway wall seen.
- Routing to an unvisited branch is only offered while the latest reading is
  confident.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from airway_graph import AirwayGraph

UNVISITED, UNCERTAIN, VISITED = "unvisited", "uncertain", "visited"
# Symbols so the map does not rely on colour alone (teal / amber / gray).
SYMBOLS = {VISITED: "✓", UNCERTAIN: "?", UNVISITED: "·"}


@dataclass
class Observation:
    guess: str | None  # best-guess branch id from the localizer, or None
    score: float | None = None  # similarity score; shown as a score, not a probability
    uncertain: bool = False  # the localizer's own flag


@dataclass
class Coverage:
    graph: AirwayGraph
    min_score: float | None = None  # optional extra bar for "confident"

    status: dict = field(init=False)
    visits: dict = field(init=False)
    events: list = field(init=False)
    anchor: str | None = field(init=False, default=None)  # last confirmed branch
    _unknown_since_anchor: int = field(init=False, default=0)
    _pending_jump: str | None = field(init=False, default=None)
    _last_confident: bool = field(init=False, default=False)

    def __post_init__(self):
        self.status = {b: UNVISITED for b in self.graph.branches}
        self.visits = {b: 0 for b in self.graph.branches}
        self.events = []

    # ---------- feeding observations ----------

    def update(self, obs: Observation):
        """Record one localizer output. Returns the event dict that was logged."""
        confident = (
            obs.guess is not None
            and not obs.uncertain
            and (self.min_score is None or (obs.score is not None and obs.score >= self.min_score))
        )
        if obs.guess is not None and obs.guess not in self.graph.branches:
            raise KeyError(f"unknown branch {obs.guess!r}")

        if not confident:
            self._unknown_since_anchor += 1
            self._last_confident = False
            if obs.guess and self.status[obs.guess] == UNVISITED:
                self.status[obs.guess] = UNCERTAIN
            return self._log("unknown", obs)

        if self.anchor is None:
            return self._confirm(obs, "confirmed")

        hops = 0 if obs.guess == self.anchor else self.graph.route(self.anchor, obs.guess).hops
        if hops <= 1 + self._unknown_since_anchor:
            return self._confirm(obs, "confirmed")
        if self._pending_jump == obs.guess:
            return self._confirm(obs, "jump_accepted")
        # Flag it: do not count it as a visit.
        self._pending_jump = obs.guess
        self._last_confident = False
        if self.status[obs.guess] == UNVISITED:
            self.status[obs.guess] = UNCERTAIN
        return self._log("jump_flagged", obs, hops=hops, from_branch=self.anchor)

    def _confirm(self, obs, kind):
        if obs.guess != self.anchor:
            self.visits[obs.guess] += 1
        self.status[obs.guess] = VISITED
        self.anchor = obs.guess
        self._unknown_since_anchor = 0
        self._pending_jump = None
        self._last_confident = True
        return self._log(kind, obs)

    def reset_tracking(self):
        """The 'Lose tracking' button: forget the position, keep the history."""
        self.anchor = None
        self._unknown_since_anchor = 0
        self._pending_jump = None
        self._last_confident = False
        self.events.append({"step": len(self.events) + 1, "kind": "tracking_lost"})

    def _log(self, kind, obs, **extra):
        ev = {"step": len(self.events) + 1, "kind": kind, "guess": obs.guess, "score": obs.score,
              "uncertain": obs.uncertain, **extra}
        self.events.append(ev)
        return ev

    # ---------- reading state ----------

    @property
    def visited(self):
        return {b for b, s in self.status.items() if s == VISITED}

    @property
    def flags(self):
        return [e for e in self.events if e["kind"] == "jump_flagged"]

    def suggest_next(self, cost="length"):
        """Route to the nearest unvisited branch, or None while the position is uncertain."""
        if self.anchor is None or not self._last_confident:
            return None
        return self.graph.nearest_unvisited(self.anchor, self.visited, cost=cost)

    def summary(self):
        n = len(self.graph.branches)
        unknown = sum(e["kind"] == "unknown" for e in self.events)
        observed = sum(e["kind"] != "tracking_lost" for e in self.events)
        return {
            "visited": len(self.visited), "branches": n,
            "uncertain": sum(s == UNCERTAIN for s in self.status.values()),
            "unvisited": sum(s == UNVISITED for s in self.status.values()),
            "unknown_steps": unknown, "observed_steps": observed,
            "jumps_flagged": len(self.flags),
        }

    # ---------- data for the map ----------

    def map_state(self):
        """Everything a map needs: status, symbol, fog of war, and two layouts.

        ``revealed`` is True for visited and uncertain branches. ``frontier`` marks
        unvisited branches that start where a visited branch ends (an opening the
        scope has passed). ``schematic`` is a tidy tree (``from``/``to`` in a
        0..1 box, root on top). ``anatomical`` is the real centerline seen from the
        front as [x, z] pairs (z is up in the source data).
        """
        layout = schematic_layout(self.graph)
        branches = []
        for b in sorted(self.graph.branches.values(), key=lambda b: _order(b.id)):
            st = self.status[b.id]
            parent_visited = b.parent_branch is not None and self.status[b.parent_branch] == VISITED
            branches.append({
                "id": b.id, "name": b.name, "status": st, "symbol": SYMBOLS[st],
                "revealed": st != UNVISITED,
                "frontier": st == UNVISITED and parent_visited,
                "visits": self.visits[b.id],
                "current": b.id == self.anchor,
                "schematic": layout[b.id],
                "anatomical": [[p[0], p[2]] for p in b.points],
                "segments": [s["name"] for s in b.segments],
            })
        return {"branches": branches, "current": self.anchor, "summary": self.summary(),
                "flags": self.flags}


def schematic_layout(graph: AirwayGraph):
    """Tree layout: x spreads the leaves evenly, y is the depth. Both in 0..1."""
    root = next(b for b in graph.branches.values() if b.parent_branch is None)
    leaves = []

    def order_leaves(bid):
        kids = sorted(graph.branches[bid].children, key=_order)
        if not kids:
            leaves.append(bid)
        for k in kids:
            order_leaves(k)

    order_leaves(root.id)
    x_of = {leaf: (i + 0.5) / len(leaves) for i, leaf in enumerate(leaves)}
    depth = {}

    def walk_depth(bid, d):
        depth[bid] = d
        for k in graph.branches[bid].children:
            walk_depth(k, d + 1)

    walk_depth(root.id, 0)
    levels = max(depth.values()) + 1

    def x_end(bid):
        kids = graph.branches[bid].children
        if not kids:
            return x_of[bid]
        return sum(x_end(k) for k in kids) / len(kids)

    out = {}
    for bid, d in depth.items():
        b = graph.branches[bid]
        parent_x = x_end(b.parent_branch) if b.parent_branch else x_end(bid)
        out[bid] = {"from": [round(parent_x, 4), round(d / levels, 4)],
                    "to": [round(x_end(bid), 4), round((d + 1) / levels, 4)]}
    return out


def _order(text):
    digits = "".join(c for c in text if c.isdigit())
    return int(digits) if digits else 0


def grade(events, truth):
    """EVALUATION ONLY. Compare coverage events with the true branch at each step.

    ``truth`` is the list of true branch ids, one per non-reset localizer
    reading, kept apart from Coverage. Returns counts with their denominators.
    """
    readings = [e for e in events if e["kind"] != "tracking_lost"]
    if len(readings) != len(truth):
        raise ValueError(f"{len(readings)} readings but {len(truth)} truth values")
    out = {"readings": len(readings), "confirmed_correct": 0, "confirmed_wrong": 0,
           "unknown_with_correct_guess": 0, "unknown_with_wrong_guess": 0,
           "unknown_no_guess": 0, "flagged_wrong": 0, "flagged_right": 0}
    for e, t in zip(readings, truth):
        right = e["guess"] == t
        if e["kind"] in ("confirmed", "jump_accepted"):
            out["confirmed_correct" if right else "confirmed_wrong"] += 1
        elif e["kind"] == "jump_flagged":
            out["flagged_right" if right else "flagged_wrong"] += 1
        elif e["guess"] is None:
            out["unknown_no_guess"] += 1
        else:
            out["unknown_with_correct_guess" if right else "unknown_with_wrong_guess"] += 1
    return out
