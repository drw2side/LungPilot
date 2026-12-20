// "How the demo maps to a real system": a pixel-style picture of a robotic bronchoscopy room
// (CT scanner, patient, robot arm with a flexible scope, navigation screen). Presentation only.
const NS = "http://www.w3.org/2000/svg";
const GW = 132, GH = 66, PX = 5;   // grid cells and pixel size

const P = {
  floor: "#1d262b", floorLine: "#26323a", ct: "#d9e0e3", ctDark: "#9aa8af", ctHole: "#0d1114", ctAccent: "#2bc4b2",
  table: "#7d8b93", tableDark: "#4f5c63", gown: "#5aa9ff", gownDark: "#3d7fc7", skin: "#e8b48f", hair: "#3b2a20",
  lung: "#ef8f88", robot: "#eef3f5", robotDark: "#a9b6bc", robotAccent: "#2bc4b2", joint: "#56656d", scope: "#f0ad3e",
  wheel: "#2a3338", screen: "#0b1418", frame: "#3a4850", tree: "#2bc4b2", target: "#b892ff", nod: "#ef6a63", cable: "#56656d",
};

function grid() {
  const cells = Array.from({ length: GH }, () => Array(GW).fill(null));
  const set = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < GW && y < GH) cells[y][x] = c; };
  const rect = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(x + i, y + j, c); };
  const disc = (cx, cy, r, c) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) set(cx + x, cy + y, c); };
  const line = (x0, y0, x1, y1, c, t = 1) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 || 1;
    for (let k = 0; k <= n; k++) { const x = x0 + (x1 - x0) * k / n, y = y0 + (y1 - y0) * k / n; rect(x - (t >> 1), y - (t >> 1), t, t, c); } };
  return { cells, set, rect, disc, line };
}

function drawScene() {
  const g = grid();
  // floor
  g.rect(0, 58, GW, 8, P.floor); g.rect(0, 58, GW, 1, P.floorLine);
  // 1 · CT scanner (gantry ring + base)
  g.disc(20, 33, 19, P.ctDark); g.disc(20, 33, 18, P.ct); g.disc(20, 33, 9, P.ctDark); g.disc(20, 33, 8, P.ctHole);
  g.rect(8, 50, 25, 8, P.ct); g.rect(8, 50, 25, 1, P.ctDark); g.rect(17, 15, 6, 1, P.ctAccent);
  // patient table through the gantry
  g.rect(10, 40, 76, 3, P.table); g.rect(10, 43, 76, 1, P.tableDark); g.rect(58, 44, 8, 14, P.tableDark); g.rect(52, 56, 20, 2, P.tableDark);
  // patient (feet in the scanner, head toward the robot)
  g.rect(16, 36, 56, 4, P.gown); g.rect(16, 39, 56, 1, P.gownDark); g.rect(14, 37, 3, 3, P.skin);
  g.disc(76, 37, 3, P.skin); g.rect(74, 33, 5, 2, P.hair);
  // lungs drawn through the chest
  g.rect(60, 36, 4, 2, P.lung); g.rect(65, 36, 4, 2, P.lung); g.set(64, 36, P.lung);
  // 3 · robot cart, column and arm
  g.rect(92, 46, 22, 10, P.robot); g.rect(92, 46, 22, 1, P.robotDark); g.rect(92, 52, 22, 1, P.robotAccent);
  g.disc(95, 57, 1, P.wheel); g.disc(111, 57, 1, P.wheel);
  g.rect(100, 24, 6, 22, P.robot); g.rect(105, 24, 1, 22, P.robotDark);
  g.line(103, 24, 92, 16, P.robot, 3); g.disc(103, 24, 2, P.joint);
  g.line(92, 16, 82, 27, P.robot, 3); g.disc(92, 16, 2, P.joint);
  g.disc(82, 28, 2, P.joint); g.rect(79, 29, 5, 3, P.robotAccent);
  // 2 · flexible scope into the mouth, then (dotted) down the airway
  g.line(80, 32, 78, 35, P.scope, 1);
  for (let x = 74; x >= 63; x -= 2) g.set(x, 37, P.scope);
  // cable to the navigation computer
  g.line(113, 52, 121, 52, P.cable); g.line(121, 52, 121, 31, P.cable);
  // 4 · navigation screen on a stand
  g.rect(110, 8, 21, 16, P.frame); g.rect(111, 9, 19, 14, P.screen);
  g.rect(119, 24, 3, 8, P.frame); g.rect(115, 31, 11, 2, P.frame);
  // airway tree on the screen
  g.rect(120, 10, 1, 5, P.tree); g.line(120, 15, 116, 18, P.tree); g.line(120, 15, 124, 18, P.tree);
  g.line(116, 18, 114, 21, P.tree); g.line(116, 18, 117, 21, P.tree); g.line(124, 18, 123, 21, P.tree); g.line(124, 18, 127, 21, P.tree);
  g.set(127, 21, P.target); g.set(128, 22, P.nod); g.set(113, 10, P.scope); g.set(114, 10, P.scope);
  return g.cells;
}

function toSvg(cells) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${GW * PX} ${GH * PX}`);
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Pixel illustration of a robotic bronchoscopy room: CT scanner, patient on a table, robot arm with a flexible scope, navigation screen");
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; ) {
      const c = cells[y][x];
      let n = 1; while (x + n < GW && cells[y][x + n] === c) n++;
      if (c) { const r = document.createElementNS(NS, "rect");
        Object.entries({ x: x * PX, y: y * PX, width: n * PX, height: PX, fill: c }).forEach(([k, v]) => r.setAttribute(k, v));
        svg.appendChild(r); }
      x += n;
    }
  }
  // numbered callouts
  for (const [n, x, y] of [[1, 20, 9], [2, 70, 31], [3, 97, 12], [4, 120, 4]]) {
    const c = document.createElementNS(NS, "g");
    c.innerHTML = `<rect x="${x * PX - 9}" y="${y * PX - 9}" width="18" height="18" fill="#0d1114" stroke="#f0ad3e" stroke-width="2"/>` +
      `<text x="${x * PX}" y="${y * PX + 5}" text-anchor="middle" font="700 13px system-ui" fill="#f0ad3e" style="font:700 13px system-ui">${n}</text>`;
    svg.appendChild(c);
  }
  return svg;
}

const ROWS = [
  ["CT scanner", "Before the procedure, a chest CT is turned into a 3D airway map and the target nodule is marked.",
   "“Load CT” step. The demo always uses the bundled BronchSim CT-derived airway and 3 synthetic nodules."],
  ["Flexible scope", "A thin camera scope goes through the mouth into the airways. Its camera video is the main live signal.",
   "The scope view is rendered from the airway model; frames go to the server 4 times a second."],
  ["Robot arm", "The robot steers and pushes the scope in small, exact steps, and knows which commands it gave.",
   "Arrow keys and the Steer buttons: turn 15°, advance or retreat 5 mm. LungPilot also tracks the pose from these moves."],
  ["Navigation screen", "Software matches the camera picture to the CT map, shows where the scope is and which way to go.",
   "The LungPilot server: image matching (DINOv2), the airway map, and the arrows and route on screen."],
];

export function renderRealSetup(container) {
  const wrap = document.createElement("div");
  wrap.className = "real";
  const fig = document.createElement("div");
  fig.className = "real-art";
  fig.appendChild(toSvg(drawScene()));
  wrap.appendChild(fig);
  const table = document.createElement("table");
  table.className = "real-map";
  table.innerHTML = `<thead><tr><th></th><th>In a real robotic bronchoscopy</th><th>In this simulation</th></tr></thead><tbody>` +
    ROWS.map(([name, real, demo], i) => `<tr><th><span class="num">${i + 1}</span>${name}</th><td>${real}</td><td>${demo}</td></tr>`).join("") +
    `</tbody>`;
  wrap.appendChild(table);
  container.appendChild(wrap);
}
