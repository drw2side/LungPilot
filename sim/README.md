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
node scripts/render-album.mjs --name full_v1 --spacing 2 --max-turn 30 --grid --backward   # full album, use this one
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
