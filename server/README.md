# Server (owner: Kayra)

FastAPI server that serves the page in `app/` and runs the loop over one WebSocket at `/ws`:
page sends a frame -> localizer -> guide -> page shows the estimate. The message format is documented in `protocol.py`.

Right now `mock.py` supplies a fake localizer and guide. To plug in the real ones, give them the same methods:

- Localizer: `observe(obs: Observation) -> Estimate` and `reset()`. It gets the image and last action only, never the true pose.
- Guide: `next_step(est: Estimate) -> str | None`. Return `None` to hold guidance when unsure.

## Run

```bash
python3 -m venv .venv
.venv/bin/pip install -r server/requirements.txt
.venv/bin/python -m uvicorn server.main:app --reload --port 8000
```

Open http://localhost:8000. Arrow keys turn 15°, W and S advance and retreat.
