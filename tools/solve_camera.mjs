// Solves the master camera from 2D↔3D correspondences picked on public/ref/master.png.
// 3D points are measured model points (OBJ frame, metres); 2D are reference-image pixels.
// Usage: node tools/solve_camera.mjs
import * as THREE from 'three';

const W = 991, H = 750;
const pts = [
  // [x, y, z]                  [px, py]     what
  [[27.813, 23.596, -41.974], [606.7, 88.3]],   // Zone A slope top, right face
  [[27.813, 20.798, -44.347], [653.3, 178.3]],  // Zone A slope foot, right face
  [[21.832, 23.596, -56.390], [723.3, 109.3]],  // Zone A slope top, back face
  [[23.735, 20.798, -56.390], [757.0, 176.0]],  // Zone A slope foot, back face
  [[27.213, 4.971, -39.424], [535.0, 578.3]],   // canopy top, inner front corner
  [[30.213, 4.971, -39.424], [591.7, 597.7]],   // canopy top, outer front corner
  [[30.213, 4.971, -48.549], [748.3, 558.3]],   // canopy top, outer back corner
  [[17.853, 0.496, -29.800], [202.5, 667.5]],   // front-left column foot
  [[27.063, 0.496, -29.800], [329.0, 717.0]],   // front-right column foot
  [[27.813, 23.596, -31.625], [385.0, 75.0]],   // right-face tangent point, top
  [[27.813, 20.772, -31.625], [385.0, 164.0]],  // right-face tangent point, row 5/6 joint
  [[27.813, 5.957, -34.728], [455.0, 575.0]],   // Zone B lintel start
];

const cam = new THREE.PerspectiveCamera(35, W / H, 0.1, 1000);
function project(p, x) {
  const [px, py, pz, yaw, pitch, fov] = x;
  cam.fov = fov; cam.updateProjectionMatrix();
  cam.position.set(px, py, pz);
  const d = new THREE.Vector3(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw));
  cam.up.set(0, 1, 0);
  cam.lookAt(cam.position.clone().add(d));
  cam.updateMatrixWorld();
  const v = new THREE.Vector3(...p).project(cam);
  return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H];
}
function cost(x) {
  let s = 0;
  for (const [P, [u, v]] of pts) { const [a, b] = project(P, x); s += (a - u) ** 2 + (b - v) ** 2; }
  return s;
}

// Nelder–Mead
function nm(f, x0, step, iters = 20000) {
  const n = x0.length;
  let S = [x0, ...x0.map((_, i) => x0.map((v, j) => v + (i === j ? step[i] : 0)))].map((x) => ({ x, f: f(x) }));
  for (let k = 0; k < iters; k++) {
    S.sort((a, b) => a.f - b.f);
    const c = Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += S[i].x[j] / n;
    const w = S[n];
    const lin = (t) => c.map((v, j) => v + t * (w.x[j] - v));
    const r = lin(-1), fr = f(r);
    if (fr < S[0].f) { const e = lin(-2), fe = f(e); S[n] = fe < fr ? { x: e, f: fe } : { x: r, f: fr }; }
    else if (fr < S[n - 1].f) S[n] = { x: r, f: fr };
    else {
      const ct = lin(0.5), fc = f(ct);
      if (fc < w.f) S[n] = { x: ct, f: fc };
      else S = S.map((p, i) => (i === 0 ? p : (() => { const x = p.x.map((v, j) => S[0].x[j] + 0.5 * (v - S[0].x[j])); return { x, f: f(x) }; })()));
    }
  }
  S.sort((a, b) => a.f - b.f);
  return S[0];
}

let best = null;
for (const yaw0 of [-2.4, -2.0, -1.6]) for (const d of [40, 60, 80]) {
  const x0 = [22 + d * 0.8, 15, -30 + d * 0.6, yaw0, -0.12, 35];
  const r = nm(cost, x0, [5, 3, 5, 0.2, 0.05, 5]);
  if (!best || r.f < best.f) best = r;
}
const x = best.x;
const [px, py, pz, yaw, pitch, fov] = x;
const dir = [Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)];
const t = 40;
console.log('rms px error:', Math.sqrt(best.f / pts.length).toFixed(2));
console.log('position:', [px, py, pz].map((v) => +v.toFixed(3)));
console.log('target  :', [px + dir[0] * t, py + dir[1] * t, pz + dir[2] * t].map((v) => +v.toFixed(3)));
console.log('fov     :', +fov.toFixed(2));
for (const [P, uv] of pts) { const p = project(P, x); console.log('  ', uv, '→', p.map((v) => +v.toFixed(1))); }
