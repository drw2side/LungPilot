// Drives the real simulator at random and checks that neither the true position nor the drawn view leaves the airway.
//   node scripts/check-walls.mjs [drives] [seed]
import puppeteer from "puppeteer-core";
import { loadMesh } from "./mesh.mjs";
import { serve } from "./serve.mjs";

const drives = Number(process.argv[2] ?? 60), seed = Number(process.argv[3] ?? 1);
const { inside } = loadMesh();
const server = await serve(), browser = await puppeteer.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.waitForFunction("window.sim", { timeout: 30000 });
  const seen = await page.evaluate(async (drives, seed) => {
    const { createAirwaySim } = await import("./src/airway-sim.js");
    const sim = await createAirwaySim(document.createElement("canvas"), { size: 16 });   // own copy, so the page's loop does not move it
    let a = seed; const rnd = () => ((a = (a * 48271) % 2147483647) / 2147483647);
    const out = { tip: [], view: [] }, turns = sim.actions.filter((x) => x.startsWith("turn")), rows = sim.graph.branches;
    const look = (n) => { for (let k = 0; k < n; k++) { sim.render(0.016); out.view.push(sim.viewPosition()); } };
    // 1. Push straight into the walls, all the way round, along every branch.
    for (const b of rows) for (let s = b.parent ? 0 : 8; s < b.length_mm; s += b.parent ? 8 : 4) for (let yaw = 0; yaw < 360; yaw += 60) {
      sim.placeAt(b.id, s);
      sim.placeAt(b.id, s, { yaw }); out.tip.push((sim.move(15), sim.truePose().position));
      sim.placeAt(b.id, s, { pitch: yaw }); out.tip.push((sim.move(15), sim.truePose().position));
    }
    // 2. Random drives. The page draws late now and then, as in a hidden tab, and the view has to catch up.
    for (let d = 0; d < drives; d++) {
      const b = rows[d % rows.length], late = 1 + Math.floor(rnd() * 25);
      sim.placeAt(b.id, rnd() * b.length_mm);
      for (let i = 1; i <= 50; i++) {
        const r = rnd();
        sim.apply(r < 0.3 ? turns[Math.floor(rnd() * 4)] : r < 0.9 ? "advance_5" : "retreat_5");
        out.tip.push(sim.truePose().position);
        if (i % late === 0) look(8);
      }
    }
    return out;
  }, drives, seed);
  let bad = 0;
  for (const [name, list] of Object.entries(seen)) {
    const out = list.filter((p) => !inside(p));
    bad += out.length;
    console.log(`${name.padEnd(5)} outside the airway: ${out.length} of ${list.length}`, out[0] ? `first at ${out[0].map((x) => x.toFixed(1))}` : "");
  }
  process.exitCode = bad ? 1 : 0;
} finally { await browser.close(); server.close(); }
