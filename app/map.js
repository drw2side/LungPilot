// 3D airway map, colored from Esra's coverage state (sent by the server with every estimate):
// teal ✓ visited, amber ? uncertain or candidate, gray · frontier (an opening passed but not entered),
// dark = not yet revealed, blue → route, violet ◎ target, ● where the system thinks it is.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";

const COLORS = { visited: 0x2bb3a3, frontier: 0x6b767c, hidden: 0x2a3236, candidate: 0xe3a33b, route: 0x5aa9ff, target: 0xb48cff };
const CSS = { visited: "#2bb3a3", frontier: "#9aa5ab", hidden: "#56616700", candidate: "#e3a33b", route: "#5aa9ff", target: "#b48cff" };
const SYM = { visited: "✓", frontier: "·", hidden: "", candidate: "?", route: "→", target: "◎" };

export function createMap(container, graph, onPick) {
  const w = container.clientWidth, h = container.clientHeight;
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(w, h);
  renderer.setClearColor(0x0c0f11);
  container.appendChild(renderer.domElement);
  const labels = new CSS2DRenderer();
  labels.setSize(w, h);
  Object.assign(labels.domElement.style, { position: "absolute", top: "0", pointerEvents: "none" });
  container.appendChild(labels.domElement);

  const scene = new THREE.Scene();
  const group = new THREE.Group();
  group.rotation.x = -Math.PI / 2; // graph z is up: show it as screen up
  scene.add(group);

  const meshes = {}, tags = {}, names = {}, codes = {};
  const box = new THREE.Box3();
  for (const b of graph.branches) {
    const pts = b.points.map(p => new THREE.Vector3(...p));
    pts.forEach(p => box.expandByPoint(p));
    const curve = new THREE.CatmullRomCurve3(pts);
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, Math.max(1, b.radius * 0.35), 8, false),
                                new THREE.MeshBasicMaterial({ color: COLORS.unexplored }));
    mesh.userData.branch = b.id;
    group.add(mesh);
    meshes[b.id] = mesh;
    names[b.id] = b.name;
    codes[b.id] = b.code ?? b.id;
    const el = document.createElement("div");
    el.className = "label";
    const tag = new CSS2DObject(el);
    tag.position.copy(curve.getPoint(0.6));
    group.add(tag);
    tags[b.id] = el;
  }
  const marker = new THREE.Mesh(new THREE.SphereGeometry(3, 16, 16), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  marker.visible = false;
  group.add(marker);

  const center = box.getCenter(new THREE.Vector3()).applyEuler(group.rotation);
  const size = box.getSize(new THREE.Vector3()).length();
  const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 500);
  camera.position.set(center.x, center.y, center.z + size * 1.1);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(center);
  controls.update();

  // click a branch to set the target
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  let downAt = null;
  renderer.domElement.addEventListener("pointerdown", e => { downAt = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener("pointerup", e => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) return; // was a drag
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(Object.values(meshes))[0];
    if (hit) onPick(hit.object.userData.branch);
  });

  (function loop() { controls.update(); renderer.render(scene, camera); labels.render(scene, camera); requestAnimationFrame(loop); })();

  const noduleMeshes = {};
  return {
    setNodules(list) {
      for (const n of list) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(n.size_mm / 2, 20, 20),
                                 new THREE.MeshBasicMaterial({ color: 0xe5605a, transparent: true, opacity: 0.25 }));
        m.position.set(...n.position);
        group.add(m);
        noduleMeshes[n.id] = m;
      }
    },
    // state: {cov: {id: {status, frontier, ...}}, candidates:Set, located, target, route:[], truth}
    update(state) {
      const onRoute = new Set(state.route || []);
      for (const id of Object.keys(meshes)) {
        const c = state.cov?.[id];
        let kind = c?.status === "visited" ? "visited" : c?.status === "uncertain" ? "candidate"
                 : c?.frontier ? "frontier" : "hidden";
        if (state.candidates.has(id)) kind = "candidate";
        if (onRoute.has(id) && id !== state.located) kind = "route";
        if (id === state.target) kind = "target";
        meshes[id].material.color.setHex(COLORS[kind]);
        const shown = kind !== "hidden";
        tags[id].textContent = shown ? `${id === state.located ? "● " : ""}${SYM[kind]} ${codes[id]}` : "";
        tags[id].style.display = shown ? "" : "none";
        tags[id].title = names[id];
        tags[id].style.color = CSS[kind];
        tags[id].style.fontWeight = id === state.located ? "700" : "400";
      }
      for (const [id, m] of Object.entries(noduleMeshes)) {
        m.visible = !!state.nodule;
        m.material.opacity = id === state.nodule ? 0.9 : 0.2;
      }
      marker.visible = !!state.truth;
      if (state.truth) marker.position.set(...state.truth.position);
    },
  };
}
