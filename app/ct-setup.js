// Steps 1 and 2: "Load a chest CT" and "build the airway map". Proof of concept only:
// whichever file is chosen (it never leaves the browser), the map is the bundled BronchSim CT-derived airway.
// The slice pictures are drawn from that airway's centerlines, not read from the file.
import { createMap } from "./map.js";

const $ = (id) => document.getElementById(id);
const CT_EXT = /\.(zip|dcm|nii|nii\.gz|mha|nrrd)$/i;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const STAGES = [
  { text: "Reading CT slices", ms: 1600 },
  { text: "Segmenting the airway lumen", ms: 1500 },
  { text: "Extracting centerlines", ms: 1400 },
  { text: "Labeling branches, building the airway graph", ms: 1100 },
  { text: "Placing CT targets (synthetic nodules)", ms: 900 },
];

export async function createCtSetup({ graph, nodules, onDone }) {
  const sim = await (await fetch("/sim/airway_graph_mm.json")).json();
  const pts = sim.branches.flatMap(b => b.centerline.map(c => ({ x: c.p[0], y: c.p[1], z: c.p[2], r: c.r })));
  const ext = (k) => [Math.min(...pts.map(p => p[k])), Math.max(...pts.map(p => p[k]))];
  const [x0, x1] = ext("x"), [y0, y1] = ext("y"), [z0, z1] = ext("z");

  const preview = createMap($("preview"), graph, null, { labels: true });
  preview.setNodules(nodules);
  preview.update({ cov: {}, candidates: new Set(), located: null, target: null, nodule: null, route: [] });
  preview.setReveal(-1, 0);

  // ---------- synthetic axial slice ----------
  const cv = $("slice"), g = cv.getContext("2d"), W = cv.width, H = cv.height;
  const cx = W / 2, cy = H * 0.46, scale = (W * 0.42) / Math.max(x1 - x0, 1);
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  // fixed speckle so the "tissue" looks like CT noise without flickering
  const noise = document.createElement("canvas"); noise.width = W; noise.height = H;
  { const n = noise.getContext("2d"), img = n.createImageData(W, H);
    for (let i = 0; i < img.data.length; i += 4) { const v = Math.random() * 28; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
    n.putImageData(img, 0, 0); }

  function drawSlice(z, { highlight = false } = {}) {
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    g.save(); g.globalCompositeOperation = "lighter";
    ellipse(cx, cy + 8, W * 0.46, H * 0.36, "#5c5c5c");               // body
    g.restore();
    ellipse(cx - W * 0.2, cy, W * 0.17, H * 0.25, "#141414");          // right lung (screen left)
    ellipse(cx + W * 0.2, cy, W * 0.16, H * 0.24, "#141414");          // left lung
    ellipse(cx, cy + H * 0.25, W * 0.05, H * 0.045, "#d8d8d8");        // vertebra
    ellipse(cx - W * 0.03, cy - H * 0.08, W * 0.04, H * 0.04, "#7a7a7a"); // aorta / mediastinum
    g.globalCompositeOperation = "lighter"; g.drawImage(noise, 0, 0); g.globalCompositeOperation = "source-over";
    for (const p of pts) {
      if (Math.abs(p.z - z) > 0.7) continue;
      const sx = cx + (p.x - mx) * scale, sy = cy + (p.y - my) * scale * 0.9, sr = Math.max(1.5, p.r * scale);
      g.beginPath(); g.arc(sx, sy, sr, 0, Math.PI * 2);
      g.fillStyle = "#000"; g.fill();
      g.lineWidth = highlight ? 2.5 : 1.2; g.strokeStyle = highlight ? "#2bc4b2" : "#9a9a9a"; g.stroke();
    }
    g.fillStyle = "#cfd6d9"; g.font = "600 13px system-ui";
    g.fillText("R", 8, 18); g.fillText("L", W - 16, 18);
  }
  function ellipse(x, y, rx, ry, color) { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fillStyle = color; g.fill(); }
  drawSlice((z0 + z1) / 2);
  $("sliceCap").textContent = "Axial CT slice";

  // ---------- choosing a CT ----------
  let running = false;
  const input = $("ctFile"), drop = $("drop");
  input.onchange = () => input.files[0] && start(input.files[0]);
  drop.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("over"); if (e.dataTransfer.files[0]) start(e.dataTransfer.files[0]); });
  $("demoCt").onclick = () => start(null);
  $("startNav").onclick = () => onDone();

  async function start(file) {
    if (running) return;
    running = true;
    $("demoCt").disabled = true; drop.classList.add("busy");
    const mb = file ? (file.size / 1e6).toFixed(1) : null;
    $("ctName").textContent = file
      ? `${file.name} · ${mb} MB` + (CT_EXT.test(file.name) ? "" : " (not a usual CT format, the demo continues anyway)")
      : "Demo CT: BronchSim CT-derived airway";
    $("pipeline").hidden = false; $("buildDone").hidden = true;
    $("previewHint").textContent = "Building the airway map…";
    const list = $("stages");
    list.innerHTML = STAGES.map(s => `<li><span class="ic">○</span><span>${s.text}</span><span class="bar"><i></i></span></li>`).join("");
    preview.setReveal(-1, 0);
    preview.setSpin(0.004);

    for (const [i, s] of STAGES.entries()) {
      const li = list.children[i], bar = li.querySelector(".bar i");
      li.className = "run"; li.querySelector(".ic").textContent = "◐";
      const t0 = performance.now();
      while (true) {
        const f = Math.min(1, (performance.now() - t0) / s.ms);
        bar.style.width = `${f * 100}%`;
        animateStage(i, f);
        if (f >= 1) break;
        await sleep(30);
      }
      li.className = "done"; li.querySelector(".ic").textContent = "✓";
    }
    preview.setSpin(0);
    preview.resetView();
    $("stepCt").className = "done"; $("stepMap").className = "active";
    $("buildSummary").textContent = `Airway map ready: ${graph.branches.length} branches from the trachea to the lobar and segment openings, ${nodules.length} CT targets.`;
    $("buildDone").hidden = false;
    $("previewHint").textContent = "Drag to rotate the airway map.";
    $("demoCt").disabled = false; drop.classList.remove("busy");
    running = false;
  }

  function animateStage(i, f) {
    const z = z1 - f * (z1 - z0);
    if (i === 0) { drawSlice(z); $("sliceCap").textContent = `Axial CT slice · ${Math.round(f * 100)}% read`; }
    if (i === 1) { drawSlice(z, { highlight: true }); $("sliceCap").textContent = "Airway lumen found (teal)"; preview.setReveal(-1, 0.25 * f); }
    if (i === 2) { if (f === 0 || f >= 1) drawSlice(z1 - 0.35 * (z1 - z0), { highlight: true });  // end on the trachea level
      preview.setReveal(Math.floor(f * 4.99), 0.18); $("sliceCap").textContent = "Airway lumen found (teal)"; }
    if (i === 3) preview.setReveal(Infinity, 0.15);
    if (i === 4) preview.update({ cov: {}, candidates: new Set(), located: null, target: null, nodule: f > 0.2 ? "*" : null, route: [] });
  }
}
