"""Saves frames to recordings/<time>/ as numbered JPEGs plus log.jsonl."""
from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Optional

from .protocol import Observation

ROOT = Path(__file__).resolve().parent.parent / "recordings"


class Recorder:
    def __init__(self, root: Path = ROOT) -> None:
        self.root = root
        self.dir: Optional[Path] = None
        self._log = None
        self.count = 0

    @property
    def on(self) -> bool:
        return self.dir is not None

    def start(self) -> Path:
        self.stop()
        self.dir = self.root / time.strftime("%Y%m%d-%H%M%S")
        self.dir.mkdir(parents=True, exist_ok=True)
        self._log = open(self.dir / "log.jsonl", "a")
        self.count = 0
        return self.dir

    def stop(self) -> None:
        if self._log:
            self._log.close()
        self.dir, self._log = None, None

    def write(self, obs: Observation, true_pose: Optional[dict], event: Optional[str] = None) -> None:
        if not self.dir:
            return
        name = f"{self.count:06d}.jpg"
        (self.dir / name).write_bytes(obs.image_jpeg)
        self._log.write(json.dumps({"seq": obs.seq, "file": name, "t": time.time(),
                                    "last_action": obs.last_action, "event": event,
                                    "true_pose": true_pose}) + "\n")
        self._log.flush()
        self.count += 1
