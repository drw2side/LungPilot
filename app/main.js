// LungPilot page: wires the scope view, the map and the server over one WebSocket.
// Message format: see server/protocol.py.
import { createScope } from "./scope.js";
import { createMap } from "./map.js";
import { createMinimap } from "./minimap.js";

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
let refining = false;

function sendFrame(action = null) {
  const s = seq++;
  const image = scope.frame();
  sentFrames.set(s, image);
  if (sentFrames.size > 20) sentFrames.delete(sentFrames.keys().next().value);
  send({ type: "frame", seq: s, image,
         last_action: action, true_pose: scope.truePose() }); // true_pose: evaluator only
  return new Promise((resolve) => { waiting.set(s, resolve); setTimeout(() => resolve(null), 3000); });
}
setInterval(() => { if (!state.finding) sendFrame(null); }, 1000 / SEND_HZ);

// Exact pose (Egemen's render-and-compare) once the branch is confirmed, for precise guidance steps.
// Uses only the frame and the localizer's rough pose. The server drops it as soon as the camera moves.
async function maybeRefine(msg) {
  if (refining || msg.pose_refined || !msg.located || !msg.rough_pose || !["localizer", "tracked"].includes(msg.pose_source)) return;
  const image = sentFrames.get(msg.seq);
  if (!image) return;
  refining = true;
  try {
    const r = await scope.refine(image, msg.rough_pose);
    if (r) send({ type: "refined_pose", seq: msg.seq, pose: { position: r.position, direction: r.direction, up: r.up } });
  } catch (e) { console.warn("refine failed", e); }
  finally { refining = false; }
}

// ---------- manual controls ----------
const KEYS = { ArrowLeft: "turn_left_15", ArrowRight: "turn_right_15", ArrowUp: "turn_up_15",
               ArrowDown: "turn_down_15", KeyW: "advance_5", KeyS: "retreat_5" };
window.addEventListener("keydown", (e) => {
  const a = KEYS[e.code];
  if (!a || state.finding) return;
  e.preventDefault();
  scope.applyAction(a);
  $("action").textContent = a;
  sendFrame(a);
});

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
for (const n of nodules) $("nodule").add(new Option(`${n.label} (${code(n.exit.branch)})`, n.id));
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
  if (!m) { st.textContent = state.lost ? "Tracking lost. Press Find me." : "Waiting for frames…"; st.className = "lost"; }
  else if (m.pose_source === "simulator") { st.textContent = `In ${code(m.located)} (simulator pose)`; st.className = "sure"; }
  else if (m.stuck) { st.textContent = `Still uncertain, looks stopped helping: turn back ${m.undo_turn}`; st.className = "uncertain"; }
  else if (m.looks_spent) { st.textContent = "Still uncertain: advance to get a new view"; st.className = "uncertain"; }
  else if (m.uncertain) { st.textContent = `Still uncertain${m.proposed_turn ? `, suggests looking ${m.proposed_turn}` : ""}`; st.className = "uncertain"; }
  else if (m.pose_source === "tracked") { st.textContent = `In ${code(m.located)} · tracked from ${m.tracked_moves} move(s)${m.pose_refined ? " · exact pose" : ""}`; st.className = "sure"; }
  else { st.textContent = `Located: ${code(m.located)}${m.pose_refined ? " · exact pose" : ""}`; st.className = "sure"; }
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
  });
}

function drawModePanel(m, ap) {
  const ct = !!state.nodule;
  $("ctBox").hidden = !ct; $("exploreBox").hidden = ct;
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
