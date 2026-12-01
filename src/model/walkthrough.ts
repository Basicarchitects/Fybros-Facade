import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { BuildingConfig, Vec3 } from './config';
import { buildPerimeter, cornerRadii, evalPerimeter } from '../geometry/perimeter';

/**
 * F7 — walkthrough camera path.
 *
 * Keyframes { t, position, target, fov } live in the URL hash with the rest of the state.
 * Position and target each run on a centripetal Catmull-Rom curve (no overshoot, no cusps).
 * Timing: time → distance along the path is a monotone cubic through the keys, so speed is
 * continuous across keyframes (no stutter) and the clip eases in and out at both ends.
 * Per segment the ease can be overridden: 'easeInOut' comes to rest at both keys, 'linear' is a
 * constant speed. A max yaw rate (deg/s) limits how fast the view may swing.
 */

export type SegEase = 'smooth' | 'easeInOut' | 'linear';
export interface Keyframe { t: number; position: Vec3; target: Vec3; fov: number; ease?: SegEase }
export type WalkPresetId = 'approach' | 'orbit' | 'rise' | 'tour' | 'custom';

export interface WalkSettings {
  preset: WalkPresetId;
  /** custom keys (preset = custom); editing a preset's keys copies them here */
  keys: Keyframe[];
  fps: number;
  /** 0 = the keys' own length; otherwise key times are scaled to this length (s) */
  duration: number;
  width: number;
  height: number;
  motionBlur: boolean;
  /** accumulated subframes per frame when motion blur is on */
  subframes: number;
  /** shutter as a fraction of the frame interval (0.5 = 180°) */
  shutter: number;
  /** path-traced frames (three-gpu-pathtracer) */
  hq: boolean;
  hqSamples: number;
  /** deg/s */
  maxYawRate: number;
}

export const defaultWalk: WalkSettings = {
  preset: 'tour', keys: [], fps: 30, duration: 0, width: 1920, height: 1080,
  motionBlur: false, subframes: 8, shutter: 0.5, hq: false, hqSamples: 64, maxYawRate: 30,
};

export const walkPresetLabels: Record<WalkPresetId, string> = {
  approach: '1 Approach', orbit: '2 Corner orbit', rise: '3 Facade rise', tour: '4 Full tour', custom: 'Custom',
};

export const NEAR = 0.3;              // walkthrough camera near plane (m)
export const CLEARANCE = 0.5;         // warn when geometry is closer than this to the eye (m)

/* ------------------------------------------------------------------ presets */

const v3 = (x: number, y: number, z: number): Vec3 => [+x.toFixed(3), +y.toFixed(3), +z.toFixed(3)];
const lerp = (a: number, b: number, s: number) => a + (b - a) * s;

/** x of the boundary wall's outer (street-side) line at plan z — the gap between skin and wall. */
function wallXAt(cfg: BuildingConfig, z: number): number {
  let x = -Infinity;
  for (const poly of cfg.site.walls) {
    for (let i = 0; i + 1 < poly.length; i++) {
      const [x0, z0] = poly[i], [x1, z1] = poly[i + 1];
      if ((z - z0) * (z - z1) > 0 || z0 === z1) continue;
      x = Math.max(x, lerp(x0, x1, (z - z0) / (z1 - z0)));
    }
  }
  return Number.isFinite(x) ? x : cfg.skin.outline.x1 + 4;
}

/** Scene anchors the presets are built from (all derived from the config, so they follow edits). */
export function anchors(cfg: BuildingConfig) {
  const o = cfg.skin.outline;
  const per = buildPerimeter(o);
  const rFR = cornerRadii(o.r)[1];
  const ground = cfg.site.ground.y1;
  const eye = ground + 1.6;
  // entrance canopy: the skin peel when enabled, else the measured canopy slab
  let zc: number, zFront: number, tip: number, deckLow: number;
  if (cfg.canopyBlend.enabled) {
    const a = evalPerimeter(per, cfg.canopyBlend.u0), b = evalPerimeter(per, cfg.canopyBlend.u1);
    zc = (a.z + b.z) / 2; zFront = Math.max(a.z, b.z); tip = o.x1 + cfg.canopyBlend.projection;
    deckLow = cfg.canopyBlend.deckY - 0.25;
  } else {
    const c = cfg.canopy;
    zc = (c.z0 + c.z1) / 2; zFront = Math.max(c.z0, c.z1); tip = c.x1; deckLow = c.y0;
  }
  const wallTop = cfg.site.wallY[1];
  const [mx, , mz] = cfg.camera.master.position;
  // the master view's sight line to the building is kept clear of street trees (Surroundings);
  // the approach crosses the wall on that line
  const bx = (o.x0 + o.x1) / 2, bz = (o.z0 + o.z1) / 2;
  const sightZAt = (x: number) => lerp(mz, bz, (mx - x) / (mx - bx));
  const zCross = Math.min(sightZAt(wallXAt(cfg, zFront + 3)), zFront + 5);
  const xCross = wallXAt(cfg, zCross);
  const gapX = (o.x1 + Math.min(tip, wallXAt(cfg, zc) - 0.3)) / 2;
  const corner = { x: o.x1 - rFR, z: o.z1 - rFR, r: rFR };
  const zoneA = evalPerimeter(per, (cfg.curves.zoneA.u0 + cfg.curves.zoneA.u1) / 2);
  const zoneAy = cfg.curves.enabled ? cfg.curves.zoneA.base + cfg.curves.zoneA.amp * 0.6 : cfg.skin.openings[0]?.y1 ?? 18;
  return { o, ground, eye, zc, zFront, tip, deckLow, wallTop, xCross, zCross, gapX, corner, zoneA, zoneAy, sightZAt };
}

function approachKeys(cfg: BuildingConfig): Keyframe[] {
  const A = anchors(cfg), m = cfg.camera.master;
  const crossY = Math.min(4.0, (A.wallTop + A.deckLow) / 2 + 0.1);
  const p1x = lerp(m.position[0], A.xCross, 0.55);
  return [
    { t: 0, position: m.position, target: m.target, fov: m.fov },
    { t: 6, position: v3(p1x, 10.5, A.sightZAt(p1x)), target: v3(A.o.x1, 4.5, A.zc + 2), fov: 34 },
    { t: 10.5, position: v3(A.xCross + 0.4, crossY, A.zCross), target: v3(A.o.x1 - 0.5, 2.6, A.zc - 1), fov: 46 },
    { t: 13.5, position: v3(A.gapX + 0.2, (A.eye + crossY) / 2, A.zFront + 1.5), target: v3(A.o.x1 - 0.2, 2.8, A.zc - 1.5), fov: 56 },
    // under the canopy: look along the entrance glass with the soffit and canopy edge in frame
    { t: 16, position: v3(A.gapX + 0.25, A.eye, A.zc + 2.5), target: v3(A.o.x1 - 0.2, 3.6, A.zc - 5), fov: 64 },
  ];
}

const ORBIT_R = 14, ORBIT_TY = 10;
function orbitPos(cfg: BuildingConfig, deg: number, r = ORBIT_R, y?: number): Vec3 {
  const A = anchors(cfg), a = (deg * Math.PI) / 180;
  return v3(A.corner.x + r * Math.cos(a), y ?? A.eye + 0.1, A.corner.z + r * Math.sin(a));
}

function orbitKeys(cfg: BuildingConfig): Keyframe[] {
  const A = anchors(cfg);
  const tgt = v3(A.corner.x, ORBIT_TY, A.corner.z);
  // 0° = looking at the north face from the street, 90° = the signage face; a key every 22.5° keeps it a true arc
  return [0, 1, 2, 3, 4].map((k) => ({ t: k * 3.5, position: orbitPos(cfg, k * 22.5), target: tgt, fov: 55 }));
}

function riseKeys(cfg: BuildingConfig): Keyframe[] {
  const A = anchors(cfg);
  const x = A.o.x1 + 12.2, z = A.sightZAt(x);
  return [
    { t: 0, position: v3(x, A.wallTop + 0.9, z), target: v3(A.o.x1, 5.5, A.zc + 4), fov: 50 },
    { t: 5, position: v3(x + 0.2, 9.5, z + 0.3), target: v3(A.o.x1, 9.5, (A.zc + A.zoneA.z) / 2), fov: 47 },
    { t: 10, position: v3(x + 0.4, 18, z + 0.6), target: v3(A.o.x1, 15.5, A.zoneA.z + 3), fov: 44 },
    { t: 14, position: v3(x + 0.6, 25, z + 0.8), target: v3(A.zoneA.x - 0.5, A.zoneAy, A.zoneA.z), fov: 42 },
  ];
}

function shift(keys: Keyframe[], dt: number): Keyframe[] { return keys.map((k) => ({ ...k, t: k.t + dt })); }

function tourKeys(cfg: BuildingConfig): Keyframe[] {
  const A = anchors(cfg);
  const ap = approachKeys(cfg), orb = orbitKeys(cfg), rise = riseKeys(cfg);
  const tA = ap[ap.length - 1].t;
  // out of the entrance gap, back over the wall, onto the orbit start (dolly back, still facing the building)
  const exit: Keyframe[] = [
    { t: tA + 3.5, position: v3(A.gapX + 0.3, A.eye + 1.0, A.zFront + 1.5), target: v3(A.o.x1 - 1, 3.5, A.zc + 3), fov: 54 },
    { t: tA + 6.5, position: v3(A.xCross + 1.2, Math.min(4.0, (A.wallTop + A.deckLow) / 2 + 0.1), A.zCross + 1.5), target: v3(A.corner.x + 1, 7, A.corner.z - 3), fov: 55 },
  ];
  const tO = tA + 9.5;
  const orbT = shift(orb, tO);
  const tR = orbT[orbT.length - 1].t;
  // round the front wall corner onto the crane line
  const link: Keyframe = { t: tR + 3, position: orbitPos(cfg, 45, 13.5, A.eye + 0.3), target: v3(A.corner.x, 7.5, A.corner.z - 4), fov: 52 };
  return [...ap, ...exit, ...orbT, link, ...shift(rise, tR + 6)];
}

export function presetKeys(id: WalkPresetId, cfg: BuildingConfig): Keyframe[] {
  switch (id) {
    case 'approach': return approachKeys(cfg);
    case 'orbit': return orbitKeys(cfg);
    case 'rise': return riseKeys(cfg);
    default: return tourKeys(cfg);
  }
}

/** The keys actually played: custom or preset, sorted, retimed to `duration` when set. */
export function resolveKeys(ws: WalkSettings, cfg: BuildingConfig): Keyframe[] {
  const raw = ws.preset === 'custom' ? ws.keys : presetKeys(ws.preset, cfg);
  const keys = [...raw].sort((a, b) => a.t - b.t);
  if (keys.length < 2) return keys;
  const t0 = keys[0].t, len = keys[keys.length - 1].t - t0;
  const s = ws.duration > 0 && len > 0 ? ws.duration / len : 1;
  return keys.map((k) => ({ ...k, t: (k.t - t0) * s }));
}

/* --------------------------------------------------------------- the path */

/** Fritsch–Carlson monotone cubic tangents for strictly increasing data. */
function monotoneTangents(t: number[], y: number[], ease: SegEase[]): number[] {
  const n = t.length, d: number[] = [], m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((y[i + 1] - y[i]) / Math.max(t[i + 1] - t[i], 1e-6));
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  m[0] = 0; m[n - 1] = 0;                                         // clip eases in and out
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
    if (h > 9) { const s = 3 / Math.sqrt(h); m[i] = s * a * d[i]; m[i + 1] = s * b * d[i]; }
  }
  // per-segment overrides
  const out = [...m], inn = [...m];                               // tangent leaving / entering key i
  for (let i = 0; i < n - 1; i++) {
    if (ease[i] === 'easeInOut') { out[i] = 0; inn[i + 1] = 0; }
    if (ease[i] === 'linear') { out[i] = d[i]; inn[i + 1] = d[i]; }
  }
  return [...out.map((o, i) => [o, inn[i]])].flat();               // [out0, in0, out1, in1, …]
}

export interface PathStats {
  duration: number;
  /** peak yaw rate of the raw curves (deg/s) */
  maxYawRate: number;
  /** fraction of the clip where the yaw limit is active */
  yawLimited: number;
  /** peak speed (m/s) */
  maxSpeed: number;
}

export class CameraPath {
  readonly keys: Keyframe[];
  readonly duration: number;
  readonly stats: PathStats;
  private pos: THREE.CatmullRomCurve3;
  private tgt: THREE.CatmullRomCurve3;
  /** per channel: value at each key (cumulative arc length, or fov) + Hermite tangents [out0, in0, out1, in1, …] */
  private ch: Record<'pos' | 'tgt' | 'fov', { D: number[]; tan: number[] }> | null = null;
  private lut: { pos: Float64Array; tgt: Float64Array }[] = [];   // per-segment arc-length tables
  private yaw: Float64Array | null = null;   // yaw-limited table at YAW_HZ
  private static N = 64;
  private static YAW_HZ = 240;

  constructor(keys: Keyframe[], maxYawRateDeg = 0) {
    this.keys = keys;
    const n = keys.length;
    this.duration = n ? keys[n - 1].t - keys[0].t : 0;
    const pts = (f: (k: Keyframe) => Vec3) => keys.map((k) => new THREE.Vector3(...f(k)));
    // a 1-key path still evaluates (static camera)
    const p = n > 1 ? pts((k) => k.position) : [new THREE.Vector3(...(keys[0]?.position ?? [0, 0, 0])), new THREE.Vector3(...(keys[0]?.position ?? [0, 0, 0]))];
    const q = n > 1 ? pts((k) => k.target) : [new THREE.Vector3(...(keys[0]?.target ?? [0, 0, -1])), new THREE.Vector3(...(keys[0]?.target ?? [0, 0, -1]))];
    this.pos = new THREE.CatmullRomCurve3(p, false, 'centripetal');
    this.tgt = new THREE.CatmullRomCurve3(q, false, 'centripetal');
    const segs = Math.max(p.length - 1, 1);
    // eye, look target and fov each get their own time curve (cumulative arc length at the keys, monotone
    // cubic in time) so all three move with continuous speed through every key
    const Dp = [0], Dt = [0];
    for (let i = 0; i < segs; i++) {
      const lp = this.segLUT(this.pos, i, segs), lt = this.segLUT(this.tgt, i, segs);
      this.lut.push({ pos: lp, tgt: lt });
      Dp.push(Dp[i] + lp[CameraPath.N]);
      Dt.push(Dt[i] + lt[CameraPath.N]);
    }
    if (n > 1) {
      const T = keys.map((k) => k.t), E = keys.map((k) => k.ease ?? 'smooth');
      const F = keys.map((k) => k.fov);
      this.ch = { pos: { D: Dp, tan: monotoneTangents(T, Dp, E) }, tgt: { D: Dt, tan: monotoneTangents(T, Dt, E) }, fov: { D: F, tan: monotoneTangents(T, F, E) } };
    }
    this.stats = { duration: this.duration, maxYawRate: 0, yawLimited: 0, maxSpeed: 0 };
    this.buildYaw(maxYawRateDeg);
  }

  private segLUT(c: THREE.CatmullRomCurve3, i: number, segs: number): Float64Array {
    const N = CameraPath.N, a = new Float64Array(N + 1), prev = new THREE.Vector3(), cur = new THREE.Vector3();
    c.getPoint(i / segs, prev);
    for (let k = 1; k <= N; k++) { c.getPoint((i + k / N) / segs, cur); a[k] = a[k - 1] + cur.distanceTo(prev); prev.copy(cur); }
    return a;
  }

  /** arc-length fraction f in segment → curve parameter u ∈ [0,1] */
  private paramAt(lut: Float64Array, i: number, f: number): number {
    const N = CameraPath.N, segs = this.lut.length, L = lut[N];
    if (L < 1e-9) return (i + f) / segs;
    const s = f * L;
    let lo = 0, hi = N;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (lut[mid] <= s) lo = mid; else hi = mid; }
    const w = (s - lut[lo]) / Math.max(lut[hi] - lut[lo], 1e-12);
    return (i + (lo + w) / N) / segs;
  }

  /** segment index + arc fraction of eye and target + fov at time t. */
  private where(t: number): { i: number; fp: number; ft: number; fov: number } {
    const k = this.keys, n = k.length;
    if (n < 2 || !this.ch) return { i: 0, fp: 0, ft: 0, fov: k[0]?.fov ?? 45 };
    const tt = Math.min(Math.max(t + k[0].t, k[0].t), k[n - 1].t);
    let i = 0;
    while (i < n - 2 && tt > k[i + 1].t) i++;
    const h = Math.max(k[i + 1].t - k[i].t, 1e-6), s = (tt - k[i].t) / h;
    const s2 = s * s, s3 = s2 * s;
    const hv = (c: { D: number[]; tan: number[] }) => (2 * s3 - 3 * s2 + 1) * c.D[i] + (s3 - 2 * s2 + s) * h * c.tan[2 * i]
      + (-2 * s3 + 3 * s2) * c.D[i + 1] + (s3 - s2) * h * c.tan[2 * (i + 1) + 1];
    const frac = (c: { D: number[] }, v: number) => { const L = c.D[i + 1] - c.D[i]; return L < 1e-9 ? 0 : Math.min(Math.max((v - c.D[i]) / L, 0), 1); };
    return { i, fp: frac(this.ch.pos, hv(this.ch.pos)), ft: frac(this.ch.tgt, hv(this.ch.tgt)), fov: hv(this.ch.fov) };
  }

  private raw(t: number, pos: THREE.Vector3, tgt: THREE.Vector3): number {
    const { i, fp, ft, fov } = this.where(t);
    const L = this.lut[Math.min(i, this.lut.length - 1)];
    this.pos.getPoint(this.paramAt(L.pos, i, fp), pos);
    this.tgt.getPoint(this.paramAt(L.tgt, i, ft), tgt);
    return fov;
  }

  private buildYaw(maxDeg: number) {
    if (this.duration <= 0) return;
    const hz = CameraPath.YAW_HZ, n = Math.ceil(this.duration * hz) + 1, dt = 1 / hz;
    const p = new THREE.Vector3(), q = new THREE.Vector3(), pPrev = new THREE.Vector3();
    const raw = new Float64Array(n);
    let peak = 0, vmax = 0;
    for (let k = 0; k < n; k++) {
      this.raw(Math.min(k * dt, this.duration), p, q);
      let y = Math.atan2(q.x - p.x, q.z - p.z);
      if (k) {
        while (y - raw[k - 1] > Math.PI) y -= 2 * Math.PI;
        while (y - raw[k - 1] < -Math.PI) y += 2 * Math.PI;
        peak = Math.max(peak, Math.abs(y - raw[k - 1]) / dt);
        vmax = Math.max(vmax, p.distanceTo(pPrev) / dt);
      }
      raw[k] = y; pPrev.copy(p);
    }
    this.stats.maxYawRate = (peak * 180) / Math.PI;
    this.stats.maxSpeed = vmax;
    if (!(maxDeg > 0) || this.stats.maxYawRate <= maxDeg) return;
    // forward-backward rate limit (symmetric, so the limited swing starts and ends gently)
    const lim = ((maxDeg * Math.PI) / 180) * dt;
    const fwd = Float64Array.from(raw);
    for (let k = 1; k < n; k++) fwd[k] = fwd[k - 1] + Math.max(-lim, Math.min(lim, raw[k] - fwd[k - 1]));
    const bwd = Float64Array.from(raw);
    for (let k = n - 2; k >= 0; k--) bwd[k] = bwd[k + 1] + Math.max(-lim, Math.min(lim, raw[k] - bwd[k + 1]));
    let y = new Float64Array(n);
    for (let k = 0; k < n; k++) y[k] = (fwd[k] + bwd[k]) / 2;
    // the clamp leaves kinks where it engages: three centred box passes (≈ Gaussian, 0.4 s) round them off;
    // an average of rate-limited samples is still rate-limited, and centred = no lag
    const w = Math.round(0.4 * hz / 2);
    for (let pass = 0; pass < 3; pass++) {
      const pre = new Float64Array(n + 1);
      for (let k = 0; k < n; k++) pre[k + 1] = pre[k] + y[k];
      const s = new Float64Array(n);
      for (let k = 0; k < n; k++) { const a = Math.max(0, k - w), b = Math.min(n - 1, k + w); s[k] = (pre[b + 1] - pre[a]) / (b - a + 1); }
      y = s;
    }
    let limited = 0;
    for (let k = 0; k < n; k++) if (Math.abs(y[k] - raw[k]) > 1e-3) limited++;
    this.yaw = y;
    this.stats.yawLimited = limited / n;
  }

  /** Camera at time t (s from the first key): writes position + look target, returns fov. Deterministic. */
  sample(t: number, pos: THREE.Vector3, tgt: THREE.Vector3): number {
    const fov = this.raw(t, pos, tgt);
    if (this.yaw) {
      const x = Math.min(Math.max(t, 0), this.duration) * CameraPath.YAW_HZ, k = Math.min(Math.floor(x), this.yaw.length - 2), w = x - k;
      const yaw = this.yaw[k] * (1 - w) + this.yaw[k + 1] * w;
      const dx = tgt.x - pos.x, dz = tgt.z - pos.z, h = Math.hypot(dx, dz);
      tgt.set(pos.x + Math.sin(yaw) * h, tgt.y, pos.z + Math.cos(yaw) * h);
    }
    return fov;
  }

  /** Applies the pose at time t to a perspective camera. */
  apply(t: number, cam: THREE.PerspectiveCamera) {
    const tgt = new THREE.Vector3();
    cam.fov = this.sample(t, cam.position, tgt);
    cam.up.set(0, 1, 0);
    cam.lookAt(tgt);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
}

/* ------------------------------------------------------------- clip check */

export interface ClipHit { t: number; name: string; dist: number }

const bvhCache = new WeakMap<THREE.BufferGeometry, MeshBVH>();
function bvhOf(g: THREE.BufferGeometry): MeshBVH {
  let b = bvhCache.get(g);
  if (!b) { b = new MeshBVH(g); bvhCache.set(g, b); }
  return b;
}

/**
 * Samples the path and reports where scene geometry comes closer than CLEARANCE to the eye
 * (would clip the near plane or pass through). Exact distances via a BVH per mesh;
 * instanced foliage is tested per instance against its bounds.
 */
export function clipCheck(path: CameraPath, scene: THREE.Object3D, step = Math.min(0.1, (CLEARANCE / 2) / Math.max(path.stats.maxSpeed, 1e-3))): ClipHit[] {
  scene.updateMatrixWorld(true);
  type Item = { box: THREE.Box3; mesh: THREE.Mesh; inv?: THREE.Matrix4; scale?: number; name: string };
  const items: Item[] = [];
  const tmpM = new THREE.Matrix4();
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry || o.name.startsWith('__')) return;
    let vis = true;
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) { vis = false; break; }
    if (!vis) return;
    const g = m.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const name = o.name || o.parent?.name || o.type;
    if ((m as THREE.InstancedMesh).isInstancedMesh) {
      const im = m as THREE.InstancedMesh;
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, tmpM);
        items.push({ box: g.boundingBox!.clone().applyMatrix4(tmpM.premultiply(im.matrixWorld)), mesh: m, name: `${name || 'instanced'}#${i}` });
      }
      return;
    }
    const box = g.boundingBox!.clone().applyMatrix4(m.matrixWorld);
    const size = box.getSize(new THREE.Vector3());
    if (Math.max(size.x, size.y, size.z) > 400) return;              // sky dome / far ground
    const s = new THREE.Vector3().setFromMatrixScale(m.matrixWorld);
    items.push({ box, mesh: m, inv: m.matrixWorld.clone().invert(), scale: Math.max(s.x, s.y, s.z), name });
  });
  const hits: ClipHit[] = [];
  const p = new THREE.Vector3(), q = new THREE.Vector3(), local = new THREE.Vector3();
  const res = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
  for (let t = 0; t <= path.duration + 1e-9; t += step) {
    path.sample(t, p, q);
    for (const it of items) {
      if (it.box.distanceToPoint(p) >= CLEARANCE) continue;
      let d = it.box.distanceToPoint(p);
      if (it.inv) {
        local.copy(p).applyMatrix4(it.inv);
        const r = bvhOf(it.mesh.geometry).closestPointToPoint(local, res as never, 0, CLEARANCE / it.scale!);
        if (!r) continue;
        d = r.distance * it.scale!;
      }
      if (d < CLEARANCE) { hits.push({ t: +t.toFixed(2), name: it.name, dist: +d.toFixed(3) }); }
    }
  }
  return hits;
}

/** Collapses consecutive hits into readable ranges for the UI. */
export function summariseHits(hits: ClipHit[]): string[] {
  const by = new Map<string, { t0: number; t1: number; d: number }>();
  for (const h of hits) {
    const k = h.name.replace(/#\d+$/, '');
    const r = by.get(k);
    if (r) { r.t1 = h.t; r.d = Math.min(r.d, h.dist); } else by.set(k, { t0: h.t, t1: h.t, d: h.dist });
  }
  return [...by].map(([k, r]) => `${k}: ${r.t0.toFixed(1)}–${r.t1.toFixed(1)} s (${Math.round(r.d * 1000)} mm)`);
}
