# Localization (owner: Ayşegül)

Works out which airway branch the camera is in, using only the camera picture.

It compares the current frame with a stored set of reference frames ("the index") and returns the most similar branches with their scores. When the best branches score too close together, it says it is uncertain.

**Status:** the code runs end to end on Egemen's simulator pictures. A first quick check on the rough album (`album_v0`, 445 pictures) against 110 unseen test starts picked the right branch from a single frame 103 times out of 110. That is one run with one seed, not a full evaluation. The uncertainty cut-offs are still untuned placeholders and flagged 95 of the 110 as uncertain.

## Setup

```bash
cd localization
uv sync          # installs numpy, pillow, torch, pytest into .venv
uv run pytest    # 11 tests, no model download needed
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

- The uncertainty thresholds (`min_margin=0.05`, `min_score=0.30` in `lungloc/retrieve.py`) are placeholders and far too cautious on real pictures: margins in the first check ran from 0.006 to 0.078. They need tuning on validation starts that are separate from the test starts.
- No full evaluation yet: only one quick check on the rough album, and look-alike branch pairs are not listed.
- Not yet wrapped in the server's `observe(obs) -> Estimate` and `reset()`.
- The best-turn picker, tracking along the graph and the pose estimate are not built.
- The optional learned next-view predictor (small MLP) is not built. Prediction is by lookup only.
