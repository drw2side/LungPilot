"""One connected page: localizer, guide, visits, target, fallback switch, recorder, trial log."""
from __future__ import annotations

import base64
from dataclasses import asdict
from typing import Optional

from .graph import AirwayGraph
from .mock import MockGuide, MockLocalizer
from .protocol import Estimate, Observation
from .recorder import Recorder
from .trials import TrialLog


def decode_image(image: str) -> bytes:
    if "," in image[:64]:  # strip a data-URL prefix
        image = image.split(",", 1)[1]
    return base64.b64decode(image) if image else b""


class Session:
    def __init__(self, graph: AirwayGraph) -> None:
        self.graph = graph
        self.localizer = MockLocalizer(list(graph.branches))  # swap for the real localizer
        self.guide = MockGuide()                              # swap for the real guide
        self.recorder = Recorder()
        self.trials = TrialLog()
        self.visited: set[str] = set()   # kept across Lose tracking, never given to the localizer
        self.target: Optional[str] = None
        self.fallback = False
        self.last_est = Estimate()
        self.last_true_pose: Optional[dict] = None
        self.pending_event: Optional[str] = None

    # ---- control messages ----
    def lost(self) -> dict:
        self.localizer.reset()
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
            route = self.guide.plan(self.graph, top, None, self.visited, self.target).route
        return {"type": "reveal", **result, "route": route}

    def set_target(self, branch: Optional[str]) -> None:
        self.target = branch if branch in self.graph.branches else None

    def set_record(self, on: bool) -> dict:
        if on:
            d = self.recorder.start()
            return {"type": "record_ok", "on": True, "dir": str(d)}
        self.recorder.stop()
        return {"type": "record_ok", "on": False}

    def reset(self) -> None:
        self.localizer.reset()
        self.visited.clear()
        self.target = None
        self.last_est = Estimate()

    # ---- frames ----
    def _true_branch(self, pose: Optional[dict]) -> Optional[str]:
        return self.graph.nearest_branch(pose["position"]) if pose else None

    def frame(self, msg: dict) -> dict:
        obs = Observation(seq=int(msg.get("seq", 0)), image_jpeg=decode_image(msg.get("image", "")),
                          last_action=msg.get("last_action"))
        true_pose = msg.get("true_pose")
        self.last_true_pose = true_pose
        self.recorder.write(obs, true_pose, self.pending_event)
        self.pending_event = None

        est = self.localizer.observe(obs)          # image + action only
        self.last_est = est
        true_branch = self._true_branch(true_pose)

        if self.fallback and true_pose:
            located, pose, source = true_branch, true_pose, "simulator"
        else:
            located = est.candidates[0].branch if (est.candidates and not est.uncertain) else None
            pose, source = est.pose, "localizer"

        if located:
            self.visited.add(located)
        top = est.candidates[0].branch if est.candidates else None
        self.trials.frame(obs.seq, obs.last_action, top, est.uncertain, true_branch, true_pose)

        route, step = [], None
        if located:  # hold the route and guidance while unsure
            g = self.guide.plan(self.graph, located, pose, self.visited, self.target)
            route, step = g.route, g.step

        return {
            "type": "estimate", "seq": obs.seq,
            "candidates": [asdict(c) for c in est.candidates],
            "uncertain": est.uncertain if source == "localizer" else False,
            "proposed_turn": est.proposed_turn if source == "localizer" else None,
            "reason": est.reason if source == "localizer" else None,
            "located": located, "pose_source": source,
            "route": route, "target": self.target,
            "step": asdict(step) if step else None,
            "guidance": step.text if step else None,
            "visited": sorted(self.visited),
            "recording": self.recorder.on,
        }

    def close(self) -> None:
        self.recorder.stop()
