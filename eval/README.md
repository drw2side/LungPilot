# Evaluation (owner: Kayra)

`run-eval.mjs` compares three policies on the same hidden starts from `evalStarts()` in `sim/src/views.js`:
**single** frame, **random** look turns, and **active** turns (the localizer's `proposed_turn`), up to 3 moves each.
A run is **correct**, **wrong** (confidently wrong) or **unresolved** (still uncertain). Starts near a split are
reported separately. The true pose never leaves the script; the server only receives frames and actions.

```bash
.venv/bin/python -m uvicorn server.main:app --port 8000     # terminal 1
node eval/run-eval.mjs --count 110 --seed 1                   # terminal 2
```

Needs `cd sim && npm install` and Google Chrome. Rows go to `logs/eval-<time>.jsonl`.

Test seed: **1** (same 110 starts as Ayşegül's test set). Thresholds are tuned on seed 2, never on seed 1.
