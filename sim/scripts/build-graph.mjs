// Builds airway_graph_mm.json from BronchSim's centerlines, resampled to 1 mm.
// Uses the ORIGINAL model scale (mm), not BronchSim's on-screen 1.2x enlargement.
import fs from "node:fs";
import vm from "node:vm";
import * as THREE from "../vendor/three/three.module.min.js";
import { loadMesh } from "./mesh.mjs";

const root = new URL("../", import.meta.url), { wallDistance } = loadMesh();
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(new URL("vendor/bronchsim/airway.data.js", root), "utf8"), ctx);
const src = ctx.window.AIRWAY_DATA.branches;

const CODES = { b0: "Trachea", b1: "RMB", b2: "LMB", b3: "BI", b4: "RUL", b5: "LULB", b6: "LLL", b7: "RLL", b8: "RML", b9: "Lingula", b10: "LUL" };
const ANTERIOR = new THREE.Vector3(0, -1, 0);
const r3 = (v) => v.map((x) => Math.round(x * 1000) / 1000);

const branches = src.map((b) => {
  const pts = b.points.map((o) => new THREE.Vector3(...o.p));
  const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
  curve.arcLengthDivisions = 2000;
  const length = curve.getLength();
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const n = Math.ceil(length);
  let lastUp = ANTERIOR.clone();
  const centerline = Array.from({ length: n + 1 }, (_, i) => {
    const u = i / n, p = curve.getPointAt(u), d = curve.getTangentAt(u).normalize();
    // Screen "up" is the patient's front, kept perpendicular to travel.
    const up = ANTERIOR.clone().addScaledVector(d, -ANTERIOR.dot(d));
    if (up.length() < 0.2) up.copy(lastUp).addScaledVector(d, -lastUp.dot(d));
    up.normalize(); lastUp = up;
    const s = u * cum.at(-1);
    let k = 0; while (k < cum.length - 2 && cum[k + 1] < s) k++;
    const f = (s - cum[k]) / (cum[k + 1] - cum[k]);
    const r = b.points[k].r * (1 - f) + b.points[k + 1].r * f;
    return { s: +(u * length).toFixed(2), p: r3(p.toArray()), dir: r3(d.toArray()), up: r3(up.toArray()), r: +r.toFixed(3), wall: +wallDistance(r3(p.toArray())).toFixed(3) };   // r: BronchSim radius, wall: measured on the mesh
  });
  return {
    id: b.id, code: CODES[b.id], name: b.name, lobe: b.lobe,
    parent: src.find((x) => x.childNode === b.parentNode)?.id ?? null,
    children: src.filter((x) => x.parentNode === b.childNode).map((x) => x.id),
    start_node: b.parentNode, end_node: b.childNode, length_mm: +length.toFixed(2),
    segments: (b.segments ?? []).map((s) => ({ name: s.name, p: s.p })), centerline,
  };
});
const nodes = {};
for (const b of branches) {
  nodes[b.start_node] ??= { p: b.centerline[0].p };
  nodes[b.end_node] ??= { p: b.centerline.at(-1).p };
}
const out = {
  version: 1, units: "mm", axes: "+x patient left, +y posterior, +z superior",
  source: "BronchSim (Andrea Jonas, MD), CC BY 4.0, resampled to 1 mm", root: "b0", nodes, branches,
};
fs.writeFileSync(new URL("airway_graph_mm.json", root), JSON.stringify(out).replace(/\{"id":"b/g, '\n{"id":"b'));
for (const b of branches) console.log(b.id, b.code, b.length_mm + " mm", "parent", b.parent, "children", b.children.join(",") || "none");
