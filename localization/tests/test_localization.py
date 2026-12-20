"""Tests on made-up frames with a tiny stand-in encoder (no model download).

The fake airway has three branches. A and B are look-alikes: identical when
looking straight ahead, different only after turning right. C is distinct.
"""

import json

import numpy as np
import pytest
from PIL import Image

from lungloc import Localizer, ReferenceIndex, build_index
from lungloc.encoder import l2_normalize


class TinyEncoder:
    """Shrinks each frame to 8x8 gray pixels. Similar frames get similar rows."""

    def encode(self, images):
        rows = []
        for im in images:
            x = np.asarray(im.convert("L").resize((8, 8), Image.Resampling.BILINEAR), dtype=np.float32)
            rows.append((x - x.mean()).ravel())
        return l2_normalize(np.stack(rows))


def pattern(seed):
    rng = np.random.default_rng(seed)
    small = rng.integers(0, 256, size=(8, 8, 3), dtype=np.uint8)
    return np.kron(small, np.ones((8, 8, 1), dtype=np.uint8))


# (branch, view) -> pattern seed. A and B share the "ahead" and "left" views.
SCENES = {
    ("A", "ahead"): 1, ("A", "left"): 2, ("A", "right"): 3,
    ("B", "ahead"): 1, ("B", "left"): 2, ("B", "right"): 4,
    ("C", "ahead"): 5, ("C", "left"): 6, ("C", "right"): 7,
}


def view(branch, name, **extra):
    """One views.jsonl line, shaped like sim/scripts/render-album.mjs writes it."""
    return {"image": f"images/{name}.jpg", "id": name, "branch": f"code{branch}", "branch_id": branch,
            "s_mm": 4, "near_junction": False, "facing": "forward", "yaw_deg": 0, "pitch_deg": 0,
            "position": [1.0, 2.0, 3.0], "direction": [0.0, 0.0, -1.0], "quaternion": [0, 0, 0, 1],
            "turns": {}, **extra}


@pytest.fixture
def album(tmp_path):
    (tmp_path / "images").mkdir()
    rows = []
    for (branch, look), seed in SCENES.items():
        name = f"{branch}_{look}"
        Image.fromarray(pattern(seed)).save(tmp_path / "images" / f"{name}.jpg", quality=95)
        turns = {"left": f"{branch}_left", "right": f"{branch}_right"} if look == "ahead" else {}
        rows.append(view(branch, name, turns=turns, near_junction=(branch == "C")))
    (tmp_path / "views.jsonl").write_text("\n".join(json.dumps(r) for r in rows) + "\n")
    return tmp_path


@pytest.fixture
def index(album):
    return build_index(album, TinyEncoder(), batch_size=4)


def noisy(seed):
    rng = np.random.default_rng(1000 + seed)
    frame = pattern(seed).astype(np.int16) + rng.integers(-10, 11, size=(64, 64, 3))
    return np.clip(frame, 0, 255).astype(np.uint8)


def test_album_fields_are_read(index, album):
    assert len(index) == 9
    v = index.viewpoint("C_ahead")
    assert (v.branch_id, v.branch, v.s_mm, v.near_junction) == ("C", "codeC", 4, True)
    assert v.position == [1.0, 2.0, 3.0] and v.direction == [0.0, 0.0, -1.0]
    assert v.neighbors == {"left": "C_left", "right": "C_right"}
    # The views.jsonl path works as well as the folder.
    assert len(build_index(album / "views.jsonl", TinyEncoder())) == 9


def test_test_sets_are_refused(album, tmp_path):
    (album / "views.jsonl").rename(album / "truth.jsonl")
    with pytest.raises(ValueError):
        build_index(album / "truth.jsonl", TinyEncoder())
    with pytest.raises(FileNotFoundError, match="test set"):
        build_index(album, TinyEncoder())


def test_save_and_load_round_trip(index, tmp_path):
    index.save(tmp_path / "idx")
    loaded = ReferenceIndex.load(tmp_path / "idx")
    assert loaded.viewpoints == index.viewpoints
    np.testing.assert_allclose(loaded.embeddings, index.embeddings, atol=1e-6)


def test_distinct_branch_is_found_with_confidence(index):
    result = Localizer(index, TinyEncoder()).observe(noisy(5))
    assert result.candidates[0].branch_id == "C"
    assert result.candidates[0].viewpoint_id == "C_ahead"
    assert not result.uncertain


def test_lookalike_branches_are_flagged_uncertain(index):
    result = Localizer(index, TinyEncoder()).observe(noisy(1))
    assert {c.branch_id for c in result.candidates[:2]} == {"A", "B"}
    assert result.uncertain
    assert result.margin < 0.05


def test_weak_match_is_flagged_uncertain(index):
    result = Localizer(index, TinyEncoder(), min_score=0.9).observe(pattern(1234))
    assert result.uncertain


def test_one_candidate_per_branch_and_top_k(index):
    result = Localizer(index, TinyEncoder(), top_k=2).observe(noisy(5))
    assert len(result.candidates) == 2
    assert len({c.branch_id for c in result.candidates}) == 2
    scores = [c.score for c in result.candidates]
    assert scores == sorted(scores, reverse=True)


def test_predicted_views_separate_the_lookalikes(index):
    # Turning left looks the same in A and B; turning right does not.
    left_a, left_b = index.predict("A_ahead", "left")[1], index.predict("B_ahead", "left")[1]
    right_a, right_b = index.predict("A_ahead", "right")[1], index.predict("B_ahead", "right")[1]
    assert left_a @ left_b > 0.99
    assert right_a @ right_b < 0.9
    assert index.predict("A_ahead", "up") is None
    with pytest.raises(ValueError):
        index.predict("A_ahead", "forward")


def test_turning_right_resolves_the_ambiguity(index):
    result = Localizer(index, TinyEncoder()).observe(noisy(4))
    assert result.candidates[0].branch_id == "B"
    assert not result.uncertain


def test_paths_are_refused(index, album):
    localizer = Localizer(index, TinyEncoder())
    with pytest.raises(TypeError):
        localizer.observe(str(album / "images" / "A_right.jpg"))
    with pytest.raises(ValueError):
        localizer.observe(np.zeros((64, 64), dtype=np.uint8))


def test_bad_neighbors_are_rejected(album):
    with open(album / "views.jsonl", "a") as f:
        f.write(json.dumps(view("C", "C_left2", image="images/C_left.jpg", turns={"left": "does_not_exist"})) + "\n")
    with pytest.raises(ValueError):
        build_index(album, TinyEncoder())


def test_score_starts_and_summarize(index, album, tmp_path):
    from lungloc.evaluate import score_starts, summarize

    starts = tmp_path / "starts"
    (starts / "images").mkdir(parents=True)
    truth = []
    for name, seed, branch in [("s0", 5, "C"), ("s1", 4, "B"), ("s2", 1, "A"), ("s3", 3, "B")]:
        Image.fromarray(noisy(seed)).save(starts / "images" / f"{name}.jpg", quality=95)
        truth.append({"image": f"images/{name}.jpg", "id": name, "branch_id": branch, "near_junction": name == "s2"})
    (starts / "truth.jsonl").write_text("\n".join(json.dumps(t) for t in truth) + "\n")

    rows = score_starts(Localizer(index, TinyEncoder()), starts)
    assert [r["top"] for r in rows[:2]] == ["C", "B"]
    assert rows[3]["top"] == "A"  # labelled B on purpose: a confident wrong answer
    assert rows[2]["margin"] < 0.03 and rows[2]["near_junction"]  # the look-alike view

    s = summarize(rows, min_margin=0.03, min_score=0.5)
    assert s["starts"] == 4 and s["uncertain"] == 1
    assert (s["confident"], s["confident_right"], s["confident_wrong"]) == (3, 2, 1)
    assert summarize(rows, min_margin=0.03, min_score=1.1)["confident"] == 0
