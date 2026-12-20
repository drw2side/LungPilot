// 3D airway map, colored from Esra's coverage state (sent by the server with every estimate):
// teal ✓ visited, amber ? possible location, light gray · frontier (an opening passed but not entered),
// slate = unexplored, blue → route, violet ◎ target, white label = where the system thinks it is.
// The real BronchSim airway surface is drawn as a faint shell around the centerline tubes for context.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { loadAirway } from "/sim/src/airway-sim.js";

const COLORS = { visited: 0x2bc4b2, frontier: 0xc9d2d6, hidden: 0x4f5d65, candidate: 0xf0ad3e, route: 0x5aa9ff, target: 0xb892ff };
const CSS = { visited: "#2bc4b2", frontier: "#c9d2d6", hidden: "#8a979e", candidate: "#f0ad3e", route: "#5aa9ff", target: "#b892ff" };
const SYM = { visited: "✓", frontier: "·", hidden: "", candidate: "?", route: "→", target: "◎" };

// onPick: called with a branch id when a branch is clicked (null = not clickable).
export function createMap(container, graph, onPick = null, { labels: showLabels = true } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0); // the container's gradient shows through
  container.appendChild(renderer.domElement);
  const labels = new CSS2DRenderer();
  Object.assign(labels.domElement.style, { position: "absolute", top: "0", left: "0", pointerEvents: "none" });
  container.appendChild(labels.domElement);

  const scene = new THREE.Scene();
  const group = new THREE.Group();
  group.rotation.x = -Math.PI / 2; // graph z (superior) is screen up; viewed from the front, patient left on screen right
  scene.add(group);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334048, 1.6));
  const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 2000);
  const key = new THREE.DirectionalLight(0xffffff, 1.4);
  key.position.set(0.5, 1, 1);
  camera.add(key);
  scene.add(camera);

  const parent = Object.fromEntries(graph.branches.map(b => [b.id, b.parent]));
  const depth = (id) => (parent[id] ? 1 + depth(parent[id]) : 0);

  const meshes = {}, tags = {}, names = {}, codes = {}, depths = {};
  const box = new THREE.Box3();
  for (const b of graph.branches) {
    const pts = b.points.map(p => new THREE.Vector3(...p));
    pts.forEach(p => box.expandByPoint(p));
    const curve = new THREE.CatmullRomCurve3(pts);
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, Math.max(1.6, b.radius * 0.45), 12, false),
                                new THREE.MeshStandardMaterial({ color: COLORS.hidden, roughness: 0.55, metalness: 0.05 }));
    mesh.userData.branch = b.id;
    group.add(mesh);
    meshes[b.id] = mesh;
    names[b.id] = b.name;
    codes[b.id] = b.code ?? b.id;
    depths[b.id] = depth(b.id);
    const el = document.createElement("div");
    el.className = "label";
    const tag = new CSS2DObject(el);
    tag.position.copy(curve.getPoint(0.6));
    group.add(tag);
    tags[b.id] = el;
    if (!showLabels) el.style.display = "none";
  }

  // faint airway surface (same coordinates as the graph, see sim/airway_graph_mm.json)
  let shell = null;
  loadAirway().then(({ geometry }) => {
    shell = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xe0948c, transparent: true, opacity: 0.13,
      depthWrite: false, side: THREE.DoubleSide, roughness: 0.8 }));
    shell.renderOrder = 2;
    group.add(shell);
    applyReveal();
  }).catch(e => console.warn("airway surface not loaded", e));

  // patient orientation letters (R on screen left, L on screen right, as in a front view)
  const orient = (text, p) => { const el = document.createElement("div"); el.className = "orient"; el.textContent = text;
    const o = new CSS2DObject(el); o.position.copy(p); group.add(o); return el; };
  const mid = box.getCenter(new THREE.Vector3()), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const orients = [orient("R", new THREE.Vector3(mid.x - half.x - 12, mid.y, mid.z)),
                   orient("L", new THREE.Vector3(mid.x + half.x + 12, mid.y, mid.z))];

  // "you are here": a large scope-tip marker drawn on top of everything, with a cone for the view direction
  const estMarker = new THREE.Group();
  const onTop = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity });
  const tip = new THREE.Mesh(new THREE.SphereGeometry(4.2, 24, 24), onTop(0xffd23f));
  const halo = new THREE.Mesh(new THREE.SphereGeometry(4.2, 24, 24), onTop(0xffd23f, 0.35));
  const cone = new THREE.Mesh(new THREE.ConeGeometry(4.5, 16, 24).translate(0, 8 + 3, 0), onTop(0xffd23f, 0.75));
  for (const m of [halo, tip, cone]) { m.renderOrder = 20; estMarker.add(m); }

  // the path travelled so far: a bright dotted trail of the estimated tip positions
  const TRAIL_MAX = 3000;
  const trail = new THREE.InstancedMesh(new THREE.SphereGeometry(1.5, 10, 10), onTop(0xfff1a8, 0.85), TRAIL_MAX);
  trail.count = 0; trail.renderOrder = 15; trail.frustumCulled = false;
  const trailPts = [];
  const trailLineGeo = new THREE.BufferGeometry();
  const trailLine = new THREE.Line(trailLineGeo, new THREE.LineBasicMaterial({ color: 0xffd23f, depthTest: false, transparent: true, opacity: 0.9 }));
  trailLine.renderOrder = 14; trailLine.frustumCulled = false;
  group.add(trail, trailLine);
  const tmpM = new THREE.Matrix4();
  function addTrail(p) {
    const v = new THREE.Vector3(...p);
    const last = trailPts[trailPts.length - 1];
    if (last) {   // fill gaps so the trail reads as a continuous path
      const d = last.distanceTo(v);
      if (d < 1.5) return;
      if (d > 30) { trailPts.push(v); }   // a jump (e.g. after Lose tracking): no in-between dots
      else for (let k = 1; k <= Math.ceil(d / 2); k++) trailPts.push(last.clone().lerp(v, k / Math.ceil(d / 2)));
    } else trailPts.push(v);
    while (trailPts.length > TRAIL_MAX) trailPts.shift();
    trail.count = trailPts.length;
    trailPts.forEach((q, i) => trail.setMatrixAt(i, tmpM.makeTranslation(q.x, q.y, q.z)));
    trail.instanceMatrix.needsUpdate = true;
    trailLineGeo.setFromPoints(trailPts);
  }
  const truthMarker = new THREE.Mesh(new THREE.SphereGeometry(2.6, 16, 16),
                                     new THREE.MeshBasicMaterial({ color: 0xff4fd8, wireframe: true }));
  estMarker.visible = truthMarker.visible = false;
  group.add(estMarker, truthMarker);

  const center = mid.clone().applyEuler(group.rotation);
  const viewHalf = { w: half.x + 18, h: half.z + 8, d: half.y }; // screen width = graph x, screen height = graph z
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.autoRotateSpeed = 4;
  function resetView() {
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const dist = Math.max(viewHalf.h / t, viewHalf.w / (t * camera.aspect)) * 1.08 + viewHalf.d;
    camera.position.set(center.x, center.y, center.z + dist);
    controls.target.copy(center);
    controls.update();
  }
  resetView();

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    labels.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!touched) resetView(); // keep the whole tree in view until the user moves the camera
  }
  let touched = false;
  controls.addEventListener("start", () => { touched = true; });
  new ResizeObserver(resize).observe(container);
  resize();

  // click a branch to set the target
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  let downAt = null;
  if (onPick) {
    renderer.domElement.style.cursor = "pointer";
    renderer.domElement.addEventListener("pointerdown", e => { downAt = [e.clientX, e.clientY]; });
    renderer.domElement.addEventListener("pointerup", e => {
      if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) return; // was a drag
      const r = renderer.domElement.getBoundingClientRect();
      mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(mouse, camera);
      const hit = ray.intersectObjects(Object.values(meshes))[0];
      if (hit) onPick(hit.object.userData.branch);
    });
  }

  // reveal (used by the CT build animation): branches up to this generation are shown; Infinity = all
  let reveal = Infinity, shellOpacity = 0.13;
  function applyReveal() {
    for (const id of Object.keys(meshes)) meshes[id].visible = depths[id] <= reveal;
    for (const el of orients) el.style.visibility = reveal >= 0 || shellOpacity > 0 ? "" : "hidden";
    for (const id of Object.keys(tags)) if (showLabels) tags[id].style.visibility = depths[id] <= reveal ? "" : "hidden";
    if (shell) { shell.visible = shellOpacity > 0; shell.material.opacity = shellOpacity; }
  }

  let follow = true;
  const worldHere = new THREE.Vector3();
  (function loop(t = 0) {
    const pulse = 1 + 0.45 * (0.5 + 0.5 * Math.sin(t / 220));
    halo.scale.setScalar(pulse); halo.material.opacity = 0.45 - 0.25 * (pulse - 1) / 0.45;
    if (estMarker.visible && follow) {   // glide the view's center toward the scope, keeping the user's angle
      estMarker.getWorldPosition(worldHere);
      const d = worldHere.clone().sub(controls.target).multiplyScalar(0.06);
      if (d.lengthSq() > 1e-4) { controls.target.add(d); camera.position.add(d); }
    }
    controls.update(); renderer.render(scene, camera); labels.render(scene, camera); requestAnimationFrame(loop);
  })();

  const noduleMeshes = {};
  return {
    resetView() { touched = false; resetView(); },
    getTrail() { return trailPts.filter((_, i) => i % 2 === 0).slice(-800).map(v => v.toArray().map(x => +x.toFixed(1))); },
    setTrail(list) { this.clearTrail(); for (const p of list ?? []) addTrail(p); },
    clearTrail() { trailPts.length = 0; trail.count = 0; trailLineGeo.setFromPoints([]); },
    setFollow(on) { follow = on; if (!on) resetView(); },
    // generation: 0 = trachea only, 1 = main bronchi, ...; shell: airway surface opacity (0 hides it)
    setReveal(generation, shell = 0.13) { reveal = generation; shellOpacity = shell; applyReveal(); },
    setSpin(on) { controls.autoRotate = !!on; },
    setNodules(list) {
      for (const n of list) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(n.size_mm / 2, 24, 24),
                                 new THREE.MeshStandardMaterial({ color: 0xef6a63, transparent: true, opacity: 0.25, roughness: 0.6 }));
        m.position.set(...n.position);
        group.add(m);
        noduleMeshes[n.id] = m;
      }
    },
    // state: {cov: {id: {status, frontier, ...}}, candidates:Set, located, target, route:[], truth, here}
    update(state) {
      const onRoute = new Set(state.route || []);
      for (const id of Object.keys(meshes)) {
        const c = state.cov?.[id];
        let kind = c?.status === "visited" ? "visited" : c?.status === "uncertain" ? "candidate"
                 : c?.frontier ? "frontier" : "hidden";
        if (state.candidates.has(id)) kind = "candidate";
        if (onRoute.has(id) && id !== state.located) kind = "route";
        if (id === state.target) kind = "target";
        const mat = meshes[id].material;
        mat.color.setHex(COLORS[kind]);
        mat.emissive.setHex(kind === "visited" ? 0x0c4a43 : 0x000000);   // visited parts lit up
        tags[id].textContent = `${SYM[kind] ? SYM[kind] + " " : ""}${codes[id]}`;
        tags[id].title = names[id];
        tags[id].style.color = CSS[kind];

      }
      for (const [id, m] of Object.entries(noduleMeshes)) {
        m.visible = !!state.nodule;
        m.material.opacity = id === state.nodule || state.nodule === "*" ? 0.9 : 0.2; // "*" = show all (CT build preview)
      }
      // state.here: {position, direction?, name, approx}
      estMarker.visible = !!state.here;
      if (state.here) {
        if (!state.here.approx) addTrail(state.here.position);
        estMarker.position.set(...state.here.position);
        cone.visible = !!state.here.direction;
        if (state.here.direction) estMarker.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...state.here.direction).normalize());
      }
      truthMarker.visible = !!state.truth;
      if (state.truth) truthMarker.position.set(...state.truth.position);
    },
  };
}
