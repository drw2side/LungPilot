# Open questions

Add a question under the person it is for. Answer inline and mark it done.
Format: `- [ ] question (asked by, date)`, then `  - answer`.

## Egemen (sim)

- [ ] Are the units in BronchSim's `airway.data.js` millimetres? The file only
  says `scale: 1`. Guidance step sizes ("advance 5 mm") depend on it. (Esra, 2026-12-20)
- [ ] Does the simulator move or rotate the model after loading, or use the data
  coordinates as they are? If it does, what is the transform? (Esra, 2026-12-20)
- [ ] Is `guidance/airway_graph.json` (format in `guidance/GRAPH_FORMAT.md`) OK as
  the agreed graph file, with BronchSim's branch ids `b0` to `b10`? Tell us what to
  change by 0:30. (Esra, 2026-12-20)

## Ayşegül (localization)

- [ ] Is "which branch" always one of the 11 ids `b0` to `b10`? Segments such as
  "RLL: Superior" are points inside a terminal branch, not branches. (Esra, 2026-12-20)

## Kayra (app, server)

- [ ] Do you want the guidance output as the route format in `GRAPH_FORMAT.md`
  (branch ids, names, direction, points with mm), or something else for the map
  and the step text? (Esra, 2026-12-20)
