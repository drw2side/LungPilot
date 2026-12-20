// LungPilot page: placeholder scope view + WebSocket loop to the server.
// The scene here is a stand-in tube; Egemen's BronchSim view replaces buildPlaceholderAirway().
import * as THREE from "three";

const SEND_HZ = 4;           // frames sent to the server per second
const TURN = Math.PI / 12;   // 15° per key press
const STEP = 0.5;            // advance per key press (scene units)

// ---------- scene ----------
const canvas = document.getElementById("scope");
const renderer = new THREE.WebGLRenderer({ canvas, preserveDrawingBuffer: true, antialias: true });
renderer.setSize(640, 640, false);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x200808, 1, 30);
scene.background = new THREE.Color(0x100404);
const camera = new THREE.PerspectiveCamera(80, 1, 0.05, 100);
const light = new THREE.PointLight(0xffe0d0, 40, 20);
camera.add(light);
scene.add(camera);
scene.add(new THREE.AmbientLight(0x402020));

function buildPlaceholderAirway() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xc8706a, roughness: 0.7, side: THREE.BackSide });
  const tube = (pts, r) => {
    const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 64, r, 24, false), mat));
  };
  tube([[0, 0, 5], [0, 0, -10], [0, 0, -18]], 1.4);          // trachea
  tube([[0, 0, -17], [2, -0.5, -24], [4, -1, -32]], 1.0);    // right main
  tube([[0, 0, -17], [-2.5, -0.3, -25], [-5, -0.5, -33]], 0.9); // left main
}
buildPlaceholderAirway();
camera.position.set(0, 0, 3);

// ---------- controls ----------
let lastAction = null;
window.addEventListener("keydown", (e) => {
  const actions = {
    ArrowLeft: ["turn_left_15", () => camera.rotateY(TURN)],
    ArrowRight: ["turn_right_15", () => camera.rotateY(-TURN)],
    ArrowUp: ["turn_up_15", () => camera.rotateX(TURN)],
    ArrowDown: ["turn_down_15", () => camera.rotateX(-TURN)],
    KeyW: ["advance_5", () => camera.translateZ(-STEP)],
    KeyS: ["retreat_5", () => camera.translateZ(STEP)],
  };
  const a = actions[e.code];
  if (!a) return;
  e.preventDefault();
  a[1]();
  lastAction = a[0];
  document.getElementById("action").textContent = lastAction;
});

function loop() { renderer.render(scene, camera); requestAnimationFrame(loop); }
loop();

// ---------- server link ----------
const conn = document.getElementById("conn");
let socket, seq = 0;

function connect() {
  socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  socket.onopen = () => { conn.textContent = "Connected to server"; conn.className = "conn ok"; };
  socket.onclose = () => { conn.textContent = "Disconnected, retrying…"; conn.className = "conn"; setTimeout(connect, 1000); };
  socket.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === "estimate") showEstimate(msg);
  };
}
connect();

function truePose() {
  const d = new THREE.Vector3(); camera.getWorldDirection(d);
  return { position: camera.position.toArray(), direction: d.toArray() };
}

setInterval(() => {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify({
    type: "frame",
    seq: seq++,
    image: canvas.toDataURL("image/jpeg", 0.8),
    last_action: lastAction,
    true_pose: truePose(),   // evaluator only, the server never gives it to the localizer
  }));
  lastAction = null;
}, 1000 / SEND_HZ);

document.getElementById("reset").onclick = () => socket?.send(JSON.stringify({ type: "reset" }));

// ---------- display ----------
function showEstimate(msg) {
  const list = document.getElementById("candidates");
  list.innerHTML = "";
  for (const c of msg.candidates) {
    const li = document.createElement("li");
    li.innerHTML = `${c.branch} <span class="score">${c.score.toFixed(3)}</span>`;
    list.appendChild(li);
  }
  const status = document.getElementById("status");
  status.textContent = msg.uncertain
    ? `Uncertain${msg.proposed_turn ? `, suggests looking ${msg.proposed_turn}` : ""}`
    : "Confident";
  status.className = msg.uncertain ? "uncertain" : "sure";
  const g = document.getElementById("guidance");
  g.hidden = !msg.guidance;
  g.textContent = msg.guidance ?? "";
}
