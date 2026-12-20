# Server (owner: Kayra)

FastAPI server that serves the page in `app/` and runs the loop over one WebSocket at `/ws`:
page sends a frame -> localizer -> guide -> page shows the estimate. Every message is documented in `protocol.py`.

| File | What it does |
| --- | --- |
| `main.py` | Routes: `/` (page), `/graph` (airway graph), `/ws` (the loop) |
| `session.py` | Per-page state: visits, target, fallback switch, Lose tracking / Reveal |
| `mock.py` | Fake localizer and guide (placeholders for `localization/` and `guidance/`) |
| `graph.py` | Reads `guidance/airway_graph.json` (Esra's graph): nearest branch, shortest route, nearest unvisited |
| `recorder.py` | Saves frames to `recordings/<time>/` as JPEGs plus `log.jsonl` |
| `replay.py` | Runs a recording back through the localizer offline |
| `trials.py` | One record per Lose tracking -> Reveal cycle in `logs/trials.jsonl` |

## Plugging in the real modules

Swap the two lines marked in `session.py` (and the one in `replay.py`). Keep the same methods:

- Localizer: `observe(obs: Observation) -> Estimate` and `reset()`. It gets the image and last action only, never the true pose.
- Guide: `plan(graph, branch, pose, visited, target) -> Guidance` with a route and one `Step`. The server already holds guidance while the localizer is uncertain.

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
