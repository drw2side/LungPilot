// LungPilot evaluation harness (Kayra). Compares three policies on the SAME hidden starts:
//   single  : one frame, no moves
//   random  : up to 3 random 15° look turns while the localizer says uncertain
//   active  : up to 3 turns, each the localizer's proposed_turn
// The simulator runs in headless Chrome; frames go to the LungPilot server (POST /eval/step).
// The true pose stays in this script and is only used for scoring.
//
//   .venv/bin/python -m uvicorn server.main:app --port 8000      (in another terminal)
//   node eval/run-eval.mjs --count 110 --seed 1
//
// Writes logs/eval-<time>.jsonl (one line per start x policy) and prints a summary table.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const { default: puppeteer } = await import(
  pathToFileURL(path.join(ROOT, "sim", "node_modules", "puppeteer-core", "lib", "puppeteer", "puppeteer-core.js")).href);
const { serve } = await import(pathToFileURL(path.join(ROOT, "sim", "scripts", "serve.mjs")).href);

const { values: o } = parseArgs({ options: {
  count: { type: "string", default: "110" }, seed: { type: "string", default: "1" },
  moves: { type: "string", default: "3" }, server: { type: "string", default: "http://localhost:8000" },
  policies: { type: "string", default: "single,random,active" },
} });
const COUNT = Number(o.count), SEED = Number(o.seed), MAX_MOVES = Number(o.moves);
const POLICIES = o.policies.split(",");
const TURNS = ["left", "right", "up", "down"];

let rngState = SEED * 7919 + 13;
const rand = () => { rngState = (rngState * 1103515245 + 12345) % 2147483648; return rngState / 2147483648; };

async function step(run, image, lastAction, reset, seq) {
  const r = await fetch(`${o.server}/eval/step`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ run, image, last_action: lastAction, reset, seq }) });
  if (!r.ok) throw new Error(`server said ${r.status}`);
  return r.json();
}

const sim = await serve();
const browser = await puppeteer.launch({ channel: "chrome", headless: true });
const outDir = path.join(ROOT, "logs");
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `eval-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`);
const out = fs.createWriteStream(outFile);
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(`http://localhost:${sim.address().port}/`);
  await page.waitForFunction("window.sim", { timeout: 30000 });
  const starts = await page.evaluate(async (n, seed) => (await import("./src/views.js")).evalStarts(sim.graph, n, seed), COUNT, SEED);

  let localizerName = "?";
  for (const [i, start] of starts.entries()) {
    for (const policy of POLICIES) {
      const run = `${policy}-${start.id}`;
      await page.evaluate((s) => sim.setPose(s), start);
      let img = await page.evaluate(() => sim.capture());
      let est = await step(run, img, null, true, 0);
      localizerName = est.localizer;
      const trace = [{ action: null, top: est.candidates[0]?.branch, uncertain: est.uncertain }];
      for (let m = 0; policy !== "single" && m < MAX_MOVES && est.uncertain; m++) {
        const turn = policy === "active" ? est.proposed_turn : TURNS[Math.floor(rand() * 4)];
        if (!turn) break; // the localizer has no turn to suggest
        const action = `turn_${turn}_15`;
        img = await page.evaluate((a) => { sim.apply(a); return sim.capture(); }, action);
        est = await step(run, img, action, false, m + 1);
        trace.push({ action, top: est.candidates[0]?.branch, uncertain: est.uncertain });
      }
      const top = est.candidates[0]?.branch ?? null;
      const outcome = est.uncertain || !top ? "unresolved" : top === start.branch_id ? "correct" : "wrong";
      out.write(JSON.stringify({ start: start.id, true_branch: start.branch_id, near_junction: start.near_junction,
        policy, outcome, final_top: top, top_was_right: top === start.branch_id, moves: trace.length - 1, trace }) + "\n");
    }
    process.stdout.write(`\r${i + 1} / ${starts.length} starts`);
  }
  out.end();

  // ---- summary ----
  const rows = fs.readFileSync(outFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  console.log(`\n\nLocalizer: ${localizerName}. Seed ${SEED}, ${starts.length} hidden starts, up to ${MAX_MOVES} moves.\n`);
  const table = (subset, label) => {
    console.log(label);
    console.log("policy    correct      wrong        unresolved   top-1 right (ignoring uncertain)  avg moves");
    for (const p of POLICIES) {
      const r = subset.filter((x) => x.policy === p), n = r.length;
      const c = (k) => r.filter((x) => x.outcome === k).length;
      const f = (k) => `${String(c(k)).padStart(3)}/${n}`.padEnd(13);
      const top = r.filter((x) => x.top_was_right).length;
      const mv = n ? (r.reduce((a, x) => a + x.moves, 0) / n).toFixed(2) : "-";
      console.log(`${p.padEnd(10)}${f("correct")}${f("wrong")}${f("unresolved")}${`${top}/${n}`.padEnd(34)}${mv}`);
    }
    console.log("");
  };
  table(rows.filter((x) => !x.near_junction), "Away from splits");
  table(rows.filter((x) => x.near_junction), "Near a split (names ambiguous; reported separately)");
  console.log(`Saved ${rows.length} rows to ${outFile}`);
} finally { await browser.close(); sim.close(); }
