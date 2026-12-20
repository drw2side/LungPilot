# App (owner: Kayra)

Plain HTML and Three.js page served by the server, no build step.

- `scope.js`: first-person scope view. Builds stand-in tubes along the centerlines in `guidance/airway_graph.json` (Esra's graph); Egemen's BronchSim mesh replaces them. Arrow keys turn 15°, W / S advance and retreat 5 mm.
- `map.js`: 3D airway map. Teal ✓ visited, gray ○ unexplored, amber ? candidate, blue → route, violet ◎ target, ● where the system thinks it is. Click a branch to set a target. A white dot shows the true position only in fallback mode or after Reveal.
- `main.js`: WebSocket link and buttons. **Lose tracking** jumps to a hidden random spot and clears the estimate. **Find me** takes the proposed look-around turns, one or up to three. **Reveal** scores the estimate against the true branch and shows a route if it was right.

The overlay arrow is amber for a "look this way" turn while uncertain and teal for a guidance step. Overlays are HTML on top of the canvas, so frames sent to the server stay clean.
