# App (owner: Kayra)

Plain HTML and Three.js page served by the server, no build step.

- `scope.js`: first-person scope view. A thin adapter around the BronchSim-based simulator in `sim/src/airway-sim.js`. Arrow keys turn 15°, W / S advance and retreat 5 mm. Frames come from `scope.frame()`, so they match the reference pictures.
- `map.js`: 3D airway map. Teal ✓ visited, gray ○ unexplored, amber ? candidate, blue → route, violet ◎ target, ● where the system thinks it is. Click a branch to set a target. A white dot shows the true position only in fallback mode or after Reveal.
- `main.js`: WebSocket link and buttons. **Lose tracking** jumps to a hidden random spot and clears the estimate. **Find me** takes the proposed look-around turns, one or up to three. **Reveal** scores the estimate against the true branch and shows a route if it was right.

The overlay arrow is amber for a "look this way" turn while uncertain and teal for a guidance step. Overlays are HTML on top of the canvas, so frames sent to the server stay clean.
