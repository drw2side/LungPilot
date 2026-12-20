"""Reference index: one embedding per known viewpoint, plus where it is."""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from pathlib import Path

import numpy as np
from PIL import Image

from .encoder import Encoder, l2_normalize

ACTIONS = ("left", "right", "up", "down")


@dataclass(frozen=True)
class Viewpoint:
    """One reference picture. Fields follow the simulator's `views.jsonl`."""

    viewpoint_id: str  # `id` in views.jsonl
    branch_id: str  # b0 to b10
    branch: str = ""  # short code such as RUL
    s_mm: float | None = None  # distance into the branch along its centerline
    near_junction: bool = False  # at a split, where two branch names are almost one place
    facing: str = "forward"
    yaw_deg: float = 0.0
    pitch_deg: float = 0.0
    position: list[float] | None = None
    direction: list[float] | None = None
    up: list[float] | None = None  # camera up (patient's front at yaw/pitch 0); needed for guidance turns
    # action name -> viewpoint_id seen after that 15 degree look (`turns` in views.jsonl)
    neighbors: dict[str, str] = field(default_factory=dict)


class ReferenceIndex:
    def __init__(self, embeddings: np.ndarray, viewpoints: list[Viewpoint]):
        embeddings = l2_normalize(embeddings)
        if embeddings.ndim != 2 or len(embeddings) != len(viewpoints):
            raise ValueError("need one embedding row per viewpoint")
        self.embeddings = embeddings
        self.viewpoints = viewpoints
        self._row = {v.viewpoint_id: i for i, v in enumerate(viewpoints)}
        if len(self._row) != len(viewpoints):
            raise ValueError("duplicate viewpoint_id in index")
        for v in viewpoints:
            for action, target in v.neighbors.items():
                if action not in ACTIONS:
                    raise ValueError(f"{v.viewpoint_id}: unknown action {action!r}")
                if target not in self._row:
                    raise ValueError(f"{v.viewpoint_id}: neighbor {target!r} is not in the index")

    def __len__(self) -> int:
        return len(self.viewpoints)

    def viewpoint(self, viewpoint_id: str) -> Viewpoint:
        return self.viewpoints[self._row[viewpoint_id]]

    def embedding(self, viewpoint_id: str) -> np.ndarray:
        return self.embeddings[self._row[viewpoint_id]]

    def predict(self, viewpoint_id: str, action: str) -> tuple[str, np.ndarray] | None:
        """What would the camera see from this viewpoint after `action`?

        Returns (next_viewpoint_id, its embedding), or None if the reference
        map has no view for that turn.
        """
        if action not in ACTIONS:
            raise ValueError(f"unknown action {action!r}")
        target = self.viewpoint(viewpoint_id).neighbors.get(action)
        if target is None:
            return None
        return target, self.embedding(target)

    def save(self, directory: str | Path) -> None:
        directory = Path(directory)
        directory.mkdir(parents=True, exist_ok=True)
        np.save(directory / "embeddings.npy", self.embeddings)
        with open(directory / "viewpoints.json", "w") as f:
            json.dump([asdict(v) for v in self.viewpoints], f)

    @classmethod
    def load(cls, directory: str | Path) -> "ReferenceIndex":
        directory = Path(directory)
        with open(directory / "viewpoints.json") as f:
            viewpoints = [Viewpoint(**v) for v in json.load(f)]
        return cls(np.load(directory / "embeddings.npy"), viewpoints)


def views_file(album: str | Path) -> Path:
    """Resolve an album folder (or a views.jsonl path) to its views.jsonl."""
    path = Path(album)
    if path.is_dir():
        path = path / "views.jsonl"
    if path.name == "truth.jsonl":
        raise ValueError("truth.jsonl holds test answers and must not go into the index")
    if not path.exists():
        hint = " This folder is a test set (it has truth.jsonl)." if (path.parent / "truth.jsonl").exists() else ""
        raise FileNotFoundError(f"{path} not found.{hint}")
    return path


def read_views(album: str | Path) -> list[dict]:
    with open(views_file(album)) as f:
        return [json.loads(line) for line in f if line.strip()]


def build_index(album: str | Path, encoder: Encoder, batch_size: int = 32) -> ReferenceIndex:
    """Encode every picture of a simulator album (`sim/scripts/render-album.mjs`).

    `album` is the album folder or its views.jsonl. Image paths are relative
    to that file. Test sets (truth.jsonl) are refused.
    """
    path = views_file(album)
    rows = read_views(path)
    if not rows:
        raise ValueError(f"no views in {path}")

    chunks = []
    for start in range(0, len(rows), batch_size):
        images = []
        for row in rows[start : start + batch_size]:
            with Image.open(path.parent / row["image"]) as im:
                images.append(im.convert("RGB"))
        chunks.append(encoder.encode(images))

    viewpoints = [
        Viewpoint(
            viewpoint_id=r["id"],
            branch_id=r["branch_id"],
            branch=r.get("branch", ""),
            s_mm=r.get("s_mm"),
            near_junction=r.get("near_junction", False),
            facing=r.get("facing", "forward"),
            yaw_deg=r.get("yaw_deg", 0.0),
            pitch_deg=r.get("pitch_deg", 0.0),
            position=r.get("position"),
            direction=r.get("direction"),
            up=r.get("up"),
            neighbors=r.get("turns", {}),
        )
        for r in rows
    ]
    return ReferenceIndex(np.concatenate(chunks), viewpoints)
