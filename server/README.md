# Server (owner: Kayra)

FastAPI server that serves the page in `app/` and runs the loop over one WebSocket at `/ws`:
page sends a frame -> localizer -> guide -> page shows the estimate. Every message is documented in `protocol.py`.

| File | What it does |
| --- | --- |
| `main.py` | Routes: `/` (page), `/graph` (airway graph), `/ws` (the loop) |
| `session.py` | Per-page state: coverage (Esra's `guidance/coverage.py`), target, fallback switch, Lose tracking / Reveal |
| `real_localizer.py` | Ayşegül's DINOv2 localizer (`localization/lungloc`) behind `observe()` / `reset()`, plus a simple turn picker |
| `mock.py` | Fake localizer, used only when the DINOv2 index is missing or `LUNGPILOT_LOCALIZER=mock` |
| `guide.py` | Guidance (taken over from Esra): route to the target or nearest unvisited branch, plus one step command |
| `graph.py` | Wraps Esra's `guidance/airway_graph.py` (the only routing code) and adds short names and nearest branch |
| `recorder.py` | Saves frames to `recordings/<time>/` as JPEGs plus `log.jsonl` |
| `replay.py` | Runs a recording back through the localizer offline |
| `trials.py` | One record per Lose tracking -> Reveal cycle in `logs/trials.jsonl` |

## Interfaces

- Localizer: `observe(obs: Observation) -> Estimate` and `reset()`. It gets the image and last action only, never the true pose.
- Guide: `plan(graph, branch, pose, visited, target) -> Guidance` with a route and one `Step`. The server holds guidance while the position is not confirmed.
- Coverage is updated only from the localizer's outputs (or the simulator pose when the fallback switch is on).

## Real localizer setup (once)

```bash
.venv/bin/pip install torch numpy pillow
cd sim && npm install && node scripts/render-album.mjs && cd ..        # sim/data/album_v0
cd localization && ../.venv/bin/python -m lungloc.build_index ../sim/data/album_v0 data/index && cd ..
```

The first index build downloads DINOv2 ViT-S/14 (about 85 MB). `/health` says which localizer is running.

## Run

```bash
python3 -m venv .venv
.venv/bin/pip install -r server/requirements.txt
.venv/bin/python -m uvicorn server.main:app --reload --port 8000
```

Open http://localhost:8000.

## Record and replay

Tick "Record frames" on the page, drive around, untick. Then:

```bash
.venv/bin/python -m server.replay recordings/<folder>
```
