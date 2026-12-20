"""Candidate retrieval: which branches look most like the current frame?"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .encoder import l2_normalize
from .index import ReferenceIndex

# Placeholders. Tune both on validation cases that are separate from the test
# starts before reporting any results.
DEFAULT_MIN_MARGIN = 0.05
DEFAULT_MIN_SCORE = 0.30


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


def retrieve(
    query: np.ndarray,
    index: ReferenceIndex,
    top_k: int = 5,
    min_margin: float = DEFAULT_MIN_MARGIN,
    min_score: float = DEFAULT_MIN_SCORE,
) -> Result:
    """Rank branches by their best-matching viewpoint.

    The result is flagged uncertain when the best match is weak, or when the
    runner-up branch scores nearly as well as the best one.
    """
    sims = index.embeddings @ l2_normalize(np.asarray(query).reshape(-1))

    best: dict[str, int] = {}
    for row in np.argsort(-sims):
        branch = index.viewpoints[row].branch_id
        if branch not in best:
            best[branch] = int(row)
            if len(best) == top_k:
                break

    candidates = [
        Candidate(branch, index.viewpoints[row].viewpoint_id, float(sims[row]))
        for branch, row in best.items()
    ]
    top = candidates[0].score
    margin = top - candidates[1].score if len(candidates) > 1 else top
    uncertain = top < min_score or (len(candidates) > 1 and margin < min_margin)
    return Result(candidates, float(margin), bool(uncertain))
