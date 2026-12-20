// Scope camera view. Builds a stand-in airway (tubes along the centerlines) from Esra's graph file.
// Egemen's BronchSim mesh replaces buildAirway(); keep applyAction / truePose / randomPlacement.
import * as THREE from "three";

export const TURN = Math.PI / 12; // 15°
export const STEP = 5;            // mm per advance (graph units, assumed mm)

export function createScope(canvas, graph) {
  const renderer = new THREE.WebGLRenderer({ canvas, preserveDrawingBuffer: true, antialias: true });
  renderer.setSize(640, 640, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x100404);
  scene.fog = new THREE.Fog(0x200808, 5, 160);
  const camera = new THREE.PerspectiveCamera(80, 1, 0.3, 1000);
  camera.add(new THREE.PointLight(0xffe0d0, 2.5, 0, 0));
  scene.add(camera, new THREE.AmbientLight(0x402020));

  const mat = new THREE.MeshStandardMaterial({ color: 0xc8706a, roughness: 0.7, side: THREE.BackSide });
  for (const b of graph.branches) {
    const curve = new THREE.CatmullRomCurve3(b.points.map(p => new THREE.Vector3(...p)));
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 48, b.radius, 24, false), mat));
  }

  const start = graph.branches.find(b => !b.parent);
  function place(pos, dir) {
    camera.position.copy(pos);
    camera.up.set(0, 1, 0);
    camera.lookAt(pos.clone().add(dir));
  }
  const p0 = new THREE.Vector3(...start.points[0]), p1 = new THREE.Vector3(...start.points[1]);
  place(p0.clone(), p1.clone().sub(p0).normalize());

  const actions = {
    turn_left_15: () => camera.rotateY(TURN),
    turn_right_15: () => camera.rotateY(-TURN),
    turn_up_15: () => camera.rotateX(TURN),
    turn_down_15: () => camera.rotateX(-TURN),
    advance_5: () => camera.translateZ(-STEP),
    retreat_5: () => camera.translateZ(STEP),
  };

  return {
    camera,
    actions: Object.keys(actions),
    applyAction(name) { actions[name]?.(); renderer.render(scene, camera); },
    render() { renderer.render(scene, camera); },
    truePose() {
      const d = new THREE.Vector3(); camera.getWorldDirection(d);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
      return { position: camera.position.toArray(), direction: d.toArray(), up: up.toArray() };
    },
    // Hidden random start for Lose tracking: random branch, random point, heading roughly down the branch.
    randomPlacement() {
      const b = graph.branches[Math.floor(Math.random() * graph.branches.length)];
      const i = Math.floor(Math.random() * (b.points.length - 1));
      const a = new THREE.Vector3(...b.points[i]), c = new THREE.Vector3(...b.points[i + 1]);
      const pos = a.clone().lerp(c, 0.25 + Math.random() * 0.5);
      place(pos, c.clone().sub(a).normalize());
      camera.rotateY((Math.random() - 0.5) * Math.PI / 3);
      camera.rotateX((Math.random() - 0.5) * Math.PI / 6);
      renderer.render(scene, camera);
    },
  };
}
