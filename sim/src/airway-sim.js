// LungPilot airway simulator. Draws only the scope image: no labels, no HUD.
// Airway model and centerlines adapted from BronchSim (CC BY 4.0), see sim/README.md.
import * as THREE from "three";
import { FOV_DEG, STEP_MM, TOP_MARGIN_MM, TURN_DEG, evalStarts, orientation } from "./views.js";

const CAPTURE_PX = 448;
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);

// The model holds one mesh with plain buffers, so no glTF loader is needed.
function parseGlb(buf) {
  const dv = new DataView(buf), jsonLen = dv.getUint32(12, true);
  const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const read = (i) => {
    const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView];
    const at = 28 + jsonLen + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const size = a.type === "VEC3" ? 3 : 1, T = a.componentType === 5126 ? Float32Array : Uint32Array;
    return new THREE.BufferAttribute(new T(buf.slice(at, at + a.count * size * 4)), size);
  };
  const prim = gltf.meshes[0].primitives[0], g = new THREE.BufferGeometry();
  g.setAttribute("position", read(prim.attributes.POSITION));
  g.setAttribute("normal", read(prim.attributes.NORMAL));
  g.setIndex(read(prim.indices));
  return g;
}

// "no-cache" still uses the saved copy, but asks first if it changed, so old data never meets new code.
const load = async (path) => { const r = await fetch(new URL(path, import.meta.url), { cache: "no-cache" }); if (!r.ok) throw new Error(`Could not load ${path}: ${r.status}`); return r; };
let assets;
/** The airway graph and mesh, downloaded once. */
export const loadAirway = () => assets ??= Promise.all([
  load("../airway_graph_mm.json").then((r) => r.json()), load("../assets/airway.glb").then((r) => r.arrayBuffer()),
]).then(([graph, glb]) => ({ graph, geometry: parseGlb(glb) }));

// The model is cut open at the top of the trachea (its only hole), so looking up showed the black
// background through a jagged opening. This closed tube continues the trachea upward, a bit wider than
// the cut so its rim hides the seam, narrowing and closed at the far end, where the light fades to dark.
const TOP = { p: [-6.8, 47.1, 88.2], up: [0.05, -0.44, 0.896], r: 13.5, length: 45, rEnd: 7 };
function topCap(material) {
  const m = new THREE.Group();
  const tube = new THREE.CylinderGeometry(TOP.rEnd, TOP.r, TOP.length, 48, 8, true);   // y axis, narrower toward the top
  tube.translate(0, TOP.length / 2 - 3, 0);                                            // start 3 mm inside the cut
  // a long pointed end instead of a flat lid, so it fades into the dark like a real airway going on
  const end = new THREE.CylinderGeometry(0.01, TOP.rEnd, 30, 48, 6, true).translate(0, TOP.length - 3 + 15, 0);
  m.add(new THREE.Mesh(tube, material), new THREE.Mesh(end, material));
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...TOP.up).normalize());
  m.position.fromArray(TOP.p);
  return m;
}

/** One scope view. Everything that affects how a picture looks is set here, so all renders match. */
export function createScopeView(canvas, size, geometry) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(size, size, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x060101);
  const camera = new THREE.PerspectiveCamera(FOV_DEG, 1, 0.1, 400);
  const lamp = new THREE.PointLight(0xfff0e6, 26, 0, 0.95);   // scope light; gentle falloff stands in for a real scope's auto exposure
  lamp.position.set(0.4, 0.4, 0);
  camera.add(lamp);
  scene.add(camera, new THREE.AmbientLight(0xffc8bc, 0.12));
  const wall = new THREE.MeshStandardMaterial({ color: 0xd98078, roughness: 0.5, side: THREE.DoubleSide });
  scene.add(new THREE.Mesh(geometry, wall));
  scene.add(topCap(wall));
  return { renderer, scene, camera };
}

export async function createAirwaySim(canvas, { size = 896 } = {}) {
  const { graph, geometry } = await loadAirway();
  const { renderer, scene, camera } = createScopeView(canvas, size, geometry);

  const points = graph.branches.flatMap((b) => b.centerline.slice(b.parent ? 0 : TOP_MARGIN_MM).map((c) => ({ ...c, b, v: new THREE.Vector3(...c.p) })));
  const pose = { p: new THREE.Vector3(), q: new THREE.Quaternion() };   // the true pose
  const placePose = (pt, yaw, pitch, backward) => { pose.p.copy(pt.v); pose.q.copy(orientation(pt, yaw, pitch, backward)); snap(); };
  const snap = () => { camera.position.copy(pose.p); camera.quaternion.copy(pose.q); };

  // Every centerline point carries a ball that fits inside the airway. Staying inside one of those balls,
  // minus the scope's size, keeps the tip off the walls. `r` is too big in the upper trachea, so the
  // distance to the wall measured on the mesh is the upper limit.
  const room = (pt) => Math.min(pt.r - Math.min(1, pt.r * 0.4), (pt.wall ?? pt.r) - 0.4);
  function keepInside(p) {
    let best = null, gap = Infinity;
    for (const pt of points) { const g = pt.v.distanceTo(p) - room(pt); if (g < gap) { gap = g; best = pt; } }
    if (gap > 0) p.sub(best.v).setLength(room(best)).add(best.v);
    return gap > 0;
  }
  /** Moves along the view direction. Returns true if the tip touched a wall. */
  function move(mm) {
    const n = Math.ceil(Math.abs(mm) / 0.25), step = new THREE.Vector3(0, 0, -mm / n).applyQuaternion(pose.q);
    let touched = false;
    for (let i = 0; i < n; i++) { pose.p.add(step); touched = keepInside(pose.p) || touched; }
    return touched;
  }
  function turn(yawDeg, pitchDeg) {
    const r = THREE.MathUtils.degToRad;
    pose.q.multiply(new THREE.Quaternion().setFromAxisAngle(Y, r(yawDeg))).multiply(new THREE.Quaternion().setFromAxisAngle(X, r(pitchDeg))).normalize();
  }
  const actions = {
    [`turn_left_${TURN_DEG}`]: () => turn(TURN_DEG, 0), [`turn_right_${TURN_DEG}`]: () => turn(-TURN_DEG, 0),
    [`turn_up_${TURN_DEG}`]: () => turn(0, TURN_DEG), [`turn_down_${TURN_DEG}`]: () => turn(0, -TURN_DEG),
    [`advance_${STEP_MM}`]: () => move(STEP_MM), [`retreat_${STEP_MM}`]: () => move(-STEP_MM),
  };

  const small = document.createElement("canvas");
  small.width = small.height = CAPTURE_PX;
  const ctx = small.getContext("2d");
  ctx.imageSmoothingQuality = "high";

  const sim = {
    graph, actions: Object.keys(actions),
    /** Runs one named command, for example "turn_left_15". */
    apply(name) { if (!actions[name]) throw new Error(`Unknown action ${name}`); return actions[name](); },
    move, turn,
    /** Puts the scope on a centerline, s millimeters into a branch (id or code). */
    placeAt(branch, s = 0, { yaw = 0, pitch = 0, backward = false } = {}) {
      const own = points.filter((pt) => pt.b.id === branch || pt.b.code === branch);
      if (!own.length) throw new Error(`Unknown branch ${branch}`);
      placePose(own.reduce((a, c) => (Math.abs(c.s - s) < Math.abs(a.s - s) ? c : a)), yaw, pitch, backward);
    },
    setPose({ position, quaternion }) { pose.p.fromArray(position); pose.q.fromArray(quaternion).normalize(); snap(); },
    /** Jumps to a hidden random spot: any branch equally likely, off center, and clear of the splits where names are ambiguous. */
    randomStart() {
      const seed = Math.floor(Math.random() * 2 ** 32);
      const starts = evalStarts(graph, graph.branches.length * 8, seed).filter((v) => !v.near_junction);
      const branches = [...new Set(starts.map((v) => v.branch_id))];
      const pick = (list) => list[Math.floor(Math.random() * list.length)];
      const branch = pick(branches);
      sim.setPose(pick(starts.filter((v) => v.branch_id === branch)));
    },
    /** Hidden truth, for the evaluator and Reveal only. Never send this to the localizer. */
    truePose() {
      const near = points.reduce((a, c) => { const d = c.v.distanceTo(pose.p); return d < a.d - 1e-6 ? { d, c } : a; }, { d: Infinity }).c;
      return {
        position: pose.p.toArray(), direction: new THREE.Vector3(0, 0, -1).applyQuaternion(pose.q).toArray(),
        up: new THREE.Vector3(0, 1, 0).applyQuaternion(pose.q).toArray(),
        quaternion: pose.q.toArray(), branch: near.b.code, branch_id: near.b.id, s_mm: near.s,
      };
    },
    /** Clean 448 px JPEG from the exact pose. The album uses this same function. */
    capture(quality = 0.9) {
      const p = camera.position.clone(), q = camera.quaternion.clone();
      snap(); renderer.render(scene, camera);
      ctx.drawImage(canvas, 0, 0, CAPTURE_PX, CAPTURE_PX);
      camera.position.copy(p); camera.quaternion.copy(q); renderer.render(scene, camera);
      return small.toDataURL("image/jpeg", quality);
    },
    /** Where the drawn view is right now, for check-walls.mjs. */
    viewPosition: () => camera.position.toArray(),
    /** Draws the screen view, easing toward the true pose. Call once per animation frame. */
    render(dt = 1 / 60) {
      const k = 1 - Math.exp(-14 * dt);
      // Far behind (a hidden tab, or very fast moves): jump. Easing would cut straight through the walls.
      if (camera.position.distanceTo(pose.p) > 2 * STEP_MM) snap();
      else { camera.position.lerp(pose.p, k); camera.quaternion.slerp(pose.q, k); keepInside(camera.position); }
      renderer.render(scene, camera);
    },
  };
  sim.placeAt(graph.root, TOP_MARGIN_MM);
  return sim;
}
