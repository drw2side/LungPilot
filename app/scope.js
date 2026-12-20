// Scope camera view: adapts Egemen's BronchSim-based simulator (sim/src/airway-sim.js) to this page.
import { createAirwaySim } from "/sim/src/airway-sim.js";

export async function createScope(canvas) {
  const sim = await createAirwaySim(canvas);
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
  };
}
