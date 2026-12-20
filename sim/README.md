# Simulator (owner: Egemen)

Browser airway simulator with a clean scope view, an airway graph file, and a script that renders labeled pictures.

## Run

Needs Node and Google Chrome.

```bash
cd sim && npm install
npm start          # http://localhost:5180
```

W / S move 5 mm, arrow keys turn 15°, R returns to the trachea, T shows the true position.

## Pictures (Ayşegül)

```bash
node scripts/render-album.mjs --name full_v2 --spacing 2 --max-turn 30 --grid --backward   # full album, use this one (v2: trachea top closed)
node scripts/render-album.mjs --eval 110 --name eval_v0                     # test starts, seed 1, keep for the final run
node scripts/render-album.mjs --eval 330 --seed 2 --name val_v0             # validation starts, for tuning
node scripts/render-album.mjs --eval 330 --seed 2 --backward --name val_back_v0
npm run album                                                               # old first batch, album_v0
```

The full album has 9,150 pictures: every 2 mm, looks of 0, 15 and 30 degrees in every direction, facing forward and backward. It takes under a minute on an M2. Top branch right from a single picture, same DINOv2 matcher:

| Validation starts (seed 2) | `album_v0` | `full_v1` |
| --- | --- | --- |
| Facing forward | 283 / 330 | 314 / 330 |
| Facing backward | 60 / 330 | 312 / 330 |

`data/` is ignored by git, so run the commands yourself or ask for a zip. The same command gives everyone the same views.

- `images/*.jpg`: 448 x 448, 90° field of view, no labels.
- `views.jsonl`: one line per picture with `branch`, `s_mm`, `position`, `direction`, `up` (which way is up on screen), and `turns`, the id of the view you get after a 15° look left, right, up or down.
- `truth.jsonl` (test set only): the answers. Do not add these pictures to the album.
- `near_junction`: the spot is at a split, where two branch names are almost the same place. Report these separately.

**Do not change the light, wall color, field of view or capture size without rendering the album again.** The live view has to match it.

## Results with the full album (validation starts, seed 2)

Kayra's harness, 110 hidden starts, up to 3 looks. Seed 1 was not used, it stays for the final run.

| Away from splits, chosen looks | Correct | Confidently wrong | Unresolved |
| --- | --- | --- | --- |
| `album_v0`, `min_margin` 0.03 | 55 / 77 | 0 | 22 |
| `full_v1`, `min_margin` 0.03 | 61 / 77 | 0 | 16 |
| **`full_v1`, `min_margin` 0.02** | **74 / 77** | **0** | **3** |

Near a split, same order: 16, 15 and 22 of 33 correct, with 6, 0 and 0 confidently wrong.
At 0.02, random looks get 75 / 77 and 19 / 33, so chosen looks are still not clearly better than random.

## Staying inside the airway

The tip is kept inside a chain of balls along the centerlines. Each ball is limited by `wall`, the distance to the
mesh measured by `npm run graph`. The drawn view follows the same rule while it catches up with the true position.
Check it after any change to movement: `node scripts/check-walls.mjs 100 1` (drives, seed). Both counts must be 0.

## Exact position (render-and-compare)

`src/refine.js` starts from a rough pose, renders small variations and moves toward the best match with the live picture.

```js
import { createRefiner } from "/sim/src/refine.js";
const refine = await createRefiner();
const r = await refine(sim.capture(), { position, quaternion });   // rough pose, for example the best album view
// r.position, r.direction, r.up, r.quaternion, r.error
```

On 110 validation starts, refining the three best branches and keeping the lowest `error`:

| | Album match only | Refined |
| --- | --- | --- |
| Typical position error | 1.47 mm | 0.06 mm |
| 9 in 10 are under | 3.58 mm | 0.12 mm |
| Right branch, read from the position | 101 / 110 | 108 / 110 |

- About 65 ms per candidate in headless Chrome on an M2.
- Trust it when `error` is at most 0.006: that kept 107 of 110, all within 1 mm. This limit was chosen on the same starts, so check it on others.
- Read the branch from the refined position. The pose can cross a split while refining.
- **Say this in the demo:** the live view and the comparison renders come from the same simulator, so they can match almost perfectly. Real camera video would not.
- It only gets the picture and a rough guess, never `truePose()`.

Repeat it: `.venv/bin/python sim/scripts/make-refine-input.py 110`, then `cd sim && node scripts/check-refine.mjs data/refine_input.jsonl`.

## Airway graph (Esra, Kayra)

`airway_graph_mm.json`, rebuilt with `npm run graph`. The agreed graph file is Esra's `guidance/airway_graph.json`. This one has the same branches and ids with finer detail. Units are the model's own, which fit adult airway sizes in mm. Do not apply BronchSim's 1.2x display scale.

- Axes: +x patient's left, +y back, +z head.
- 11 branches with `id`, `code`, `parent`, `children`, `length_mm`.
- `centerline`: one point per mm with `s` (mm into the branch), `p`, `dir` (away from the trachea), `up` (patient's front, drawn as up on screen), `r` (radius).
- Centerlines stop where the segments begin. `segments` only gives each opening's name and position.

Codes: Trachea, RMB and LMB (main bronchi), BI (bronchus intermedius), RUL, RML, RLL, LULB (left upper lobe bronchus), LUL (its upper division), Lingula, LLL.

## Use it in the app (Kayra)

```js
import { createAirwaySim } from "/sim/src/airway-sim.js";   // needs "three" in the import map
const sim = await createAirwaySim(canvas);
sim.apply("turn_left_15");   // also right, up, down, advance_5, retreat_5. Moves return true on wall contact
sim.render(dt);              // every animation frame
sim.capture();               // clean JPEG data URL to send to the server
sim.truePose();              // evaluator and Reveal only
sim.placeAt("RUL", 10);      // or sim.setPose({ position, quaternion })
```

The server must also serve this folder, above the existing `/` mount:
`app.mount("/sim", StaticFiles(directory=APP_DIR.parent / "sim"), name="sim")`.
That makes `sim/data/eval_v0/truth.jsonl` reachable from the page, which is fine for a local demo only.

## Attribution and changes

Adapted from [BronchSim](https://github.com/andreajonas/bronchsimulator) by Andrea Jonas, MD, with the airway model courtesy of Dr. Henry Guo and Chris Le Castillo, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). BronchSim's model file credits the mesh as "Tracheobronchial tree" by [CVEC](https://sketchfab.com/CVEC), CC BY 4.0. See `vendor/bronchsim/`.

Changes: mesh unpacked to `assets/airway.glb`, centerlines resampled to 1 mm at original scale, and a new viewer with free steering, wall contact, different lighting and no labels. Three.js is included under its MIT license.

For simulation and research demos only, not clinical use.
