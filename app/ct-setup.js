// Steps 1 and 2: "Load a chest CT" and "build the airway map". Proof of concept:
// - A NIfTI file (.nii / .nii.gz) is really read in the browser: its slices are shown and the airway lumen is
//   marked per slice (air not connected to the outside). Other formats get slices drawn from the bundled airway.
// - Whatever the file, the airway map and targets are the bundled BronchSim airway and the 3 synthetic nodules.
//   The sample CT (demo/lungpilot_synthetic_chest_ct.nii.gz, made by demo/make_synthetic_ct.py) is built from
//   that same airway and nodules, so what the slices show matches the map.
// The file never leaves the browser.
import { createMap } from "./map.js";

const $ = (id) => document.getElementById(id);
const CT_EXT = /\.(zip|dcm|nii|nii\.gz|mha|nrrd)$/i;
const SAMPLE = "/demo/lungpilot_synthetic_chest_ct.nii.gz";
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const STAGES = [
  { text: "Reading CT slices", ms: 1200 },
  { text: "Segmenting the airway lumen", ms: 1000 },
  { text: "Extracting centerlines", ms: 900 },
  { text: "Labeling branches, building the airway graph", ms: 600 },
  { text: "Finding nodules (CT targets)", ms: 1500 },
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

  // ---------- reading a NIfTI volume ----------
  async function readNifti(blob) {
    let buf = await blob.arrayBuffer();
    const b0 = new Uint8Array(buf, 0, 2);
    if (b0[0] === 0x1f && b0[1] === 0x8b) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    const dv = new DataView(buf);
    if (dv.getInt32(0, true) !== 348) throw new Error("not a NIfTI-1 file");
    const [nx, ny, nz] = [1, 2, 3].map(i => dv.getInt16(40 + 2 * i, true));
    const [dx, dy, dz] = [1, 2, 3].map(i => dv.getFloat32(76 + 4 * i, true));
    const type = dv.getInt16(70, true), off = dv.getFloat32(108, true);
    const slope = dv.getFloat32(112, true) || 1, inter = dv.getFloat32(116, true) || 0;
    const T = { 2: Uint8Array, 4: Int16Array, 8: Int32Array, 16: Float32Array, 512: Uint16Array }[type];
    if (!T) throw new Error(`NIfTI data type ${type} not supported`);
    const data = new T(buf, off, nx * ny * nz);
    const sform = dv.getInt16(254, true) > 0 ? [280, 296, 312].map(o => [0, 1, 2, 3].map(k => dv.getFloat32(o + 4 * k, true))) : null;
    return { nx, ny, nz, dx: Math.abs(dx) || 1, dy: Math.abs(dy) || 1, dz: Math.abs(dz) || 1, data, slope, inter, sform };
  }
  // voxel k index of a graph point (graph x,y = -RAS x,y; see make_synthetic_ct.py), or null without a matching sform
  const toVoxel = (v, [x, y, z]) => v.sform && [(-x - v.sform[0][3]) / v.sform[0][0], (-y - v.sform[1][3]) / v.sform[1][1], (z - v.sform[2][3]) / v.sform[2][2]];

  function drawVolumeSlice(v, k, { segment = false, ring = null } = {}) {
    k = Math.max(0, Math.min(v.nz - 1, Math.round(k)));
    const { nx, ny } = v, base = k * nx * ny, img = new ImageData(nx, ny);
    const hu = (i) => v.data[base + i] * v.slope + v.inter;
    let air = null;
    if (segment) {   // air not connected to the outside of the body = airway lumen
      air = new Uint8Array(nx * ny);  // 1 = air, 2 = outside air
      for (let i = 0; i < nx * ny; i++) air[i] = hu(i) < -950 ? 1 : 0;
      const stack = [];
      for (let x = 0; x < nx; x++) stack.push(x, x + (ny - 1) * nx);
      for (let y = 0; y < ny; y++) stack.push(y * nx, y * nx + nx - 1);
      while (stack.length) { const i = stack.pop(); if (air[i] !== 1) continue; air[i] = 2;
        const x = i % nx; if (x > 0) stack.push(i - 1); if (x < nx - 1) stack.push(i + 1); if (i >= nx) stack.push(i - nx); if (i < nx * (ny - 1)) stack.push(i + nx); }
    }
    for (let i = 0; i < nx * ny; i++) {
      const g = Math.max(0, Math.min(255, (hu(i) + 1350) / 1500 * 255)); // lung window
      const o = i * 4;
      if (air?.[i] === 1) { img.data[o] = 43; img.data[o + 1] = 196; img.data[o + 2] = 178; }
      else img.data[o] = img.data[o + 1] = img.data[o + 2] = g;
      img.data[o + 3] = 255;
    }
    const tmp = document.createElement("canvas"); tmp.width = nx; tmp.height = ny;
    tmp.getContext("2d").putImageData(img, 0, 0);
    const w = nx * v.dx, h = ny * v.dy, sc = Math.min(W / w, H / h), dw = w * sc, dh = h * sc;
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    g.imageSmoothingEnabled = true;
    g.drawImage(tmp, (W - dw) / 2, (H - dh) / 2, dw, dh);
    if (ring) {
      g.beginPath(); g.arc((W - dw) / 2 + ring.i * v.dx * sc, (H - dh) / 2 + ring.j * v.dy * sc, ring.r * sc + 6, 0, Math.PI * 2);
      g.lineWidth = 2.5; g.strokeStyle = "#ef6a63"; g.stroke();
    }
    g.fillStyle = "#cfd6d9"; g.font = "600 13px system-ui"; g.fillText("R", 8, 18); g.fillText("L", W - 16, 18);
  }

  // ---------- choosing a CT ----------
  let running = false;
  const input = $("ctFile"), drop = $("drop");
  input.onchange = () => input.files[0] && start(input.files[0]);
  drop.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("over"); if (e.dataTransfer.files[0]) start(e.dataTransfer.files[0]); });
  $("demoCt").onclick = async () => {
    const r = await fetch(SAMPLE);
    start(r.ok ? new File([await r.blob()], SAMPLE.split("/").pop()) : null);
  };
  $("skipCt").onclick = () => onDone(null);

  let vol = null;
  async function start(file) {
    if (running) return;
    running = true;
    $("demoCt").disabled = true; drop.classList.add("busy");
    vol = null;
    let info = "";
    if (file && /\.nii(\.gz)?$/i.test(file.name)) {
      try { vol = await readNifti(file); info = ` · ${vol.nx}×${vol.ny}×${vol.nz} voxels, ${vol.dx.toFixed(1)} mm`; }
      catch (e) { info = ` · could not read it (${e.message}), showing the demo slices`; }
    } else if (file && !CT_EXT.test(file.name)) info = " · not a usual CT format, the demo continues anyway";
    $("ctName").textContent = file ? `${file.name} · ${(file.size / 1e6).toFixed(1)} MB${info}` : "Demo CT: BronchSim CT-derived airway";
    $("pipeline").hidden = false; $("buildDone").hidden = true; $("previewEmpty").hidden = true;
    $("previewHint").textContent = "Building the airway map…";
    const list = $("stages");
    list.innerHTML = STAGES.map(s => `<li><span class="ic">○</span><span>${s.text}</span><span class="bar"><i></i></span></li>`).join("");
    preview.setReveal(-1, 0);
    preview.setSpin(true);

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
    preview.setSpin(false);
    preview.resetView();
    $("stepCt").className = "done"; $("stepMap").className = "active";
    $("buildSummary").textContent = `Airway map ready: ${graph.branches.length} branches from the trachea to the lobar and segment openings.`;
    showFindings();
    $("buildDone").hidden = false;
    $("previewHint").textContent = "Drag to rotate the airway map. Hover a finding to see it.";
    $("demoCt").disabled = false; drop.classList.remove("busy");
    running = false;
    // go straight to the simulation, aimed at the first finding (the others can be picked there)
    await sleep(1800);
    onDone(nodules[0].id);
  }

  // slice index for a graph z (falls back to a fraction of the stack)
  const kAt = (zWorld, frac) => (vol.sform ? toVoxel(vol, [0, 0, zWorld])[2] : frac * (vol.nz - 1));
  function animateStage(i, f) {
    const z = z1 - f * (z1 - z0);
    if (vol) {
      const kTop = kAt(z1 + 10, 0.95), kBot = kAt(z0 - 10, 0.25);
      if (i === 0) { drawVolumeSlice(vol, kTop + f * (kBot - kTop)); $("sliceCap").textContent = `Axial CT slice ${Math.round(kTop + f * (kBot - kTop)) + 1} of ${vol.nz}`; }
      if (i === 1) { drawVolumeSlice(vol, kTop + f * (kBot - kTop), { segment: true }); $("sliceCap").textContent = "Airway lumen found (teal)"; preview.setReveal(-1, 0.25 * f); }
      if (i === 2 && (f === 0 || f >= 1)) drawVolumeSlice(vol, kAt(z1 - 0.35 * (z1 - z0), 0.7), { segment: true });
    } else {
      if (i === 0) { drawSlice(z); $("sliceCap").textContent = `Axial CT slice · ${Math.round(f * 100)}% read`; }
      if (i === 1) { drawSlice(z, { highlight: true }); $("sliceCap").textContent = "Airway lumen found (teal)"; preview.setReveal(-1, 0.25 * f); }
      if (i === 2 && (f === 0 || f >= 1)) drawSlice(z1 - 0.35 * (z1 - z0), { highlight: true });
    }
    if (i === 2) preview.setReveal(Math.floor(f * 4.99), 0.18);
    if (i === 3) preview.setReveal(Infinity, 0.15);
    if (i === 4) {
      const n = nodules[Math.min(nodules.length - 1, Math.floor(f * nodules.length))];
      showNodule(n.id);
    }
  }

  // one finding: highlight it on the map and, with a readable volume, show its slice with a red ring
  function showNodule(id) {
    const n = nodules.find(x => x.id === id);
    preview.update({ cov: {}, candidates: new Set(), located: null, target: n ? n.exit.branch : null, nodule: id ?? "*", route: [] });
    if (!n) return;
    const v = vol && toVoxel(vol, n.position);
    if (v) { drawVolumeSlice(vol, v[2], { ring: { i: v[0], j: v[1], r: n.size_mm / 2 / vol.dx } }); $("sliceCap").textContent = `${n.label}`; }
    else $("sliceCap").textContent = n.label;
  }

  function showFindings() {
    const box = $("findings");
    box.innerHTML = "";
    nodules.forEach((n, i) => {
      const li = document.createElement("li");
      li.innerHTML = `<div><b>${i + 1}. ${n.label}</b><span class="small">${n.segment} · ${n.exit.wall_mm} mm beyond the airway, reached from ${graph.branches.find(b => b.id === n.exit.branch)?.code ?? n.exit.branch}</span></div>`;
      const go = document.createElement("button");
      go.textContent = "Navigate to it";
      go.onclick = () => onDone(n.id);
      li.appendChild(go);
      li.onmouseenter = () => showNodule(n.id);
      li.onfocus = () => showNodule(n.id);
      box.appendChild(li);
    });
    box.onmouseleave = () => showNodule(null);
    showNodule(null);
  }
}
