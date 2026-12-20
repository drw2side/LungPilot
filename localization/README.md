# Localization (owner: Ayşegül)

Works out which airway branch the camera is in, using only the camera picture.

It compares the current frame with a stored set of reference pictures ("the index") and returns the most similar branches with their scores. When the best branches score too close together, it says it is uncertain. After a look left, right, up or down it combines the new view with the earlier ones.

**Status:** runs end to end through the server and the evaluation harness. Use the **full album** (9,150 pictures), not the first rough one (`album_v0`, 445 pictures): from a single frame the top branch is right for 314 of 330 validation starts with the full album, against 283 with the rough one. All numbers here are from validation starts (seed 2). The test starts (seed 1) have not been run with the full album.

## Setup

```bash
cd localization
uv sync          # installs numpy, pillow, torch, pytest into .venv
uv run pytest    # 20 tests, no model download needed
```

The first real run downloads DINOv2 ViT-S/14 (about 85 MB) through `torch.hub`.

## Pictures from the simulator (Egemen)

The index is built from an album folder written by `sim/scripts/render-album.mjs` (on the `feat/simulator` branch): `images/*.jpg` plus `views.jsonl`. These fields are read from each line:

| Field in `views.jsonl` | Used for |
| --- | --- |
| `id` | Name of the viewpoint (`viewpoint_id` in the results) |
| `branch_id` | The branch the localizer reports, `b0` to `b10` |
| `image` | Path to the picture, relative to `views.jsonl` |
| `turns` | Which viewpoint the camera reaches after a 15° look `left`, `right`, `up` or `down` |
| `branch`, `s_mm`, `near_junction`, `facing`, `yaw_deg`, `pitch_deg`, `position`, `direction` | Kept with each viewpoint for reporting and the later pose estimate |

Test sets (`truth.jsonl`) are refused, so the answers cannot end up in the index. Pictures are resized to 224x224 without cropping, so live frames must come from `sim.capture()` with the same camera settings as the album.

## Build the index

```bash
cd sim && node scripts/render-album.mjs --name full --spacing 2 --max-turn 30 --grid --backward
cd ../localization
uv run python -m lungloc.build_index ../sim/data/full data/index    # about 3 minutes on a Mac GPU
uv run python -m lungloc.query data/index some_frame.jpg           # try one frame
```

`data/` is ignored by git, so everyone builds their own. The server uses `localization/data/index`.

## Uncertainty cut-offs

Each answer has a top `score` and a `margin` (top score minus the runner-up). The answer is `uncertain` when the margin is under `min_margin` or the score is under `min_score`. Both defaults live in `lungloc/retrieve.py` and are chosen for the full album.

| Cut-off | Value | How it was chosen |
| --- | --- | --- |
| `min_margin` | 0.02 | From the validation table below |
| `min_score` | 0.80 | A floor for pictures that are not an airway view. Validation starts scored 0.90 or more; black, white, noise and flat-color pictures scored 0.30 or less |

Single frame, 330 validation starts (`render-album.mjs --eval 330 --seed 2`), index built from the full album:

| `min_margin` | Confident | Of those, right | Of those, wrong |
| --- | --- | --- | --- |
| 0.000 | 330 | 314 | 16 |
| 0.010 | 295 | 287 | 8 |
| 0.015 | 264 | 262 | 2 |
| **0.020** | **239** | **238** | **1** |
| 0.025 | 207 | 206 | 1 |
| 0.030 | 150 | 150 | 0 |

Below 0.02 wrong answers get through. Above it, mostly correct answers are lost.

The values belong to the album. For `album_v0` the same method gave 0.03 (168 of 330 confident, 3 of them wrong). Choose again after building an index from another album:

```bash
uv run python -m lungloc.evaluate data/index ../sim/data/val_v0 --sweep
```

## Combining several looks (`Tracker`)

`Localizer` judges one frame. `Tracker` keeps a memory between `reset()` calls:

- Every reference picture starts as one guess: "the camera is at this spot, looking this way".
- A look left, right, up or down does not move the camera. So each guess predicts the next view: the album picture of the same spot, turned the same way (the nearest one, at the edge of the album).
- Each new frame is compared with those predictions. A guess's score is its average similarity over all frames so far. `uncertain` comes from these combined scores.
- `advance_5` and `retreat_5` move the camera, so the memory starts again from that frame. Following moves along the airway is not built.
- If no leading guess fits a new frame (best single-frame match ahead by more than 0.05), the camera was probably moved without a reset and the memory starts again.
- `propose_look()` returns the look whose predicted views differ most between the leading branches, or `None`.

```python
from lungloc import Localizer, ReferenceIndex, Tracker
from lungloc.encoder import DinoV2Encoder

localizer = Localizer(ReferenceIndex.load("data/index"), DinoV2Encoder())   # load once, share
tracker = Tracker(localizer)                 # one per page or run: it holds the memory
result = tracker.observe(frame)              # first frame after reset()
look, spread = tracker.propose_look()        # "left" / "right" / "up" / "down" / None
result = tracker.observe(next_frame, "turn_left_15")
tracker.reset()                              # when the camera is relocated
```

### What the looks buy (validation, seed 2)

Kayra's harness (`node eval/run-eval.mjs --count 220 --seed 2`), full album, up to 3 looks. "Correct" means confident and right, "wrong" means confident and wrong.

| | Away from splits (143 starts) | | | Near a split (77 starts) | | |
| --- | --- | --- | --- | --- | --- | --- |
| Policy | Correct | Wrong | Unresolved | Correct | Wrong | Unresolved |
| Single frame | 119 | 0 | 24 | 36 | 1 | 40 |
| Random looks | 138 | 0 | 5 | 57 | 2 | 18 |
| Chosen looks | 138 | 0 | 5 | 54 | 2 | 21 |

What this does and does not show:

- Looking around helps: 138 of 143 resolved against 119 from one frame, with none confidently wrong away from splits.
- **Chosen looks do not beat random looks here.** The difference is within a few starts either way.
- **Combining the views does not measurably beat judging only the last frame.** In an offline replay of the same starts, last-frame-only resolved 137 of 143 and the tracker 138.
- Most of the gain over the first results came from the full album and its cut-off, not from tracking.

## Use it from the server (Kayra)

`server/real_localizer.py` wraps this: the model and index are loaded once, and each page or eval run gets its own `Tracker` through `.session()`. The result has this shape:

```json
{
  "branches": [
    {"branch_id": "b6", "viewpoint_id": "b6_008_f_y0_p0", "score": 0.96},
    {"branch_id": "b4", "viewpoint_id": "b4_012_f_y0_p0", "score": 0.94}
  ],
  "margin": 0.02,
  "uncertain": true
}
```

- `score` is cosine similarity, averaged over the views since `reset()`. It is not a probability, so show it as a score.
- `viewpoint_id` is the album picture the guess expects to be seeing now, after the looks.
- `margin` is the best score minus the runner-up.
- `uncertain` is true when the best score is low or the margin is small.

Frames are pixels only; file paths are refused.

## Use it from guidance (Esra)

For each candidate, ask what the camera would see after a turn:

```python
next_id, next_embedding = localizer.index.predict(candidate.viewpoint_id, "right")  # None if no such view
observed = localizer.embed(frame_after_turn)
fit = float(observed @ next_embedding)   # how well this candidate explains the new view
```

All embeddings are unit length, so a dot product is the cosine similarity.

## Not done yet

- Following `advance` and `retreat` along the airway graph. Today a move clears the memory.
- A look picker that beats random looks. The current rule (predicted views differ most) does not.
- The full album has not been run on the test starts (seed 1). Kayra runs that after merging.
- Look-alike branch pairs are not listed.
- The pose is the position and direction of the best-matching album picture, so it is approximate.
- The optional learned next-view predictor (small MLP) is not built. Prediction is by lookup only.
