"""One connected page: localizer, coverage, guide, target, fallback switch, recorder, trial log."""
from __future__ import annotations

import base64
from dataclasses import asdict
from typing import Optional

import coverage as esra_cov  # guidance/coverage.py (on sys.path via server.graph)

from .graph import AirwayGraph
from .guide import Guide
from .protocol import Estimate, Observation
from .recorder import Recorder
from .tracker import MoveTracker
from .trials import TrialLog

CONFIRMED = {"confirmed", "jump_accepted"}
LOOKS = {"turn_left_15": "turn_right_15", "turn_right_15": "turn_left_15",
         "turn_up_15": "turn_down_15", "turn_down_15": "turn_up_15"}
CONFIRM_FRAMES = 8     # frames of "confirming position" before we distrust the counted pose
MAX_LOOKS = 3          # unanswered looks in a row before we stop suggesting more
WALL_SCORE = 0.80      # best match under Ayşegül's min_score: probably facing a wall


def decode_image(image: str) -> bytes:
    if "," in image[:64]:  # strip a data-URL prefix
        image = image.split(",", 1)[1]
    return base64.b64decode(image) if image else b""


class Session:
    def __init__(self, graph: AirwayGraph, localizer) -> None:
        self.graph = graph
        self.localizer = localizer
        self.guide = Guide()
        self.coverage = esra_cov.Coverage(graph.routing)  # built from localizer outputs only
        self.recorder = Recorder()
        self.trials = TrialLog()
        self.target: Optional[str] = None
        self.nodule: Optional[dict] = None  # CT target mode: the picked synthetic nodule
        self.fallback = False
        self.last_est = Estimate()
        self.last_true_pose: Optional[dict] = None
        self.pending_event: Optional[str] = None
        # Exact pose from Egemen's render-and-compare (sim/src/refine.js), run in the page from the
        # frame and our rough pose only. Valid until the camera moves again.
        self.refined: Optional[dict] = None
        self.last_move_seq = -1
        # Looks taken since the position was last confirmed, so we can say "turn back" and undo them
        # instead of suggesting looks forever (Egemen's report: it can end up facing a wall).
        self.looks: list[str] = []
        # Step counter: after a confirmed position, follow the moves while the picture is ambiguous.
        self.track = MoveTracker(graph)
        self.confirming = 0  # frames spent waiting for the exact match to confirm "reached"
        self.unwinding = False     # stuck once: keep undoing looks until back at the start view
        self.looks_spent = False   # looks did not help here: no more looks until the next advance/retreat
        self.stuck_wall = False    # why we got stuck: low match (a wall) or just the look limit

    # ---- control messages ----
    def lost(self) -> dict:
        self.localizer.reset()
        self.coverage.reset_tracking()  # keeps visit history, forgets position
        self.refined = None
        self.looks = []
        self.unwinding = self.looks_spent = False
        self.track.reset()
        self.last_est = Estimate()
        self.trials.start("simulator" if self.fallback else "localizer")
        self.pending_event = "lost"
        return {"type": "lost_ok"}

    def reveal(self) -> dict:
        true_branch = self._true_branch(self.last_true_pose)
        est = self.last_est
        top = est.candidates[0].branch if est.candidates else None
        result = self.trials.finish(top, est.uncertain, true_branch)
        route = []
        if result["outcome"] == "correct" and top:
            route = self.guide.plan(self.graph, top, None, self.coverage.visited, self.target,
                                    self.nodule).route
        return {"type": "reveal", **result, "route": route}

    def set_target(self, branch: Optional[str]) -> None:
        self.target = branch if branch in self.graph.branches else None

    def set_nodule(self, nodule: Optional[dict]) -> None:
        """CT target mode when a nodule is given, explore-all mode when None."""
        self.nodule = nodule
        self.target = None

    def set_record(self, on: bool) -> dict:
        if on:
            return {"type": "record_ok", "on": True, "dir": str(self.recorder.start())}
        self.recorder.stop()
        return {"type": "record_ok", "on": False}

    def set_refined(self, seq: int, pose: dict) -> None:
        if seq >= self.last_move_seq and all(pose.get(k) for k in ("position", "direction", "up")):
            self.refined = {k: pose[k] for k in ("position", "direction", "up")}
            self.track.set(self.refined)  # exact pose from the picture: restart the step counter

    def reset(self) -> None:
        self.refined = None
        self.localizer.reset()
        self.coverage = esra_cov.Coverage(self.graph.routing)
        self.target = None
        self.nodule = None
        self.looks, self.unwinding, self.looks_spent = [], False, False
        self.track.reset()
        self.last_est = Estimate()

    # ---- frames ----
    def _true_branch(self, pose: Optional[dict]) -> Optional[str]:
        return self.graph.nearest_branch(pose["position"]) if pose else None

    def map_state(self) -> dict:
        state = self.coverage.map_state()
        return {"current": state["current"], "summary": state["summary"],
                "branches": [{k: b[k] for k in ("id", "status", "symbol", "revealed", "frontier",
                                                "visits", "current", "schematic")}
                             for b in state["branches"]]}

    def frame(self, msg: dict) -> dict:
        obs = Observation(seq=int(msg.get("seq", 0)), image_jpeg=decode_image(msg.get("image", "")),
                          last_action=msg.get("last_action"))
        true_pose = msg.get("true_pose")
        self.last_true_pose = true_pose
        self.recorder.write(obs, true_pose, self.pending_event)
        self.pending_event = None

        if obs.last_action:
            self.refined, self.last_move_seq = None, obs.seq
            self.track.apply(obs.last_action)
            a = obs.last_action
            if a in LOOKS:
                if self.looks and LOOKS[self.looks[-1]] == a:
                    self.looks.pop()          # undid the last look
                else:
                    self.looks.append(a)
            else:
                self.looks = []               # advance / retreat starts a fresh view
                self.unwinding = self.looks_spent = False
        est = self.localizer.observe(obs)          # image + action only
        self.last_est = est
        true_branch = self._true_branch(true_pose)
        top = est.candidates[0] if est.candidates else None

        if self.fallback and true_pose:
            # fallback switch: the simulator pose stands in for the localizer
            ev = self.coverage.update(esra_cov.Observation(true_branch, 1.0, False))
            pose, source, uncertain = true_pose, "simulator", False
        elif est.uncertain and self.track.usable:
            # picture ambiguous, but we know where we were: follow the moves (no true pose used)
            tb = self.track.branch()
            ev = self.coverage.update(esra_cov.Observation(tb, None, False))
            pose, source, uncertain = dict(self.track.pose), "tracked", False
        else:
            ev = self.coverage.update(esra_cov.Observation(top.branch if top else None,
                                                          top.score if top else None, est.uncertain))
            pose, source, uncertain = est.pose, "localizer", est.uncertain
            if ev["kind"] in CONFIRMED and (self.track.pose is None
                                            or self.track.branch() != self.coverage.anchor):
                self.track.set(est.pose)  # start (or correct) the step counter from the picture
        located = self.coverage.anchor if ev["kind"] in CONFIRMED else None
        if located is None:
            self.refined = None
        else:
            self.looks = []
            self.unwinding = self.looks_spent = False
        mine = source == "localizer" and uncertain
        wall = top is not None and top.score < WALL_SCORE
        if mine and self.looks and not self.unwinding and (len(self.looks) >= MAX_LOOKS or wall):
            self.unwinding, self.stuck_wall = True, wall   # Egemen's loop report: once stuck, undo all looks
        if self.unwinding and not self.looks:
            self.unwinding, self.looks_spent = False, True
        stuck = mine and self.unwinding
        spent = mine and self.looks_spent and not stuck
        undo_turn = LOOKS[self.looks[-1]].split("_")[1] if stuck else None
        refined = source in ("localizer", "tracked") and located is not None and self.refined is not None
        if refined:
            pose = self.refined  # only steers guidance; the branch still comes from the localizer

        self.trials.frame(obs.seq, obs.last_action, top.branch if top else None, est.uncertain,
                          true_branch, true_pose)

        route, step, approach = [], None, None
        if located:  # hold the route and guidance while unsure
            g = self.guide.plan(self.graph, located, pose, self.coverage.visited, self.target,
                                self.nodule, exact=refined or source == "simulator")
            route, step, approach = g.route, g.step, g.approach
            self.confirming = self.confirming + 1 if approach and approach.get("confirming") else 0
            if self.confirming >= CONFIRM_FRAMES:
                # the exact match keeps failing, so the counted pose is probably off: drop it and let
                # the picture locate us afresh (the guidance then moves on from the new estimate)
                self.track.reset()
                self.refined, self.confirming = None, 0

        return {
            "type": "estimate", "seq": obs.seq,
            "candidates": [asdict(c) for c in est.candidates],
            "uncertain": uncertain,
            "proposed_turn": est.proposed_turn if source == "localizer" and not (stuck or spent) else None,
            "reason": (f"{'Facing a wall' if self.stuck_wall else 'Looks are not helping'}: "
                       f"look {undo_turn} to undo the last look ({len(self.looks)} to undo).") if stuck
                      else ("Looks did not settle it here. Steer toward an opening and advance 5 mm; "
                            "the new view usually does.") if spent
                      else (est.reason if source == "localizer" else None),
            "stuck": bool(stuck), "undo_turn": undo_turn,
            "stuck_reason": ("wall" if self.stuck_wall else "looks") if stuck else None,
            "looks_spent": bool(spent),
            "located": located, "pose_source": source, "coverage_event": ev["kind"],
            "rough_pose": (pose if source == "tracked" else est.pose) if source != "simulator" and located else None,
            "tracked_moves": self.track.moves if source == "tracked" else None,
            "pose_refined": refined,
            "route": route, "target": self.target,
            "mode": "ct_target" if self.nodule else "explore",
            "nodule": self.nodule["id"] if self.nodule else None,
            "approach": approach,
            "step": asdict(step) if step else None,
            "guidance": step.text if step else None,
            "visited": sorted(self.coverage.visited),
            "map": self.map_state(),
            "recording": self.recorder.on,
        }

    def close(self) -> None:
        self.recorder.stop()
