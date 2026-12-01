import * as THREE from 'three';
import type { Materials } from '../materials/materials';
import { evalPerimeter, type Perimeter } from './perimeter';
import { MeshBuilder } from './util';
import type { BuildingConfig, CurveShape, CurveZone, Profile } from '../model/config';

/** C2 smootherstep: f, f′, f″ vanish at 0 and 1 → G2 joins with the straight edges. */
const S = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * t * (t * (6 * t - 15) + 10); };

export const curveShapes: Record<CurveShape, { eIn: number; eOut: number; wave: number; waves: number; label: string }> = {
  softArch: { eIn: 0.5, eOut: 0.5, wave: 0, waves: 0, label: 'Soft arch' },
  swoop: { eIn: 0.34, eOut: 0.62, wave: 0, waves: 0, label: 'Asymmetric swoop' },
  wave: { eIn: 0.3, eOut: 0.3, wave: 0.18, waves: 2, label: 'Wave' },
};

/** Normalised notch shape on s ∈ [0,1]; 0 at both ends with zero slope and curvature. */
export function shapeAt(z: CurveZone, s: number): number {
  const sh = curveShapes[z.shape];
  if (s <= 0 || s >= 1) return 0;
  const eIn = z.rampIn ? Math.min(0.9, z.rampIn / (z.u1 - z.u0)) : sh.eIn;
  let f = S(s / eIn) * S((1 - s) / sh.eOut);
  if (sh.wave) f *= 1 - sh.wave + sh.wave * Math.cos(2 * Math.PI * sh.waves * (s - 0.5));
  return f;
}

/** Zone as a dense (u, y) polyline over the whole perimeter. */
export function zoneProfile(z: CurveZone, perimeter: number, step = 0.05): Profile {
  // a zone may start before u = 0 (wraps into the front-left corner at the end of the perimeter)
  const y = (u: number) => z.base + z.amp * shapeAt(z, (u - z.u0) / (z.u1 - z.u0));
  const pts: Profile = [];
  const n = Math.max(8, Math.ceil((z.u1 - z.u0) / step));
  for (let i = 0; i <= n; i++) {
    const u = z.u0 + ((z.u1 - z.u0) * i) / n;
    pts.push([u < 0 ? u + perimeter : u, y(u)]);
  }
  if (z.u0 < 0) { pts.push([0, y(0)], [perimeter, y(0)]); }
  else { pts.push([0, z.base], [perimeter, z.base]); }
  pts.sort((a, b) => a[0] - b[0]);
  return pts;
}

export interface CurveStats { minRadius: number; joinCurvature: [number, number]; radiusOk: boolean }

/** Curvature of the graph y(u): κ = y″ / (1 + y′²)^{3/2}. Returns samples for the comb overlay. */
export function curvature(z: CurveZone, n = 400) {
  const h = (z.u1 - z.u0) / n;
  const y = (u: number) => z.base + z.amp * shapeAt(z, (u - z.u0) / (z.u1 - z.u0));
  const out: { u: number; y: number; dy: number; k: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const u = z.u0 + i * h;
    const d1 = (y(u + h) - y(u - h)) / (2 * h);
    const d2 = (y(u + h) - 2 * y(u) + y(u - h)) / (h * h);
    out.push({ u, y: y(u), dy: d1, k: d2 / Math.pow(1 + d1 * d1, 1.5) });
  }
  return out;
}

export function curveStats(cfg: BuildingConfig): Record<'A' | 'B', CurveStats> {
  const r = {} as Record<'A' | 'B', CurveStats>;
  for (const [k, z] of [['A', cfg.curves.zoneA], ['B', cfg.curves.zoneB]] as const) {
    const c = curvature(z);
    const kMax = Math.max(...c.map((p) => Math.abs(p.k)));
    const minRadius = kMax > 0 ? 1 / kMax : Infinity;
    // curvature exactly at the two joins (fine central difference across the join)
    const y = (u: number) => z.base + z.amp * shapeAt(z, (u - z.u0) / (z.u1 - z.u0));
    const kAt = (u: number, h = 1e-3) => (y(u + h) - 2 * y(u) + y(u - h)) / (h * h);
    r[k] = { minRadius: +minRadius.toFixed(2), joinCurvature: [+kAt(z.u0).toExponential(1), +kAt(z.u1).toExponential(1)], radiusOk: minRadius >= cfg.curves.minRadius };
  }
  return r;
}

/* ------------------------------ 3D elements ------------------------------- */


/**
 * Fascia that follows each curved edge: a horizontal ribbon from the skin back to the glass line
 * at the curve height, so slab edge / glazing head / parapet read as following the curve.
 */
export function buildCurveEdges(cfg: BuildingConfig, per: Perimeter, m: Materials, bottomEdge?: (u: number) => number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'CurveEdges';
  if (!cfg.curves.enabled) return g;
  const t = cfg.skin.thickness, depth = cfg.curves.edgeBand;
  for (const [name, z] of [['CurveEdge_A', cfg.curves.zoneA], ['CurveEdge_B', cfg.curves.zoneB]] as const) {
    const mb = new MeshBuilder();
    const n = Math.ceil((z.u1 - z.u0) / 0.05);
    let prev: number[] | null = null;
    for (let i = 0; i <= n; i++) {
      const u = z.u0 + ((z.u1 - z.u0) * i) / n;
      if (name === 'CurveEdge_B' && cfg.canopyBlend.enabled && u > cfg.canopyBlend.u0 && u < cfg.canopyBlend.u1) { prev = null; continue; }
      const y = name === 'CurveEdge_B' && bottomEdge ? bottomEdge(u) : z.base + z.amp * shapeAt(z, (u - z.u0) / (z.u1 - z.u0));
      const p = evalPerimeter(per, u);
      const ny = z.amp > 0 ? -1 : 1;                 // soffit faces down (B), cap faces up (A)
      const a = mb.vertex(p.x - p.nx * t, y, p.z - p.nz * t, 0, ny, 0);
      const b = mb.vertex(p.x - p.nx * (t + depth), y, p.z - p.nz * (t + depth), 0, ny, 0);
      if (prev) { mb.tri(prev[0], prev[1], b); mb.tri(prev[0], b, a); }
      prev = [a, b];
    }
    const mesh = new THREE.Mesh(mb.build(), m.slabEdge);
    mesh.name = name;
    g.add(mesh);
  }
  return g;
}

/** Curvature comb overlay (debug, never exported): teeth ∝ κ along the curve normal, mapped onto the facade. */
export function buildCurvatureComb(cfg: BuildingConfig, per: Perimeter): THREE.LineSegments {
  const pos: number[] = [];
  for (const z of [cfg.curves.zoneA, cfg.curves.zoneB]) {
    const c = curvature(z, 300);
    let tipPrev: THREE.Vector3 | null = null;
    for (const s of c) {
      const p = evalPerimeter(per, s.u);
      const tu = new THREE.Vector3(p.nz, 0, -p.nx);              // travel direction along u
      const nrm = Math.hypot(s.dy, 1);
      const nu = -s.dy / nrm, ny = 1 / nrm;                     // curve normal in (u, y)
      const L = -s.k * cfg.curves.combScale;
      const base = new THREE.Vector3(p.x + p.nx * 0.05, s.y, p.z + p.nz * 0.05);
      const tip = base.clone().addScaledVector(tu, nu * L).add(new THREE.Vector3(0, ny * L, 0));
      pos.push(base.x, base.y, base.z, tip.x, tip.y, tip.z);
      if (tipPrev) pos.push(tipPrev.x, tipPrev.y, tipPrev.z, tip.x, tip.y, tip.z);
      tipPrev = tip;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x0077ff, depthTest: false }));
  l.name = '__comb';
  l.renderOrder = 11;
  return l;
}
