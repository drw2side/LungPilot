"""Candidate retrieval: which branches look most like the current frame?"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .encoder import l2_normalize
from .index import ReferenceIndex

# Chosen on validation starts (sim seed 2) for an index built from the FULL album
# (`render-album.mjs --name full --spacing 2 --max-turn 30 --grid --backward`).
# See README "Uncertainty cut-offs". They belong to that album: choose again with
# `python -m lungloc.evaluate --sweep` after building an index from another one.
#
# min_margin: at 0.02, 239 of 330 single-frame validation answers are confident and
# 1 of those is wrong. Lower lets wrong answers through (0.01: 8 wrong). Higher only
# drops correct answers (0.03: 150 confident, 0 wrong).
DEFAULT_MIN_MARGIN = 0.02
# min_score: a floor for pictures that are not an airway view at all. Validation
# starts scored 0.90 or more; black, white, noise and flat-color pictures 0.30 or less.
DEFAULT_MIN_SCORE = 0.80


@dataclass(frozen=True)
class Candidate:
    branch_id: str
    viewpoint_id: str  # best-matching reference viewpoint in that branch
    score: float  # cosine similarity, not a probability


@dataclass(frozen=True)
class Result:
    candidates: list[Candidate]  # best first, one per branch
    margin: float  # top score minus runner-up score
    uncertain: bool

    def to_dict(self) -> dict:
        return {
            "branches": [
                {"branch_id": c.branch_id, "viewpoint_id": c.viewpoint_id, "score": c.score}
                for c in self.candidates
            ],
            "margin": self.margin,
            "uncertain": self.uncertain,
        }


def rank_branches(scores: np.ndarray, branch_ids: list[str], top_k: int) -> list[tuple[int, float]]:
    """Best-scoring entry of each branch, best branch first, as (entry number, score)."""
    best: dict[str, int] = {}
    for i in np.argsort(-scores):
        if branch_ids[i] not in best:
            best[branch_ids[i]] = int(i)
            if len(best) == top_k:
                break
    return [(i, float(scores[i])) for i in best.values()]


def make_result(candidates: list[Candidate], min_margin: float, min_score: float) -> Result:
    """Flag the result uncertain when the best match is weak or the runner-up is close."""
    top = candidates[0].score
    margin = top - candidates[1].score if len(candidates) > 1 else top
    uncertain = top < min_score or (len(candidates) > 1 and margin < min_margin)
    return Result(candidates, float(margin), bool(uncertain))


def retrieve(
    query: np.ndarray,
    index: ReferenceIndex,
    top_k: int = 5,
    min_margin: float = DEFAULT_MIN_MARGIN,
    min_score: float = DEFAULT_MIN_SCORE,
) -> Result:
    """Rank branches by their best-matching viewpoint, from one frame."""
    sims = index.embeddings @ l2_normalize(np.asarray(query).reshape(-1))
    branch_ids = [v.branch_id for v in index.viewpoints]
    candidates = [
        Candidate(branch_ids[row], index.viewpoints[row].viewpoint_id, score)
        for row, score in rank_branches(sims, branch_ids, top_k)
    ]
    return make_result(candidates, min_margin, min_score)
