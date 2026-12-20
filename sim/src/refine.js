// Render-and-compare: turns a rough scope pose into a precise one, from the picture alone.
// Renders small variations around the rough pose and keeps moving toward the best match.
import * as THREE from "three";
import { createScopeView, loadAirway } from "./airway-sim.js";

const PX = 96;                                                  // render size, then averaged down to GRID x GRID
const STEP = [0.1, 0.1, 0.1, 0.4, 0.4, 0.4];                    // test step: mm right, up, back, then degrees pitch, yaw, roll
const LIMIT = [2, 2, 3, 10, 10, 10];                            // largest change in one round
const rad = THREE.MathUtils.degToRad;

/** Solves A x = b for a small symmetric system. */
function solve(A, b) {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    if (Math.abs(M[i][i]) < 1e-12) return null;
    for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; }
  }
  return M.map((row, i) => row[n] / row[i]);
}

export async function createRefiner() {
  const { geometry } = await loadAirway();
  const canvas = document.createElement("canvas");
  const { renderer, scene, camera } = createScopeView(canvas, PX, geometry);
  const gl = renderer.getContext(), px = new Uint8Array(PX * PX * 4);
  const flat = document.createElement("canvas"); flat.width = flat.height = PX;
  const ctx = flat.getContext("2d", { willReadFrequently: true }); ctx.imageSmoothingQuality = "high";

  // Average brightness and color per cell. `flip` because WebGL rows run bottom to top.
  function shrink(data, grid, flip) {
    const out = new Float32Array(grid * grid * 3), k = PX / grid, w = 1 / (255 * k * k);
    for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) {
      const i = ((flip ? PX - 1 - y : y) * PX + x) * 4, o = (Math.floor(y / k) * grid + Math.floor(x / k)) * 3;
      out[o] += data[i] * w; out[o + 1] += data[i + 1] * w; out[o + 2] += data[i + 2] * w;
    }
    return out;
  }
  function render(pose, grid) {
    camera.position.copy(pose.p); camera.quaternion.copy(pose.q);
    renderer.render(scene, camera);
    gl.readPixels(0, 0, PX, PX, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return shrink(px, grid, true);
  }
  const moved = (pose, d) => ({
    p: pose.p.clone().add(new THREE.Vector3(d[0], d[1], d[2]).applyQuaternion(pose.q)),
    q: pose.q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rad(d[3]), rad(d[4]), rad(d[5])))).normalize(),
  });
  const error = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2; return Math.sqrt(s / a.length); };

  /**
   * image: the live picture as a data URL from sim.capture().
   * start: rough { position, quaternion }, for example the best-matching album view. Never the true pose.
   * Returns the refined pose and `error`, the picture difference left over (0 is a perfect match).
   */
  return async function refine(image, start, { rounds = 10 } = {}) {
    const img = new Image(); img.src = image; await img.decode();
    ctx.drawImage(img, 0, 0, PX, PX);
    const live = ctx.getImageData(0, 0, PX, PX).data;
    let pose = { p: new THREE.Vector3(...start.position), q: new THREE.Quaternion(...start.quaternion).normalize() }, left = Infinity;
    for (const grid of [12, 32]) {                             // rough shapes first, then detail
      const want = shrink(live, grid, false);
      let view = render(pose, grid), damp = 0.01;
      left = error(view, want);
      for (let n = 0; n < rounds; n++) {
        const J = STEP.map((h, k) => { const d = [0, 0, 0, 0, 0, 0]; d[k] = h; const v = render(moved(pose, d), grid); return v.map((x, i) => (x - view[i]) / h); });
        const A = J.map((a) => J.map((b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }));
        const g = J.map((a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * (want[i] - view[i]); return s; });
        let better = false, gain = 0;
        for (let t = 0; t < 5 && !better; t++) {
          const d = solve(A.map((row, i) => row.map((x, j) => (i === j ? x * (1 + damp) + 1e-9 : x))), g);
          if (!d) break;
          const next = moved(pose, d.map((x, i) => Math.max(-LIMIT[i], Math.min(LIMIT[i], x)))), v = render(next, grid), e = error(v, want);
          if (e < left) { gain = (left - e) / left; pose = next; view = v; left = e; damp *= 0.3; better = true; } else damp *= 8;
        }
        if (!better || gain < 0.005) break;
      }
    }
    const dir = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(pose.q).toArray();
    return { position: pose.p.toArray(), quaternion: pose.q.toArray(), direction: dir(0, 0, -1), up: dir(0, 1, 0), error: left };
  };
}
