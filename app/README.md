# App (owner: Kayra)

Plain HTML and Three.js page served by the server, no build step. The page is labeled as a robotic bronchoscopy simulation (proof of concept, not for clinical use).

Three steps, shown in the top bar:

1. **Load CT** (`ct-setup.js`): drop or pick a CT file (.zip, .dcm, .nii, .nii.gz), or use the demo CT. Proof of concept only: the file stays in the browser and is not read. The page plays the CT → airway steps (slices, airway segmentation, centerlines, branch graph, targets) and always builds the bundled BronchSim CT-derived airway. The slice pictures are drawn from that airway's centerlines.
2. **Airway map**: the map grows branch by branch while it is "built".
3. **Navigate**: scope view on the left, airway map on the right.

Files:

- `scope.js`: first-person scope view. A thin adapter around the BronchSim-based simulator in `sim/src/airway-sim.js`. Arrow keys or the Steer buttons turn 15°, W / S or Advance / Retreat move 5 mm. Frames come from `scope.frame()`, so they match the reference pictures.
- `map.js`: 3D airway map with the real airway surface as a faint shell. Teal ✓ visited, light gray · seen but not entered, slate unexplored, amber ? possible location, blue → route, violet ◎ target, white label = where the system thinks it is. Click a branch to set a target. A pink wireframe dot shows the true position only in fallback mode or after Reveal. **Reset view** refits the tree.
- `minimap.js`: the flat schematic (the "Schematic" toggle above the map).
- `real-setup.js`: pixel picture of a real robotic bronchoscopy room and a table of how each part maps to this simulation ("How it maps to a real robot" button, also on the Load CT step). Presentation only.
- `main.js`: WebSocket link, steps and buttons. **Lose tracking** jumps to a hidden random spot and clears the estimate. **Find me** takes the proposed look-around turns, one or up to three. **Reveal** scores the estimate against the true branch and shows a route if it was right. Frames are sent only on the Navigate step.

The overlay arrow is amber for a "look this way" turn while uncertain and teal for a guidance step. Overlays are HTML on top of the canvas, so frames sent to the server stay clean.
