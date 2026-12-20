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


# ---- Tracker: combining several looks from the same spot ----

def test_look_names():
    from lungloc.tracker import look_name

    assert look_name("turn_left_15") == "left" and look_name("down") == "down"
    assert look_name("advance_5") is None and look_name(None) is None


@pytest.fixture
def tracker(album):
    """Same fake airway, with look angles filled in so the tracker can follow turns."""
    from lungloc import Tracker

    rows = [json.loads(line) for line in (album / "views.jsonl").read_text().splitlines()]
    for r in rows:
        r["yaw_deg"] = {"ahead": 0, "left": 15, "right": -15}[r["id"].split("_")[1]]
        r["s_mm"] = 4
        if r["id"].endswith("_left"):
            r["turns"] = {"right": r["id"].replace("left", "ahead")}
        if r["id"].endswith("_right"):
            r["turns"] = {"left": r["id"].replace("right", "ahead")}
    (album / "views.jsonl").write_text("\n".join(json.dumps(r) for r in rows) + "\n")
    return Tracker(Localizer(build_index(album, TinyEncoder()), TinyEncoder()))


def test_tracker_first_frame_matches_single_frame(tracker):
    single = tracker.localizer.observe(noisy(1))
    first = tracker.observe(noisy(1))
    assert first.uncertain and {c.branch_id for c in first.candidates[:2]} == {"A", "B"}
    assert first.margin == pytest.approx(single.margin, abs=1e-6)


def test_tracker_picks_the_look_that_separates_and_resolves(tracker):
    tracker.observe(noisy(1))  # A and B look the same straight ahead
    look, spread = tracker.propose_look()
    assert look == "right" and spread > 0.1  # only the right view differs
    result = tracker.observe(noisy(4), "turn_right_15")  # what B shows on the right
    assert tracker.frames == 2
    assert result.candidates[0].branch_id == "B" and not result.uncertain
    assert result.candidates[0].viewpoint_id == "B_right"  # the guess followed the turn


def test_tracker_keeps_earlier_views(tracker):
    # A's right view first, then back to the shared ahead view. Judged alone the
    # second frame is ambiguous, but the earlier view still counts.
    tracker.observe(noisy(3))
    result = tracker.observe(noisy(1), "left")
    assert tracker.localizer.observe(noisy(1)).uncertain
    assert result.candidates[0].branch_id == "A" and not result.uncertain


def test_tracker_reset_and_moves_clear_the_memory(tracker):
    tracker.observe(noisy(3))
    tracker.reset()
    assert tracker.observe(noisy(1)).uncertain and tracker.frames == 1
    tracker.observe(noisy(3), "right")
    assert tracker.frames == 2
    tracker.observe(noisy(1), "advance_5")  # the camera moved: start again
    assert tracker.frames == 1


def test_tracker_restarts_after_an_unannounced_jump(tracker):
    tracker.observe(noisy(1))
    tracker.observe(noisy(3), "right")
    result = tracker.observe(noisy(5), "left")  # suddenly branch C
    assert tracker.frames == 1 and result.candidates[0].branch_id == "C"


def test_tracker_clamps_at_the_album_edge(tracker):
    tracker.observe(noisy(5))
    for _ in range(3):  # the album only has one look to the right
        result = tracker.observe(noisy(7), "right")
    assert result.candidates[0].viewpoint_id == "C_right"


def test_tracker_rejects_links_that_break_the_convention(album):
    from lungloc import Tracker

    rows = [json.loads(line) for line in (album / "views.jsonl").read_text().splitlines()]
    (album / "views.jsonl").write_text("\n".join(json.dumps(r) for r in rows) + "\n")  # yaw is 0 everywhere
    with pytest.raises(ValueError, match="look convention"):
        Tracker(Localizer(build_index(album, TinyEncoder()), TinyEncoder()))
