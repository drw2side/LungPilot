// Scope camera view: adapts Egemen's BronchSim-based simulator (sim/src/airway-sim.js) to this page.
import { createAirwaySim } from "/sim/src/airway-sim.js";
import { createRefiner } from "/sim/src/refine.js";
import * as THREE from "three";

const REFINE_MAX_ERROR = 0.006; // Egemen's trust limit (sim/README.md)

export async function createScope(canvas) {
  const sim = await createAirwaySim(canvas);
  const refiner = await createRefiner();
  let last = performance.now();
  (function loop(now) {
    sim.render(Math.min(Math.max(now - last, 0) / 1000, 0.05)); // eases the picture toward the true pose
    last = now;
    requestAnimationFrame(loop);
  })(last);

  return {
    actions: sim.actions,
    applyAction: (name) => sim.apply(name),
    frame: () => sim.capture(),              // clean 448 px JPEG, same settings as the reference pictures
    truePose: () => sim.truePose(),          // evaluator, Reveal and fallback only
    randomPlacement: () => sim.randomStart(),
    setPose: (pose) => sim.setPose(pose),     // resume a saved session: {position, quaternion}
    // Exact pose from a frame and a rough pose {position, direction, up} (never the true pose).
    // Returns {position, direction, up, error} or null when the match is not trustworthy.
    async refine(image, rough) {
      const z = new THREE.Vector3(...rough.direction).negate().normalize();
      const y = new THREE.Vector3(...rough.up).normalize();
      const x = new THREE.Vector3().crossVectors(y, z).normalize();
      y.crossVectors(z, x);
      const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
      const r = await refiner(image, { position: rough.position, quaternion: q.toArray() });
      return r.error <= REFINE_MAX_ERROR ? r : null;
    },
  };
}
