// LungPilot page: wires the scope view, the map and the server over one WebSocket.
// Message format: see server/protocol.py.
import { createScope } from "./scope.js";
import { createMap } from "./map.js";
import { createMinimap } from "./minimap.js";
import { createCtSetup } from "./ct-setup.js";
import { renderRealSetup } from "./real-setup.js";
import { renderSessions, saveSession } from "./sessions.js";

const SEND_HZ = 4;
const $ = (id) => document.getElementById(id);
const graph = await (await fetch("/graph")).json();
const NAME = Object.fromEntries(graph.branches.map(b => [b.id, b.name]));
const CODE = Object.fromEntries(graph.branches.map(b => [b.id, b.code ?? b.id]));
const code = (id) => CODE[id] ?? id ?? "none";
const nodules = await (await fetch("/nodules")).json();  // synthetic CT targets, see server/nodules.py

const state = {
  est: null,            // latest estimate message
  visited: new Set(),
  target: null,
  lost: false,
  fallback: false,
  revealed: null,       // last reveal message, until the next Lose tracking
  finding: false,
  nodule: null,         // CT target mode: id of the picked nodule; null = explore all
  started: false,       // false while on the Load CT / airway map steps: no frames are sent
};
const noduleById = Object.fromEntries(nodules.map(n => [n.id, n]));

const scope = await createScope($("scope"));
const map = createMap($("map"), graph, (branch) => {
  state.target = state.target === branch ? null : branch;
  send({ type: "set_target", branch: state.target });
  redraw();
});
const minimap = createMinimap($("minimap"), graph);
map.setNodules(nodules);

// ---------- socket ----------
let socket, seq = 0;
const waiting = new Map(); // seq -> resolve, for Find me steps
function send(msg) { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg)); }

function connect() {
  socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  socket.onopen = () => {
    $("conn").textContent = "Connected to server"; $("conn").className = "conn ok";
    send({ type: "set_fallback", on: state.fallback });
    send({ type: "set_target", branch: state.target });
    send({ type: "set_mode", nodule: state.nodule });
  };
  socket.onclose = () => { $("conn").textContent = "Disconnected, retrying…"; $("conn").className = "conn"; setTimeout(connect, 1000); };
  socket.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === "estimate") {
      state.est = msg;
      state.visited = new Set(msg.visited);
      if (!msg.uncertain && msg.located) state.lost = false;
      waiting.get(msg.seq)?.(msg); waiting.delete(msg.seq);
      maybeRefine(msg);
      redraw();
    } else if (msg.type === "reveal") {
      state.revealed = msg; redraw();
    } else if (msg.type === "record_ok") {
      $("recInfo").textContent = msg.on ? `Saving to ${msg.dir}` : "";
    }
  };
}
connect();

const sentFrames = new Map(); // seq -> image, kept briefly for refinement
let refining = false, lastRefined = null;
// middle of each branch, for "somewhere in this branch" when only the branch is known
const MID = Object.fromEntries(graph.branches.map(b => [b.id, b.points[Math.floor(b.points.length / 2)]]));
// Where to draw "you are here": the system's own estimate, never the hidden truth (except in fallback mode).
function hereFor(m) {
  if (!m?.located || m.uncertain || state.lost) return null;
  const name = `${code(m.located)}${NAME[m.located] && NAME[m.located] !== code(m.located) ? " · " + NAME[m.located] : ""}`;
  if (m.pose_source === "simulator") { const t = scope.truePose(); return { position: t.position, direction: t.direction, name }; }
  const p = m.pose_refined && lastRefined ? lastRefined : m.rough_pose;
  if (p?.position) return { position: p.position, direction: p.direction, name };
  return MID[m.located] ? { position: MID[m.located], name, approx: true } : null;
}

function sendFrame(action = null) {
  const s = seq++;
  const image = scope.frame();
  sentFrames.set(s, image);
  if (sentFrames.size > 20) sentFrames.delete(sentFrames.keys().next().value);
  send({ type: "frame", seq: s, image,
         last_action: action, true_pose: scope.truePose() }); // true_pose: evaluator only
  return new Promise((resolve) => { waiting.set(s, resolve); setTimeout(() => resolve(null), 3000); });
}
setInterval(() => { if (state.started && !state.finding) sendFrame(null); }, 1000 / SEND_HZ);

// Exact pose (Egemen's render-and-compare) once the branch is confirmed, for precise guidance steps.
// Uses only the frame and the localizer's rough pose. The server drops it as soon as the camera moves.
async function maybeRefine(msg) {
  if (refining || msg.pose_refined || !msg.located || !msg.rough_pose || !["localizer", "tracked"].includes(msg.pose_source)) return;
  const image = sentFrames.get(msg.seq);
  if (!image) return;
  refining = true;
  try {
    const r = await scope.refine(image, msg.rough_pose);
    if (r) { lastRefined = r; send({ type: "refined_pose", seq: msg.seq, pose: { position: r.position, direction: r.direction, up: r.up } }); }
  } catch (e) { console.warn("refine failed", e); }
  finally { refining = false; }
}

// ---------- manual controls ----------
const KEYS = { ArrowLeft: "turn_left_15", ArrowRight: "turn_right_15", ArrowUp: "turn_up_15",
               ArrowDown: "turn_down_15", KeyW: "advance_5", KeyS: "retreat_5" };
function doAction(a) {
  if (!state.started || state.finding) return;
  scope.applyAction(a);
  $("action").textContent = a;
  sendFrame(a);
}
window.addEventListener("keydown", (e) => {
  const a = KEYS[e.code];
  if (!a || e.target.closest?.("select, input[type=file]") || e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  doAction(a);
});
for (const b of document.querySelectorAll("[data-act]")) b.onclick = () => doAction(b.dataset.act);

// Retract: hold R (or the Retract button) to pull the scope back slowly, like withdrawing a real scope.
// It is a run of ordinary 5 mm retreat moves, so the server's move tracking stays exact; the tip is kept
// inside the airway by the simulator. It stops when released or when the scope cannot go back further.
let retractTimer = null;
function startRetract() {
  if (retractTimer || !state.started || state.finding) return;
  $("retract").classList.add("on");
  let last = scope.truePose().position, still = 0;   // local stop check only; never sent to the localizer
  const step = () => {
    if (!state.started || state.finding) return stopRetract();
    doAction("retreat_5");
    const p = scope.truePose().position;
    still = Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) < 0.5 ? still + 1 : 0;
    last = p;
    if (still >= 2) stopRetract();
  };
  step();
  retractTimer = setInterval(step, 450);
}
function stopRetract() { clearInterval(retractTimer); retractTimer = null; $("retract").classList.remove("on"); }
window.addEventListener("keydown", (e) => { if (e.code === "KeyR" && !e.repeat && !e.metaKey && !e.ctrlKey && !e.target.closest?.("select, input")) { e.preventDefault(); startRetract(); } });
window.addEventListener("keyup", (e) => { if (e.code === "KeyR") stopRetract(); });
addEventListener("blur", stopRetract);
$("retract").addEventListener("pointerdown", (e) => { e.preventDefault(); startRetract(); });
for (const ev of ["pointerup", "pointerleave", "pointercancel"]) $("retract").addEventListener(ev, stopRetract);

// ---------- Lose tracking / Find me / Reveal ----------
$("lose").onclick = () => {
  scope.randomPlacement();
  state.lost = true; state.revealed = null; state.est = null;
  send({ type: "lost" });
  $("action").textContent = "none";
  redraw();
};

async function findMe(maxMoves) {
  state.finding = true; redraw();
  let msg = await sendFrame(null);
  for (let i = 0; i < maxMoves && msg?.uncertain && (msg.proposed_turn || msg.undo_turn); i++) {
    const a = `turn_${msg.proposed_turn ?? msg.undo_turn}_15`;   // turn back when looks stopped helping
    scope.applyAction(a);
    $("action").textContent = `${a} (Find me)`;
    await new Promise(r => setTimeout(r, 600)); // let the viewer see the move
    msg = await sendFrame(a);
  }
  state.finding = false; redraw();
}
$("find1").onclick = () => findMe(1);
$("find3").onclick = () => findMe(3);
$("reveal").onclick = () => send({ type: "reveal" });
$("clearTarget").onclick = () => { state.target = null; send({ type: "set_target", branch: null }); redraw(); };
// ---------- mode: explore all / CT target ----------
// ---------- steps: Load CT -> airway map -> navigate ----------
function showNav(on) {
  state.started = on;
  $("setup").hidden = on; $("nav").hidden = !on;
  $("newSession").hidden = !on;
  $("stepCt").className = on ? "done" : "active";
  $("stepMap").className = on ? "done" : "";
  $("stepNav").className = on ? "active" : "";
}
// The mode is fixed for a run: to change it, start a new session (a fresh page and server session).
$("newSession").onclick = () => {
  if (confirm("Start a new session? The current run (visited branches, target) is reset.")) location.reload();
};
let ctLoaded = false;   // CT target mode needs a CT (sample or file); Explore all never does
function setCtLoaded(on) {
  ctLoaded = on;
  $("ctTab").classList.toggle("off", !on);
  $("ctTab").querySelector("input").disabled = !on;
  $("ctTab").title = on ? "Navigate to a nodule found on the CT" : "Load a CT on the Start screen to get targets";
}
setCtLoaded(false);
// ---------- recent sessions (browser only) ----------
let run = null;   // the record of this run, saved every few seconds while navigating
function saveRun() {
  if (!run || !state.started) return;
  const ap = state.nodule && state.est?.approach?.nodule === state.nodule ? state.est.approach : null;
  const pose = scope.truePose();
  Object.assign(run, {
    updated: Date.now(), mode: state.nodule ? "ct" : "explore", nodule: state.nodule,
    visited: [...new Set([...run.visitedBefore, ...state.visited])], total: graph.branches.length,
    reached: run.reached || !!ap?.reached, toGo: ap?.to_exit_mm ?? run.toGo ?? null,
    pose: { position: pose.position, quaternion: pose.quaternion },
    trail: map.getTrail(),
  });
  const { visitedBefore, ...rec } = run;
  saveSession(rec);
}
setInterval(saveRun, 3000);
addEventListener("pagehide", saveRun);
function beginRun(prev = null, ctFile = null) {
  run = prev ? { ...prev, visitedBefore: prev.visited ?? [] }
             : { id: Date.now(), started: Date.now(), visitedBefore: [], ctFile };
}
renderSessions({ nodules, onResume: (r) => {
  const ct = r.mode === "ct";
  if (ct) setCtLoaded(true);
  document.querySelector(`input[name="mode"][value="${ct ? "ct" : "explore"}"]`).checked = true;
  if (ct) $("nodule").value = r.nodule;
  if (r.pose) scope.setPose(r.pose);
  map.setTrail(r.trail);
  beginRun(r);
  showNav(true);
  setMode();
  if (r.visited?.length) $("resumeNote").textContent = `Resumed. Visited before: ${r.visited.length} of ${r.total} branches. The checklist below counts again from here.`;
}});

await createCtSetup({ graph, nodules, onDone: (noduleId) => {
  if (noduleId) setCtLoaded(true);
  beginRun(null, noduleId ? $("ctName").textContent.split(" · ")[0] : null);
  // a finding picked on the CT step opens CT target mode for it; otherwise Explore all
  document.querySelector(`input[name="mode"][value="${noduleId ? "ct" : "explore"}"]`).checked = true;
  if (noduleId) $("nodule").value = noduleId;
  showNav(true);
  setMode();
} });
renderRealSetup($("realModal"));
$("realBtn").onclick = () => $("realDialog").showModal();
$("realClose").onclick = () => $("realDialog").close();

// ---------- map view: 3D / schematic ----------
for (const r of document.querySelectorAll('input[name="view"]')) r.onchange = () => {
  const tree = document.querySelector('input[name="view"]:checked').value === "tree";
  $("map").hidden = tree; $("minimap").toggleAttribute("hidden", !tree); // SVG has no .hidden property $("resetView").hidden = tree;
};
$("resetView").onclick = () => map.resetView();
$("follow").onchange = (e) => map.setFollow(e.target.checked);

for (const n of nodules) $("nodule").add(new Option(`${n.label} (${code(n.exit.branch)})`, n.id));
// findings from CT as cards in the CT target panel
nodules.forEach((n, i) => {
  const li = document.createElement("li");
  li.dataset.id = n.id; li.tabIndex = 0;
  li.innerHTML = `<div><b>${i + 1}. ${n.label}</b><span class="small">${n.segment} · reached from ${code(n.exit.branch)}</span></div>`;
  li.onclick = () => { $("nodule").value = n.id; setMode(); };
  li.onkeydown = (e) => { if (e.key === "Enter") li.onclick(); };
  $("ctFindings").appendChild(li);
});
function setMode() {
  const ct = document.querySelector('input[name="mode"]:checked').value === "ct";
  state.nodule = ct ? $("nodule").value : null;
  state.target = null;
  send({ type: "set_mode", nodule: state.nodule });
  redraw();
}
for (const r of document.querySelectorAll('input[name="mode"]')) r.onchange = setMode;
$("nodule").onchange = setMode;

$("fallback").onchange = (e) => { state.fallback = e.target.checked; send({ type: "set_fallback", on: state.fallback }); redraw(); };
$("record").onchange = (e) => send({ type: "record", on: e.target.checked });

// ---------- display ----------
const ARROW_ROT = { up: 0, right: 90, down: 180, left: 270, back: 180 };

let lastMap = null;
function summaryText(s) {
  if (!s) return "";
  const v = s.visited;
  const n = s.branches;
  return v != null && n != null ? `(${v} of ${n} branches)` : "";
}

function redraw() {
  const m = state.est;
  const list = $("candidates");
  list.innerHTML = "";
  for (const c of m?.candidates ?? []) {
    const li = document.createElement("li");
    li.innerHTML = `${code(c.branch)} <span class="small">${NAME[c.branch] ?? ""}</span> <span class="score">similarity ${c.score.toFixed(3)}</span>`;
    list.appendChild(li);
  }
  const st = $("status");
  if (!m) { st.textContent = state.lost ? "Tracking lost. Press Find me." : "Waiting for frames…"; st.className = "status lost"; }
  else if (m.pose_source === "simulator") { st.textContent = `In ${code(m.located)} (simulator pose)`; st.className = "status sure"; }
  else if (m.stuck) { st.textContent = `Still uncertain, looks stopped helping: turn back ${m.undo_turn}`; st.className = "status uncertain"; }
  else if (m.looks_spent) { st.textContent = "Still uncertain: advance to get a new view"; st.className = "status uncertain"; }
  else if (m.uncertain) { st.textContent = `Still uncertain${m.proposed_turn ? `, suggests looking ${m.proposed_turn}` : ""}`; st.className = "status uncertain"; }
  else if (m.pose_source === "tracked") { st.textContent = `In ${code(m.located)} · tracked from ${m.tracked_moves} move(s)${m.pose_refined ? " · exact pose" : ""}`; st.className = "status sure"; }
  else { st.textContent = `Located: ${code(m.located)}${m.pose_refined ? " · exact pose" : ""}`; st.className = "status sure"; }
  $("reason").textContent = m?.reason ?? "";

  // overlay: amber "look" arrow while uncertain, teal step arrow when guiding
  const arrow = $("arrow"), g = $("guidance");
  const ap = state.nodule && m?.approach?.nodule === state.nodule ? m.approach : null;
  let dir = null, text = null, look = false;
  if (m?.stuck && m.undo_turn) { dir = m.undo_turn; text = `${m.stuck_reason === "wall" ? "Facing a wall" : "Looks not helping"}: look ${dir} to turn back`; look = true; }
  else if (m?.looks_spent) { text = "Not sure here: steer toward an opening, then advance 5 mm"; look = true; }
  else if (m?.uncertain && m.proposed_turn) { dir = m.proposed_turn; text = `Look ${dir} to tell them apart`; look = true; }
  else if (ap?.reached) { text = "✓ Biopsy position reached"; }
  else if (m?.step) { dir = m.step.turn ?? "up"; text = m.step.text; }
  arrow.toggleAttribute("hidden", !dir);   // SVG elements have no .hidden property
  arrow.classList.toggle("nodule", !!(ap?.final && !look));
  g.classList.toggle("reached", !!ap?.reached && !look);
  const cd = $("countdown");
  cd.hidden = !ap || look || state.lost;
  if (ap) cd.textContent = ap.confirming ? `Close to the biopsy point · confirming position from the picture` : ap.reached ? `Nodule centre ${ap.to_nodule_mm} mm from the tip · ${ap.angle_deg}° off axis`
    : ap.final ? `Final approach · aim at the nodule (${ap.angle_deg}° off) · ${ap.to_exit_mm} mm to biopsy point`
    : `${ap.to_exit_mm} mm to biopsy point`;
  if (dir) arrow.style.transform = `translate(-50%,-50%) rotate(${ARROW_ROT[dir]}deg)`;
  arrow.classList.toggle("look", look);
  g.hidden = !text; g.textContent = text ?? ""; g.classList.toggle("look", look);
  $("lostBanner").hidden = !state.lost;
  drawModePanel(m, ap);

  // reveal result
  const r = state.revealed, box = $("revealBox");
  box.hidden = !r;
  if (r) {
    box.className = `reveal ${r.outcome}`;
    const words = { correct: "Correct", wrong: "Wrong", unresolved: "Unresolved (still uncertain)" };
    box.textContent = `${words[r.outcome]}. True branch: ${code(r.true_branch)}. Estimate: ${code(r.estimate)}. ` +
      `Moves: ${r.moves}.` + (r.route.length > 1 ? ` Route: ${r.route.map(code).join(" → ")}.` : "");
  }

  for (const id of ["find1", "find3", "lose", "reveal"]) $(id).disabled = state.finding;

  const showTruth = state.fallback || !!r;
  const cov = Object.fromEntries((m?.map?.branches ?? lastMap?.branches ?? []).map(b => [b.id, b]));
  if (m?.map) lastMap = m.map;
  const route = r?.route?.length ? r.route : (m?.route ?? []);
  minimap.update(lastMap, { route, target: state.target });
  $("covSummary").textContent = lastMap ? summaryText(lastMap.summary) : "";
  map.update({
    cov,
    candidates: new Set(m?.uncertain ? m.candidates.map(c => c.branch) : []),
    located: m?.located ?? null,
    target: state.target ?? (state.nodule ? noduleById[state.nodule].exit.branch : null),
    nodule: state.nodule,
    route,
    truth: showTruth ? scope.truePose() : null,
    here: hereFor(m),
  });
}

function drawModePanel(m, ap) {
  const ct = !!state.nodule;
  $("ctBox").hidden = !ct; $("exploreBox").hidden = ct; $("nodule").hidden = !ct;
  $("modeTitle").textContent = ct ? "CT target" : "Explore all";
  $("modeLabel").textContent = ct ? "Mode: CT target" : "Mode: Explore all (no CT)";
  $("modeLabel").classList.toggle("ct", ct);
  for (const li of $("ctFindings").children) li.classList.toggle("on", li.dataset.id === state.nodule);
  if (ct) {
    const n = noduleById[state.nodule];
    $("ctInfo").textContent = `Synthetic nodule, centre ${n.exit.wall_mm} mm from the airway, ` +
      `reached from ${code(n.exit.branch)} (${n.segment}). ` +
      (ap ? (ap.reached ? "Biopsy position reached." : `${ap.to_exit_mm} mm to go.`) : "Locate the scope to start guidance.");
    return;
  }
  const list = $("checklist");
  list.innerHTML = "";
  let done = 0;
  for (const b of graph.branches) {
    const v = state.visited.has(b.id);
    done += v;
    const li = document.createElement("li");
    li.className = v ? "done" : "";
    li.innerHTML = `${v ? "☑" : "☐"} ${code(b.id)}` + (b.segments?.length ? `<span class="segs">${b.segments.map(x => x.split(": ")[1]).join(", ")}</span>` : "");
    li.title = b.name;
    list.appendChild(li);
  }
  $("exploreSummary").textContent = done === graph.branches.length
    ? `All ${done} branches visited. Every segment opening has been seen.`
    : `${done} of ${graph.branches.length} branches visited. Guidance leads to the nearest unvisited branch.`;
}
redraw();
