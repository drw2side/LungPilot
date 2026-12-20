"""Replay a recording through the localizer offline.

    .venv/bin/python -m server.replay recordings/20261220-120000

Prints one line per frame and a summary, and writes replay.jsonl next to the frames.
The true pose is only used for scoring.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from .graph import AirwayGraph
from .protocol import Observation


def replay(folder: Path) -> None:
    graph = AirwayGraph()
    from .main import make_localizer
    localizer = make_localizer()
    if hasattr(localizer, "session"):   # lungloc: model is shared, memory is per session
        localizer = localizer.session()
    confident = correct = total = 0
    with open(folder / "log.jsonl") as f, open(folder / "replay.jsonl", "w") as out:
        for line in f:
            row = json.loads(line)
            if row.get("event") == "lost":
                localizer.reset()
            obs = Observation(row["seq"], (folder / row["file"]).read_bytes(), row.get("last_action"))
            est = localizer.observe(obs)
            truth = graph.nearest_branch(row["true_pose"]["position"]) if row.get("true_pose") else None
            top = est.candidates[0].branch if est.candidates else None
            total += 1
            if not est.uncertain:
                confident += 1
                correct += top == truth
            out.write(json.dumps({"seq": obs.seq, "top": top, "uncertain": est.uncertain,
                                  "true_branch": truth}) + "\n")
            print(f"{obs.seq:6d}  action={obs.last_action or '-':16s} top={top or '-':8s} "
                  f"{'uncertain' if est.uncertain else 'confident':9s} truth={truth}")
    print(f"\n{total} frames, {confident} confident, {correct} of {confident} confident frames correct")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: python -m server.replay <recording folder>")
    replay(Path(sys.argv[1]))
