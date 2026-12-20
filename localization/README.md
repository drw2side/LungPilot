# Localization (owner: Ayşegül)

Works out which airway branch the camera is in, using only the camera picture.

It compares the current frame with a stored set of reference frames ("the index") and returns the most similar branches with their scores. When the best branches score too close together, it says it is uncertain.

**Status:** the code runs end to end on Egemen's simulator pictures, using the first rough album (`album_v0`, 445 pictures). From a single frame it names the right branch for 283 of 330 validation starts and 103 of 110 test starts. The uncertainty cut-offs are tuned for that album (see below). These numbers are single-frame only and will change with the full album.

## Setup

```bash
cd localization
uv sync          # installs numpy, pillow, torch, pytest into .venv
uv run pytest    # 12 tests, no model download needed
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
uv run python -m lungloc.build_index path/to/album_v0 data/index
uv run python -m lungloc.query data/index some_frame.jpg   # try one frame
```

`data/` is ignored by git.

## Uncertainty cut-offs

Each answer has a top `score` and a `margin` (top score minus the runner-up). The answer is `uncertain` when the margin is under `min_margin` or the score is under `min_score`. Both defaults live in `lungloc/retrieve.py`.

| Cut-off | Value | How it was chosen |
| --- | --- | --- |
| `min_margin` | 0.03 | From the validation table below |
| `min_score` | 0.80 | A floor for pictures that are not an airway view. Validation starts scored 0.87 or more; black, white, noise and flat-color pictures scored 0.30 or less |

Chosen on 330 validation starts (`render-album.mjs --eval 330 --seed 2`), index built from `album_v0`:

| `min_margin` | Confident | Of those, right | Of those, wrong |
| --- | --- | --- | --- |
| 0.000 | 330 | 283 | 47 |
| 0.010 | 278 | 260 | 18 |
| 0.020 | 215 | 207 | 8 |
| 0.025 | 188 | 183 | 5 |
| **0.030** | **168** | **165** | **3** |
| 0.040 | 98 | 95 | 3 |
| 0.050 (old placeholder) | 39 | 37 | 2 |

Below 0.03 wrong answers get through quickly. Above it, correct answers are lost and the same 3 wrong ones remain.

Checked once on the 110 test starts (seed 1), which were not used to choose the values: 62 confident (60 right, 2 wrong) and 48 uncertain. With the old placeholders it was 15 confident and 95 uncertain.

Limits:

- About half of all frames are still uncertain from one picture. Of the 162 uncertain validation starts, the top branch was right for 118. Resolving these is the job of the camera turns.
- Most single-frame mistakes are near a split: 81 of 113 right there, against 202 of 217 elsewhere.
- The values belong to `album_v0`. Tune again after building an index from another album:

```bash
uv run python -m lungloc.evaluate data/index ../sim/data/val_v0 --sweep   # choose on validation starts
uv run python -m lungloc.evaluate data/index ../sim/data/eval_v0          # then check on test starts
```

## Use it from the server (Kayra)

```python
from lungloc import Localizer, ReferenceIndex
from lungloc.encoder import DinoV2Encoder

localizer = Localizer(ReferenceIndex.load("data/index"), DinoV2Encoder())
result = localizer.observe(frame)   # PIL image or HxWx3 uint8 array
result.to_dict()
```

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

- `score` is cosine similarity. It is not a probability, so show it as a score.
- `margin` is the best score minus the runner-up.
- `uncertain` is true when the best score is low or the margin is small.

The localizer takes pixels only and refuses file paths. It remembers nothing between frames, so there is nothing to clear after the camera is relocated.

## Use it from guidance (Esra)

For each candidate, ask what the camera would see after a turn:

```python
next_id, next_embedding = localizer.index.predict(candidate.viewpoint_id, "right")  # None if no such view
observed = localizer.embed(frame_after_turn)
fit = float(observed @ next_embedding)   # how well this candidate explains the new view
```

All embeddings are unit length, so a dot product is the cosine similarity.

## Not done yet

- Candidates are not re-ranked after a camera turn. Each frame is judged on its own.
- The server uses a stand-in turn picker and pose (`server/real_localizer.py`, by Kayra). A version inside `lungloc` is not built.
- No comparison yet of single frame, random turns and chosen turns on the same starts.
- Look-alike branch pairs are not listed.
- Cut-offs and accuracy are for the rough album only, not the full one.
- The optional learned next-view predictor (small MLP) is not built. Prediction is by lookup only.
