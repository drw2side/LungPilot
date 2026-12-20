// Measures how exact render-and-compare is. Input: one JSON line per test start, with its candidate album views,
// { image, position, direction, up, branch_id, near_junction, candidates: [{ branch_id, position, quaternion }] }.
//   node scripts/check-refine.mjs data/refine_input.jsonl
import fs from "node:fs";
import puppeteer from "puppeteer-core";
import { serve } from "./serve.mjs";

const rows = fs.readFileSync(process.argv[2], "utf8").trim().split("\n").map((l) => JSON.parse(l));
const server = await serve(), browser = await puppeteer.launch({ channel: "chrome", headless: true });
const mm = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
const deg = (a, b) => (Math.acos(Math.max(-1, Math.min(1, a.reduce((s, x, i) => s + x * b[i], 0)))) * 180) / Math.PI;
const at = (list, q) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * q)];
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.waitForFunction("window.sim", { timeout: 30000 });
  await page.evaluate(async () => { window.refine = await (await import("./src/refine.js")).createRefiner(); });
  const out = [];
  for (const [i, r] of rows.entries()) {
    const image = `data:image/jpeg;base64,${fs.readFileSync(r.image).toString("base64")}`;
    // Only the picture and the candidates go to the page. The true pose stays here for scoring.
    const tries = await page.evaluate(async (im, cs) => { const t = []; for (const c of cs) { const t0 = performance.now(); t.push({ ...(await refine(im, c)), ms: performance.now() - t0 }); } return t; }, image, r.candidates);
    const pick = tries.reduce((a, t, k) => (t.error < tries[a].error ? k : a), 0);
    out.push({ ...r, pick, tries, before: mm(r.candidates[0].position, r.position), after: mm(tries[0].position, r.position), best: mm(tries[pick].position, r.position),
      turn: deg(tries[pick].direction, r.direction), roll: deg(tries[pick].up, r.up) });
    if (i % 10 === 9) process.stderr.write(`\r${i + 1} / ${rows.length}`);
  }
  const show = (name, l) => console.log(`${name.padEnd(44)} middle ${at(l, 0.5).toFixed(2)}   90% under ${at(l, 0.9).toFixed(2)}`);
  console.log(`\n${out.length} starts, ${rows[0].candidates.length} candidates each`);
  show("Position error, best album view (mm)", out.map((o) => o.before));
  show("Position error, that view refined (mm)", out.map((o) => o.after));
  show("Position error, best of all candidates (mm)", out.map((o) => o.best));
  show("Direction error, best of all (degrees)", out.map((o) => o.turn));
  show("Up error, best of all (degrees)", out.map((o) => o.roll));
  show("Time per candidate (ms)", out.flatMap((o) => o.tries.map((t) => t.ms)));
  const right = (f) => out.filter((o) => f(o) === o.branch_id).length;
  console.log(`Branch right: album match ${right((o) => o.candidates[0].branch_id)}/${out.length}, after refining all candidates ${right((o) => o.candidates[o.pick].branch_id)}/${out.length}`);
  for (const lim of [1, 2, 5]) console.log(`Within ${lim} mm: ${out.filter((o) => o.best <= lim).length}/${out.length}`);
  fs.writeFileSync(process.argv[2].replace(/\.jsonl$/, "_result.jsonl"), out.map((o) => JSON.stringify({ ...o, tries: o.tries.map((t) => ({ error: t.error, position: t.position, quaternion: t.quaternion })) })).join("\n") + "\n");
} finally { await browser.close(); server.close(); }
