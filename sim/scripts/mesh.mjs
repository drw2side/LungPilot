// Reads assets/airway.glb for checks in Node: distance to the wall, and whether a point is inside the airway.
import fs from "node:fs";
import * as THREE from "../vendor/three/three.module.min.js";

export function loadMesh() {
  const raw = fs.readFileSync(new URL("../assets/airway.glb", import.meta.url));
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), jsonLen = new DataView(buf).getUint32(12, true);
  const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const read = (i) => {
    const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView], at = 28 + jsonLen + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return new (a.componentType === 5126 ? Float32Array : Uint32Array)(buf.slice(at, at + a.count * (a.type === "VEC3" ? 3 : 1) * 4));
  };
  const prim = gltf.meshes[0].primitives[0], P = read(prim.attributes.POSITION), I = read(prim.indices);
  const tri = new THREE.Triangle(), q = new THREE.Vector3(), hit = new THREE.Vector3();

  /** Distance in mm from a point to the nearest wall. */
  function wallDistance(p) {
    let best = Infinity;
    q.fromArray(p);
    next: for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      for (let k = 0; k < 3; k++)
        if (Math.min(P[a + k], P[b + k], P[c + k]) - p[k] > best || p[k] - Math.max(P[a + k], P[b + k], P[c + k]) > best) continue next;
      tri.a.fromArray(P, a); tri.b.fromArray(P, b); tri.c.fromArray(P, c);
      best = Math.min(best, tri.closestPointToPoint(q, hit).distanceTo(q));
    }
    return best;
  }
  /** True inside the airway: the mesh surrounds the point (winding number). */
  function inside(p) {
    let w = 0;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const ax = P[a] - p[0], ay = P[a + 1] - p[1], az = P[a + 2] - p[2], bx = P[b] - p[0], by = P[b + 1] - p[1], bz = P[b + 2] - p[2];
      const cx = P[c] - p[0], cy = P[c + 1] - p[1], cz = P[c + 2] - p[2];
      const A = Math.sqrt(ax * ax + ay * ay + az * az), B = Math.sqrt(bx * bx + by * by + bz * bz), C = Math.sqrt(cx * cx + cy * cy + cz * cz);
      w += Math.atan2(ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx),
        A * B * C + (ax * bx + ay * by + az * bz) * C + (bx * cx + by * cy + bz * cz) * A + (cx * ax + cy * ay + cz * az) * B);
    }
    return Math.abs(w / (2 * Math.PI)) > 0.5;
  }
  return { wallDistance, inside };
}
