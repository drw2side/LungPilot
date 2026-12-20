// Camera math shared by the live simulator and the album renderer.
import * as THREE from "three";

const axis = (x, y, z, q) => new THREE.Vector3(x, y, z).applyQuaternion(q).toArray().map((v) => +v.toFixed(5));

export const TURN_DEG = 15;
export const STEP_MM = 5;
export const FOV_DEG = 90;
export const TOP_MARGIN_MM = 8;   // the model is cut open at the top of the trachea, stay below it
const rad = THREE.MathUtils.degToRad;

/** Yaw + = look left, pitch + = look up. Yaw is applied first, then pitch, in the camera's own axes. */
export function orientation(point, yaw = 0, pitch = 0, backward = false) {
  const d = new THREE.Vector3(...point.dir).multiplyScalar(backward ? -1 : 1);
  const up = new THREE.Vector3(...point.up);
  const right = new THREE.Vector3().crossVectors(d, up).normalize();
  up.crossVectors(right, d);
  return new THREE.Quaternion()
    .setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, d.clone().negate()))
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rad(yaw)))
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rad(pitch)));
}

/** True close to a split, where two branch names describe almost the same spot. */
export function nearJunction(graph, branch, s) {
  const r0 = branch.centerline[0].r, r1 = branch.centerline.at(-1).r;
  return (branch.parent !== null && s < r0) || (branch.children.length > 0 && branch.length_mm - s < r1);
}

/** List of reference views along every centerline. `maxTurn` is 15 (small set) or 30 (full grid). */
export function albumViews(graph, { spacing = 4, maxTurn = 15, cross = true, backward = false } = {}) {
  const angles = [];
  for (let a = -maxTurn; a <= maxTurn; a += TURN_DEG) angles.push(a);
  const views = [];
  for (const b of graph.branches) {
    // The first point of a child is the last point of its parent, so start one step in.
    for (let i = b.parent ? spacing : TOP_MARGIN_MM; i < b.centerline.length; i += spacing) {
      const pt = b.centerline[i];
      for (const facing of backward ? ["forward", "backward"] : ["forward"]) {
        const id = (y, p) => `${b.id}_${String(i).padStart(3, "0")}_${facing[0]}_y${y}_p${p}`;
        const has = (y, p) => Math.abs(y) <= maxTurn && Math.abs(p) <= maxTurn && (!cross || !y || !p);
        for (const yaw of angles) for (const pitch of angles) {
          if (!has(yaw, pitch)) continue;
          const q = orientation(pt, yaw, pitch, facing === "backward");
          const turns = {};
          for (const [name, y, p] of [["left", yaw + TURN_DEG, pitch], ["right", yaw - TURN_DEG, pitch], ["up", yaw, pitch + TURN_DEG], ["down", yaw, pitch - TURN_DEG]])
            if (has(y, p)) turns[name] = id(y, p);
          views.push({
            id: id(yaw, pitch), branch: b.code, branch_id: b.id, s_mm: pt.s, near_junction: nearJunction(graph, b, pt.s), facing, yaw_deg: yaw, pitch_deg: pitch,
            position: pt.p, direction: axis(0, 0, -1, q), up: axis(0, 1, 0, q),
            quaternion: q.toArray().map((x) => +x.toFixed(6)), turns,
          });
        }
      }
    }
  }
  return views;
}

/** Unseen test starts: random depth, off center, random look direction. Same seed gives the same list. */
export function evalStarts(graph, count, seed = 1, backward = false) {
  let a = seed >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return Array.from({ length: count }, (_, n) => {
    const b = graph.branches[n % graph.branches.length];           // equal share per branch
    const first = b.parent ? 0 : TOP_MARGIN_MM;
    const i = Math.min(b.centerline.length - 1, first + Math.floor(rnd() * (b.centerline.length - first))), pt = b.centerline[i];
    const yaw = rnd() * 50 - 25, pitch = rnd() * 50 - 25, ang = rnd() * 2 * Math.PI, off = Math.sqrt(rnd()) * 0.4 * pt.r;
    const d = new THREE.Vector3(...pt.dir), up = new THREE.Vector3(...pt.up), right = new THREE.Vector3().crossVectors(d, up);
    const p = new THREE.Vector3(...pt.p).addScaledVector(right, Math.cos(ang) * off).addScaledVector(up, Math.sin(ang) * off);
    const q = orientation(pt, yaw, pitch, backward);
    return {
      id: `start_${String(n).padStart(3, "0")}`, branch: b.code, branch_id: b.id, s_mm: pt.s, near_junction: nearJunction(graph, b, pt.s),
      facing: backward ? "backward" : "forward", offset_mm: +off.toFixed(2), yaw_deg: +yaw.toFixed(1), pitch_deg: +pitch.toFixed(1),
      position: p.toArray().map((x) => +x.toFixed(4)), direction: axis(0, 0, -1, q), up: axis(0, 1, 0, q),
      quaternion: q.toArray().map((x) => +x.toFixed(6)),
    };
  });
}
