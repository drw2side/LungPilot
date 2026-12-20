// LungPilot mode test (Kayra): follows ONLY the on-screen instructions, like a user would.
//   CT target : from each trachea start, try to reach each synthetic nodule ("Biopsy position reached").
//   Explore   : from each trachea start, follow "nearest unvisited" guidance; count branches visited.
// The simulator runs in headless Chrome; frames go to the server (POST /eval/step) with the localizer.
// Exact-pose refinement (sim/src/refine.js) runs here from the frame and the rough pose, as in the page.
// The true pose is used only to score: true branch at the end, distance to the nodule.
//
//   .venv/bin/python -m uvicorn server.main:app --port 8000      (in another terminal)
//   node eval/run-modes.mjs --seed 2 --starts 10
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const { default: puppeteer } = await import(
  pathToFileURL(path.join(ROOT, "sim", "node_modules", "puppeteer-core", "lib", "puppeteer", "puppeteer-core.js")).href);
const { serve } = await import(pathToFileURL(path.join(ROOT, "sim", "scripts", "serve.mjs")).href);

const { values: o } = parseArgs({ options: {
  seed: { type: "string", default: "2" }, starts: { type: "string", default: "10" },
  frames: { type: "string", default: "160" }, explore_frames: { type: "string", default: "400" },
  server: { type: "string", default: "http://localhost:8000" }, modes: { type: "string", default: "ct,explore" },
} });
const SEED = Number(o.seed), N = Number(o.starts), MAX = Number(o.frames), MAX_EXPLORE = Number(o.explore_frames);

async function step(body) {
  const r = await fetch(`${o.server}/eval/step`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`server said ${r.status}`);
  return r.json();
}

// What a user would press for one message. Returns a list of actions (may be empty = just look again).
function actionsFor(est) {
  if (est.stuck && est.undo_turn) return [`turn_${est.undo_turn}_15`];
  if (est.uncertain && est.proposed_turn) return [`turn_${est.proposed_turn}_15`];
  if (est.looks_spent) return ["advance_5"];            // "steer toward an opening, then advance 5 mm"
  const s = est.step;
  if (!s) return [];
  if (s.turn === "back") return ["retreat_5"];
  const a = [];
  if (s.turn) for (let k = 0; k < Math.round(s.angle / 15); k++) a.push(`turn_${s.turn}_15`);
  if (s.advance_mm) a.push("advance_5");
  return a;
}

const nodules = await (await fetch(`${o.server}/nodules`)).json();
const sim = await serve();
const browser = await puppeteer.launch({ channel: "chrome", headless: true });
const outFile = path.join(ROOT, "logs", `modes-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
const out = fs.createWriteStream(outFile);
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(`http://localhost:${sim.address().port}/`);
  await page.waitForFunction("window.sim", { timeout: 30000 });
  await page.evaluate(async () => {
    const THREE = await import("three");
    const refiner = await (await import("./src/refine.js")).createRefiner();
    window.refineRough = async (image, rough) => {   // same as app/scope.js
      const z = new THREE.Vector3(...rough.direction).negate().normalize();
      const y = new THREE.Vector3(...rough.up).normalize();
      const x = new THREE.Vector3().crossVectors(y, z).normalize();
      y.crossVectors(z, x);
      const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
      const r = await refiner(image, { position: rough.position, quaternion: q.toArray() });
      return r.error <= 0.006 ? { position: r.position, direction: r.direction, up: r.up } : null;
    };
  });
  const all = await page.evaluate(async (seed) => (await import("./src/views.js")).evalStarts(sim.graph, 110, seed), SEED);
  const starts = all.filter((s) => s.branch_id === "b0").slice(0, N);

  // Runs one guided attempt. Returns the final estimate and counts.
  async function attempt(run, start, nodule, maxFrames, done) {
    await page.evaluate((s) => sim.setPose(s), start);
    let seq = 0, img = await page.evaluate(() => sim.capture());
    let est = await step({ run, image: img, last_action: null, reset: true, seq: seq++, nodule });
    let moves = 0, refines = 0;
    while (seq < maxFrames && !done(est)) {
      if (est.located && est.rough_pose && !est.pose_refined && ["localizer", "tracked"].includes(est.pose_source)) {
        const pose = await page.evaluate((i, r) => window.refineRough(i, r), img, est.rough_pose);
        if (pose) {
          refines++;
          est = await step({ run, image: img, last_action: null, seq: seq++, refined: { seq: seq - 2, pose } });
          if (done(est)) break;
        }
      }
      const acts = actionsFor(est);
      if (!acts.length) { est = await step({ run, image: img, last_action: null, seq: seq++ }); continue; }
      for (const a of acts) {
        img = await page.evaluate((x) => { sim.apply(x); return sim.capture(); }, a);
        est = await step({ run, image: img, last_action: a, seq: seq++ });
        moves++;
      }
    }
    return { est, frames: seq, moves, refines, truth: await page.evaluate(() => sim.truePose()) };
  }

  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const summary = { ct: {}, explore: [] };
  if (o.modes.includes("ct")) {
    for (const n of nodules) {
      summary.ct[n.id] = [];
      for (const s of starts) {
        const r = await attempt(`ct-${n.id}-${s.id}`, s, n.id, MAX, (e) => e.approach?.reached);
        const reached = !!r.est.approach?.reached;
        const trueDist = dist(r.truth.position, n.exit.position);
        const row = { mode: "ct", nodule: n.id, start: s.id, reached, true_dist_to_exit_mm: +trueDist.toFixed(1),
          claimed_dist_mm: r.est.approach?.to_exit_mm ?? null, frames: r.frames, moves: r.moves, refines: r.refines,
          last_guidance: r.est.guidance ?? r.est.reason };
        out.write(JSON.stringify(row) + "\n");
        summary.ct[n.id].push(row);
        process.stdout.write(`\rct ${n.id} ${s.id}: ${reached ? "reached" : "not reached"} (true ${trueDist.toFixed(1)} mm)        `);
      }
    }
  }
  if (o.modes.includes("explore")) {
    for (const s of starts) {
      const r = await attempt(`ex-${s.id}`, s, null, MAX_EXPLORE, (e) => (e.visited?.length ?? 0) >= 11);
      const row = { mode: "explore", start: s.id, visited: r.est.visited?.length ?? 0, frames: r.frames, moves: r.moves,
        refines: r.refines, last_guidance: r.est.guidance ?? r.est.reason };
      out.write(JSON.stringify(row) + "\n");
      summary.explore.push(row);
      process.stdout.write(`\rexplore ${s.id}: ${row.visited}/11 in ${row.frames} frames        `);
    }
  }
  out.end();

  console.log(`\n\nSeed ${SEED}, ${starts.length} trachea starts. CT cap ${MAX} frames, explore cap ${MAX_EXPLORE}.`);
  for (const [id, rows] of Object.entries(summary.ct)) {
    const ok = rows.filter((x) => x.reached);
    const med = (a) => a.length ? a.sort((p, q) => p - q)[Math.floor(a.length / 2)] : "-";
    console.log(`CT ${id.padEnd(14)} reached ${ok.length}/${rows.length}` +
      `  median frames ${med(ok.map((x) => x.frames))}` +
      `  true distance at "reached": median ${med(ok.map((x) => x.true_dist_to_exit_mm))} mm, max ${ok.length ? Math.max(...ok.map((x) => x.true_dist_to_exit_mm)) : "-"} mm`);
  }
  if (summary.explore.length) {
    const v = summary.explore.map((x) => x.visited);
    console.log(`Explore all: branches visited per run ${v.join(", ")} (of 11); all 11 in ${v.filter((x) => x >= 11).length}/${v.length}`);
  }
  console.log(`Saved to ${outFile}`);
} finally { await browser.close(); sim.close(); }
