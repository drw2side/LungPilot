// "Dungeon" minimap (Esra's idea): the tidy tree from coverage.map_state().schematic.
// Only revealed branches and the frontier (openings passed but not entered) are drawn.
const NS = "http://www.w3.org/2000/svg";
const W = 300, H = 150, PAD = 14;

export function createMinimap(svg, graph) {
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const code = Object.fromEntries(graph.branches.map(b => [b.id, b.code ?? b.id]));
  const X = (u) => PAD + u * (W - 2 * PAD), Y = (v) => PAD + v * (H - 2 * PAD);
  return {
    update(map, { route = [], target = null } = {}) {
      svg.replaceChildren();
      if (!map) return;
      const onRoute = new Set(route);
      for (const b of map.branches) {
        if (!b.revealed && !b.frontier && b.id !== target) continue; // fog of war
        const { from, to } = b.schematic;
        const kind = b.id === target ? "target" : onRoute.has(b.id) && !b.current ? "route"
                   : b.status === "visited" ? "visited" : b.status === "uncertain" ? "uncertain" : "frontier";
        const line = document.createElementNS(NS, "line");
        Object.entries({ x1: X(from[0]), y1: Y(from[1]), x2: X(to[0]), y2: Y(to[1]) })
          .forEach(([k, v]) => line.setAttribute(k, v));
        line.setAttribute("class", `mm ${kind}`);
        svg.appendChild(line);
        const t = document.createElementNS(NS, "text");
        t.setAttribute("x", X(to[0]) + 3); t.setAttribute("y", Y(to[1]) - 3);
        t.setAttribute("class", `mmt ${kind}`);
        t.textContent = `${b.current ? "● " : ""}${b.symbol} ${code[b.id]}`;
        svg.appendChild(t);
      }
    },
  };
}
