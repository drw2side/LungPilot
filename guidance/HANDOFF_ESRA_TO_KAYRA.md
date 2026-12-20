# Handoff: guidance, Esra to Kayra

Esra is out of time on this workstream, so Kayra takes over the rest of `guidance/`.
Everything below is on the branch/PR that adds this file. Tests: `cd guidance && python3 -m unittest`
(28 tests, standard library only).

## Done (tasks 1 to 3)

| Task | File | What it gives you |
| --- | --- | --- |
| 1. Branch graph | `airway_graph.py`, `airway_graph.json`, `GRAPH_FORMAT.md` | 11 branches `b0` to `b10`, centerline points and radii, units mm |
| 2. Routing | `airway_graph.py` | `route(a, b)` returns branch ids, names, `up`/`down` direction, hops, and `polyline()` (points with distance in mm). `nearest_unvisited(current, visited)` |
| 3. Coverage | `coverage.py`, `test_coverage.py` | `Coverage.update(Observation(guess, score, uncertain))`, `map_state()` for the minimap, `suggest_next()`, `grade()` for tests |

Your `server/graph.py` also reads the graph and routes. Pick one routing implementation
and drop the other, so the two cannot disagree. `airway_graph.py` also has the polyline you need for step text.

## Design decisions (Esra's)

- **Coverage comes only from the localizer's outputs** (best-guess branch, score, uncertain flag).
  Ground truth is used only by `grade()` in tests and evaluation, never by `Coverage`.
- A branch is **visited only when the localizer is confident**. An uncertain step is recorded as
  unknown; its guess shows as `?` (amber) and never counts as a visit.
- A confident guess too far from the last confirmed branch is a **flagged jump**, not counted.
  Two confident readings in a row on that branch are accepted as a relocation.
  This catches wrong guesses far away but not a wrong guess on a neighbouring branch;
  `grade()` reports those as `confirmed_wrong`, so the evaluation has to show them.
- **Lose tracking** = `reset_tracking()`: history kept (routing needs it), position cleared.
- Visits are counted per branch, not as a share of airway wall seen.
- A route to an unvisited branch is offered only while the latest reading is confident (`suggest_next()`).
- Distances are real centerline length in mm. In a tree there is one route, so "cost" only matters
  for choosing the nearest unvisited branch (length first, hops as tie-break).

## Minimap data (Esra's idea: a dungeon-style map of the bronchial tree)

`Coverage.map_state()` returns, per branch: `status` (visited/uncertain/unvisited), `symbol` (✓ ? ·),
`revealed`, `frontier` (unexplored branch next to a visited one), `visits`, `current`, plus two layouts:
`schematic` (tidy tree, 0..1) and `anatomical` (centerline from the front, `[x, z]`, z up).
Unrevealed branches should stay hidden or gray. **Open:** Kayra still has to answer in `QUESTIONS.md`
whether he draws it in `app/` and in what format. Your current `map.js` is a 3D map.
`map_state()` is not wired into the server yet; `session.py` keeps its own visit list.

## Answers from the team (QUESTIONS.md) and how they were applied

- Units are **millimetres**; do not apply BronchSim's 1.2x on-screen scale (Egemen). Applied in `GRAPH_FORMAT.md` and the graph JSON.
- Data coordinates are used as they are: **+x patient left, +y back, +z head** (Egemen). Applied likewise.
- Graph file and ids `b0` to `b10` agreed (Egemen). `sim/airway_graph_mm.json` on `feat/simulator`
  has a point every 1 mm with direction and up; use it if the 5 mm step logic needs finer points.
- Actions are `turn_left_15`, `turn_right_15`, `turn_up_15`, `turn_down_15`, `advance_5`, `retreat_5`
  (15° about the camera's own axes, 5 mm; a move can be shorter at a wall). Frames come from `sim.capture()`
  (448 px, 90° field of view) (Egemen, Ayşegül).
- The localizer only names one of `b0` to `b10`, and is often `uncertain` right at a split (Ayşegül).
- Guidance output you asked for: `plan(graph, branch, pose, visited, target) -> Guidance`, with the route as
  branch ids and one `Step(turn, angle, advance_mm, text)`. The full route object stays inside `guidance/`.
  Still to write on the guidance side.

## Remaining tasks (from PLAN.md)

4. **Detect openings in real frames.** Idea: the airway opening is the dark region ahead; threshold the
   frame and find dark blobs, then check them against openings expected from the graph. Use frames from
   `sim.capture()` only. Needs real frames to tune.
5. **Step commands** from a known pose (`position`, `direction`, `up` in graph coordinates): take the route
   polyline, pick the point about 5 mm ahead, measure the angle between the camera direction and that point,
   round to 15° turns, and write text such as "bend right 30°, then advance 5 mm". Check the camera's
   left/right and up/down against `sim` before trusting signs. Cut the route's first branch at the pose; `polyline()`
   returns whole branches.
6. **Coverage mode and target mode end to end.** Coverage mode: `Coverage.suggest_next()`. Target mode: route to the branch clicked in the page.
7. **Match detected openings to branches; hold guidance when the pose is unsure.** The server already holds
   guidance while the localizer is `uncertain`.
8. **Tune the command wording** by driving it.
9. **Guidance trials and results.** Use `grade()` for coverage and report counts with denominators, including failures.

## Open questions

- Kayra: do you draw the minimap in `app/`, and which format and layout? (in `QUESTIONS.md`)
- Which routing code stays, `server/graph.py` or `guidance/airway_graph.py`?
- The source data has a comment "RLL post/lat swapped"; labels are unchecked.
