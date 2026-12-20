"""Combine the evidence of several looks from the same spot.

Every reference picture starts as one guess: "the camera is here, looking this
way". A look left, right, up or down does not move the camera, so each guess
knows what it should see next: the album picture of the same spot, turned the
same way. Each new frame is compared with that picture, and a guess's score is
the average similarity over all frames so far. A wrong spot that happened to
look right in one frame has to keep looking right in the next ones.
"""

from __future__ import annotations

from itertools import combinations

import numpy as np
from PIL import Image

from .index import ACTIONS
from .localizer import Localizer
from .retrieve import DEFAULT_MIN_MARGIN, DEFAULT_MIN_SCORE, Candidate, Result, make_result, rank_branches

# Simulator convention (sim/src/views.js): one look is 15 degrees, yaw + looks
# left, pitch + looks up.
LOOKS = {"left": (15, 0), "right": (-15, 0), "up": (0, 15), "down": (0, -15)}
assert tuple(LOOKS) == ACTIONS

# If the best single-frame match beats every leading guess's fit to the new
# frame by more than this, the camera was probably moved without a reset, and the
# tracker starts again from the new frame. On validation starts with the full
# album, 0.05 caught 90% of jumps to another branch and restarted needlessly
# after 4.5% of ordinary looks (a needless restart only costs the earlier views).
DEFAULT_RESTART_GAP = 0.05


def look_name(action: str | None) -> str | None:
    """'turn_left_15' or 'left' -> 'left'. Anything else -> None."""
    if action is None:
        return None
    name = action.removeprefix("turn_").removesuffix("_15")
    return name if name in LOOKS else None


class Tracker:
    """One per page or run. Holds the memory; the index and model are shared."""

    def __init__(
        self,
        localizer: Localizer,
        top_k: int = 5,
        min_margin: float = DEFAULT_MIN_MARGIN,
        min_score: float = DEFAULT_MIN_SCORE,
        restart_gap: float = DEFAULT_RESTART_GAP,
    ):
        self.localizer = localizer
        self.index = localizer.index
        self.top_k, self.min_margin, self.min_score, self.restart_gap = top_k, min_margin, min_score, restart_gap

        views = self.index.viewpoints
        self._branch_ids = [v.branch_id for v in views]
        self._yaw0 = np.array([v.yaw_deg for v in views], dtype=float)
        self._pitch0 = np.array([v.pitch_deg for v in views], dtype=float)
        for v in views:  # the album's links must agree with the look convention above
            for name, target in v.neighbors.items():
                t = self.index.viewpoint(target)
                if (t.yaw_deg - v.yaw_deg, t.pitch_deg - v.pitch_deg) != LOOKS[name]:
                    raise ValueError(f"{v.viewpoint_id}: '{name}' link does not match the 15 degree look convention")

        # Group the pictures by spot (branch, distance in, facing), so a guess
        # can find the picture nearest to any look direction at its own spot.
        spots: dict[tuple, int] = {}
        self._spot = np.array([spots.setdefault((v.branch_id, v.s_mm, v.facing), len(spots)) for v in views])
        width = int(np.bincount(self._spot).max())
        self._rows = np.zeros((len(spots), width), dtype=int)
        self._yaw = np.full((len(spots), width), np.inf)
        self._pitch = np.full((len(spots), width), np.inf)
        filled = np.zeros(len(spots), dtype=int)
        for row, spot in enumerate(self._spot):
            k = filled[spot]
            self._rows[spot, k], self._yaw[spot, k], self._pitch[spot, k] = row, self._yaw0[row], self._pitch0[row]
            filled[spot] += 1
        self.reset()

    def reset(self) -> None:
        """Forget everything. Call when the camera is relocated."""
        self._total: np.ndarray | None = None  # per guess: sum of similarities so far
        self.frames = 0
        self._turned = (0, 0)  # yaw, pitch turned since the first frame
        self._leaders: list[int] = []

    def _rows_after(self, turned: tuple[int, int]) -> np.ndarray:
        """For every guess, the album picture nearest to its look direction after `turned`."""
        yaw, pitch = self._yaw0 + turned[0], self._pitch0 + turned[1]
        off = np.abs(self._yaw[self._spot] - yaw[:, None]) + np.abs(self._pitch[self._spot] - pitch[:, None])
        return self._rows[self._spot, off.argmin(axis=1)]

    def _start(self, sims: np.ndarray) -> None:
        self._total, self.frames, self._turned = sims.copy(), 1, (0, 0)

    def observe(self, image: Image.Image | np.ndarray, last_action: str | None = None) -> Result:
        return self.update(self.localizer.embed(image), last_action)

    def update(self, embedding: np.ndarray, last_action: str | None = None) -> Result:
        """Add one frame. `last_action` is the action taken since the previous frame."""
        sims = self.index.embeddings @ np.asarray(embedding, dtype=np.float32).reshape(-1)
        look = look_name(last_action)
        if self._total is None or (last_action is not None and look is None):
            # First frame, or the camera moved (advance / retreat): the spot is
            # no longer the same, so earlier views say nothing about this one.
            self._start(sims)
        else:
            turned = self._turned
            if look:
                turned = (turned[0] + LOOKS[look][0], turned[1] + LOOKS[look][1])
            fit = sims[self._rows_after(turned)]
            if sims.max() - fit[self._leaders].max() > self.restart_gap:  # no leading guess fits
                self._start(sims)
            else:
                self._total += fit
                self.frames += 1
                self._turned = turned

        ranked = rank_branches(self._total / self.frames, self._branch_ids, self.top_k)
        self._leaders = [guess for guess, _ in ranked]
        now = self._rows_after(self._turned)
        candidates = [
            Candidate(self._branch_ids[guess], self.index.viewpoints[now[guess]].viewpoint_id, score)
            for guess, score in ranked
        ]
        return make_result(candidates, self.min_margin, self.min_score)

    def propose_look(self, top_n: int = 3) -> tuple[str | None, float]:
        """The look whose predicted views differ most between the leading branches.

        Returns (look, spread). Spread is the mean cosine distance between the
        predicted pictures. Looks that would show no new album picture for any
        leading guess are skipped. Returns (None, 0.0) when nothing helps.
        """
        leaders = self._leaders[:top_n]
        if len(leaders) < 2:
            return None, 0.0
        now = self._rows_after(self._turned)[leaders]
        best, best_spread = None, 0.0
        for name, (dyaw, dpitch) in LOOKS.items():
            rows = self._rows_after((self._turned[0] + dyaw, self._turned[1] + dpitch))[leaders]
            if (rows == now).all():
                continue
            predicted = self.index.embeddings[rows]
            spread = float(np.mean([1 - a @ b for a, b in combinations(predicted, 2)]))
            if spread > best_spread:
                best, best_spread = name, spread
        return best, best_spread
