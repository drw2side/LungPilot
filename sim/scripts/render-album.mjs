// Renders labeled pictures with your installed Chrome. Output goes to sim/data/ (ignored by git).
//   node scripts/render-album.mjs                                   first rough batch
//   node scripts/render-album.mjs --name full --spacing 2 --max-turn 30 --grid --backward
//   node scripts/render-album.mjs --eval 110 --seed 1 --name eval_v0
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import puppeteer from "puppeteer-core";
import { serve } from "./serve.mjs";

const { values: o } = parseArgs({ options: {
  name: { type: "string", default: "album_v0" }, spacing: { type: "string", default: "4" }, "max-turn": { type: "string", default: "15" },
  grid: { type: "boolean", default: false }, backward: { type: "boolean", default: false },
  eval: { type: "string" }, seed: { type: "string", default: "1" },
} });
if (!/^[\w-]+$/.test(o.name)) throw new Error("--name may only use letters, numbers, - and _");
const spacing = Number(o.spacing), maxTurn = Number(o["max-turn"]);
if (!Number.isInteger(spacing) || spacing < 1) throw new Error("--spacing must be a whole number of mm");
if (![15, 30, 45].includes(maxTurn)) throw new Error("--max-turn must be 15, 30 or 45");

const dir = path.join(fileURLToPath(new URL("../data/", import.meta.url)), o.name);
if (fs.existsSync(dir)) throw new Error(`${dir} already exists. Pick another --name, or delete it first.`);

const server = await serve(), t0 = Date.now();
let browser, page;
try {
  // Chrome can die partway through thousands of pictures on a small machine, so restart it regularly.
  const openPage = async () => {
    await browser?.close().catch(() => {});
    browser = await puppeteer.launch({ channel: "chrome", headless: true });
    page = await browser.newPage();
    page.on("pageerror", (e) => console.error("page error:", e.message));
    await page.goto(`http://localhost:${server.address().port}/`);
    await page.waitForFunction("window.sim", { timeout: 30000 });
  };
  await openPage();
  const views = await page.evaluate(async (a) => {
    const m = await import("./src/views.js");
    return a.eval ? m.evalStarts(sim.graph, a.eval, a.seed, a.backward) : m.albumViews(sim.graph, a);
  }, { spacing, maxTurn, cross: !o.grid, backward: o.backward, eval: Number(o.eval ?? 0), seed: Number(o.seed) });

  fs.mkdirSync(path.join(dir, "images"), { recursive: true });
  for (let i = 0; i < views.length; i += 25) {
    const batch = views.slice(i, i + 25);
    if (i > 0 && i % 1500 === 0) await openPage();
    const shoot = () => page.evaluate((b) => b.map((v) => { sim.setPose(v); return sim.capture(); }), batch);
    let shots;
    for (let attempt = 1; !shots; attempt++) {
      try { shots = await shoot(); }
      catch (e) { if (attempt === 4) throw e; console.error(`\nChrome stopped at picture ${i}, restarting it`); await openPage(); }
    }
    shots.forEach((s, k) => fs.writeFileSync(path.join(dir, "images", `${batch[k].id}.jpg`), Buffer.from(s.split(",")[1], "base64")));
    process.stdout.write(`\r${Math.min(i + 25, views.length)} / ${views.length}`);
  }
  // Test starts keep their answers in a file of their own, away from the pictures.
  fs.writeFileSync(path.join(dir, o.eval ? "truth.jsonl" : "views.jsonl"), views.map((v) => JSON.stringify({ image: `images/${v.id}.jpg`, ...v })).join("\n") + "\n");
  console.log(`\nSaved ${views.length} pictures to ${dir} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
} finally { await browser?.close().catch(() => {}); server.close(); }
