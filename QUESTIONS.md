# Open questions

Add a question under the person it is for. Answer inline and mark it done.
Format: `- [ ] question (asked by, date)`, then `  - answer`.

## Egemen (sim)

- [x] Are the units in BronchSim's `airway.data.js` millimetres? The file only
  says `scale: 1`. Guidance step sizes ("advance 5 mm") depend on it. (Esra, 2026-12-20)
  - Yes, use millimetres. The file does not state a unit, but the sizes fit an adult
    airway (the trachea is about 17 mm wide) and the radii match the mesh walls.
    BronchSim enlarges everything by 1.2x on screen. Do not apply that. (Egemen)
- [x] Does the simulator move or rotate the model after loading, or use the data
  coordinates as they are? If it does, what is the transform? (Esra, 2026-12-20)
  - Our simulator uses the data coordinates as they are: no moving, rotating,
    mirroring or scaling. +x is the patient's left, +y the back, +z the head. (Egemen)
- [x] Is `guidance/airway_graph.json` (format in `guidance/GRAPH_FORMAT.md`) OK as
  the agreed graph file, with BronchSim's branch ids `b0` to `b10`? Tell us what to
  change by 0:30. (Esra, 2026-12-20)
  - Yes, agreed, nothing to change. The simulator uses the same ids. If you want finer
    detail, `sim/airway_graph_mm.json` (on the `feat/simulator` branch) has the same branches with a point every 1 mm,
    including direction and up, plus short codes such as RUL. (Egemen)

- [x] Can the BronchSim view run inside our page (`app/scope.js`), so the page grabs the
  canvas and sends frames to the server? `scope.js` has the three calls the rest of the app
  needs: `applyAction(name)`, `truePose()` and `randomPlacement()`. Right now it draws
  stand-in tubes along Esra's centerlines. (Kayra, 2026-12-20)
  - Yes. It is a module, `sim/src/airway-sim.js` on the `feat/simulator` branch, that draws
    into your canvas. `apply(name)` matches your `applyAction(name)` and `truePose()` exists.
    Still to add on our side: `randomPlacement()` and `up` in `truePose()`. Two changes on
    yours: the server has to serve the `sim/` folder, and frames should come from
    `sim.capture()` instead of `canvas.toDataURL()`, so they match the reference pictures
    (448 px, 90° field of view). Steps are in `sim/README.md` on that branch. (Egemen)
- [x] Camera actions are 15° turns about the camera's own axes and 5 mm advance/retreat,
  named `turn_left_15`, `turn_right_15`, `turn_up_15`, `turn_down_15`, `advance_5`,
  `retreat_5`. Can the reference renderer use exactly these? (Kayra, 2026-12-20)
  - Yes, it already does: same six names, 15° about the camera's own axes, 5 mm moves.
    A move can be shorter than 5 mm when the scope touches a wall. Each reference picture
    also lists which picture you get after each turn. (Egemen)

## Ayşegül (localization)

- [ ] The server calls your localizer as `observe(obs) -> Estimate` and `reset()`
  (see `server/protocol.py`). `obs` has the JPEG bytes and the last action, never the true
  pose. `Estimate` has ranked `candidates` (branch id + similarity), `uncertain`,
  `proposed_turn`, a short `reason` and an optional `pose`. Does that fit, or what do
  you need changed? (Kayra, 2026-12-20)

- [ ] Is "which branch" always one of the 11 ids `b0` to `b10`? Segments such as
  "RLL: Superior" are points inside a terminal branch, not branches. (Esra, 2026-12-20)

## Kayra (app, server)

- [x] Do you want the guidance output as the route format in `GRAPH_FORMAT.md`
  (branch ids, names, direction, points with mm), or something else for the map
  and the step text? (Esra, 2026-12-20)
  - Kayra: The page only needs two things, `Guidance(route, step)` from `server/protocol.py`:
    the route as a list of branch ids in travel order (e.g. `["b7","b3","b1","b2","b5","b9"]`;
    the page looks up names from the graph) and one `Step(turn, angle, advance_mm, text)`,
    e.g. `Step("right", 30, 5, "bend right 30°, then advance 5 mm")`. `turn` is
    `left/right/up/down/back` or `None` for straight ahead. Your full route object with
    directions and the polyline can stay inside guidance/. The server calls
    `guide.plan(graph, branch, pose, visited, target) -> Guidance` (stand-in in `server/mock.py`,
    `MockGuide`); pose has `position`, `direction`, `up` in graph coordinates. Change the
    signature if you need to, just tell me.
