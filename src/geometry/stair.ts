import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingConfig, Vec2 } from '../model/config';
import type { Materials } from '../materials/materials';
import { box, extrudePlan, group, mesh } from './util';
import { buildPerimeter, normaliseProfile, sampleProfile } from './perimeter';
import type { Profile } from '../model/config';

/** Bar from a to b in any direction: w across (horizontal), d in the vertical plane of the bar. */
function bar(a: THREE.Vector3, b: THREE.Vector3, w: number, d: number): THREE.BufferGeometry {
  const v = new THREE.Vector3().subVectors(b, a);
  const X = v.clone().normalize();
  const ref = Math.abs(X.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const Z = new THREE.Vector3().crossVectors(X, ref).normalize();
  const Y = new THREE.Vector3().crossVectors(Z, X).normalize();
  const g = new THREE.BoxGeometry(v.length(), d, w);
  g.applyMatrix4(new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(a.clone().add(b).multiplyScalar(0.5)));
  return g.toNonIndexed();
}

/** Plan rectangle with one rounded outer corner (at x = xr, z = z0). */
function landingPlan(x0: number, x1: number, z0: number, z1: number, r: number, roundAtX1: boolean): Vec2[] {
  const pts: Vec2[] = [];
  const n = 8;
  const cx = roundAtX1 ? x1 - r : x0 + r, cz = z0 + r;
  const a0 = roundAtX1 ? -Math.PI / 2 : Math.PI, a1 = roundAtX1 ? 0 : 1.5 * Math.PI;
  const arc: Vec2[] = [];
  for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; arc.push([cx + r * Math.cos(a), cz + r * Math.sin(a)]); }
  if (roundAtX1) pts.push([x0, z0], ...arc, [x1, z1], [x0, z1]);
  else pts.push(...arc, [x1, z0], [x1, z1], [x0, z1]);
  return pts;
}

/** MS dog-leg stair on the back face (drawing A-102 / A-203). */
export function buildStair(cfg: BuildingConfig, m: Materials): THREE.Group {
  const s = cfg.stair;
  const plates: THREE.BufferGeometry[] = [];
  const steel: THREE.BufferGeometry[] = [];
  const [sw, sd] = s.stringer;
  const [fx0, fx1] = s.flightX;
  const g = (fx1 - fx0) / s.treads;
  const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  const H = s.railHeight, post = 0.05, rail = 0.05, bal = 0.010, balPitch = 0.4, edge = 0.03;
  /**
   * Enclosed guard along a polyline of walking-surface points (sloped on flights, level on landings):
   * posts at the ends and corners, top handrail, mid rail, toe rail and 400 mm c/c balusters between.
   */
  const guard = (path: THREE.Vector3[], postAt: number[] = path.map((_, i) => i)) => {
    const up = (p: THREE.Vector3, h: number) => P(p.x, p.y + h, p.z);
    // rails: one bar per segment (arcs come in finely, so they read as one smooth bend)
    for (let i = 0; i < path.length - 1; i++) {
      const p0 = path[i], p1 = path[i + 1];
      steel.push(bar(up(p0, H), up(p1, H), rail, rail), bar(up(p0, H / 2), up(p1, H / 2), 0.03, 0.03), bar(up(p0, 0.1), up(p1, 0.1), 0.012, 0.1));
    }
    // balusters evenly spaced along the whole run (plan length), skipping the posts
    const len = [0];
    for (let i = 1; i < path.length; i++) len.push(len[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z));
    const total = len[len.length - 1], n = Math.max(1, Math.round(total / balPitch));
    for (let k = 1; k < n; k++) {
      const d = (k / n) * total;
      let i = 0;
      while (i < path.length - 2 && len[i + 1] < d) i++;
      const q = path[i].clone().lerp(path[i + 1], (d - len[i]) / Math.max(1e-9, len[i + 1] - len[i]));
      steel.push(box(q.x - bal / 2, q.x + bal / 2, q.y + 0.1, q.y + H, q.z - bal / 2, q.z + bal / 2));
    }
    for (const i of postAt) { const q = path[i]; steel.push(box(q.x - post / 2, q.x + post / 2, q.y, q.y + H, q.z - post / 2, q.z + post / 2)); }
  };

  /** landing plate + guard round its free edges (outer edge, rounded corner, end) */
  const landing = (xr: Vec2, top: number, roundAtX1: boolean, zEnd = s.z1 - 0.05) => {
    plates.push(extrudePlan(landingPlan(xr[0], xr[1], s.z0, s.z1, s.cornerR, roundAtX1), top - s.landingThickness, top - 0.002));
    const zo = s.z0 + edge, r = s.cornerR - edge, xe = roundAtX1 ? xr[1] - edge : xr[0] + edge, xi = roundAtX1 ? xr[0] : xr[1];
    const sx = roundAtX1 ? 1 : -1, cx = xe - sx * r, cz = zo + r;
    const pts: THREE.Vector3[] = [P(xi, top, zo)];
    const nArc = 24;                                                    // fine arc: smooth rail, no visible facets
    for (let k = 0; k <= nArc; k++) {
      const a = -Math.PI / 2 + (k / nArc) * (Math.PI / 2);                 // z0 side → x-end side
      pts.push(P(cx + sx * r * Math.cos(a), top, cz + r * Math.sin(a)));
    }
    pts.push(P(xe, top, zEnd));
    guard(pts, [0, pts.length - 1]);                                    // posts only at the ends, none on the bend
  };

  /** flight between (xa, ya) and (xb, yb) over the z band: treads, both stringers, guards on the given sides */
  const flight = (xa: number, ya: number, xb: number, yb: number, zb: Vec2, guardSides: number[]) => {
    const n = s.treads, r = (yb - ya) / (n + 1), dir = Math.sign(xb - xa);
    for (let i = 1; i <= n; i++) {
      const xs = xa + dir * (i - 1) * g, xe = xa + dir * i * g, y = ya + i * r;
      plates.push(box(Math.min(xs, xe), Math.max(xs, xe), y - s.treadThickness, y, zb[0], zb[1]));
    }
    for (const [zc, side] of [[zb[0] - sw / 2, 0], [zb[1] + sw / 2, 1]] as Vec2[]) {
      steel.push(bar(P(xa, ya - sd / 2, zc), P(xb, yb - sd / 2, zc), sw, sd));
      // pitch line through the tread nosings
      if (guardSides.includes(side)) guard([P(xa, ya + r, zc), P(xb, yb, zc)]);
    }
  };

  const ls = cfg.levelShift, L = s.levels.map((y) => (ls && y > ls.above ? y + ls.dy : y));   // built at the shifted levels (user 2026-12-08)
  const zSkin = cfg.skin.outline.z0 - 0.03;            // top landing: the skin closes behind it, guards stop at its face
  for (let k = 0; k < L.length - 1; k++) {
    const y0 = L[k], ym = (L[k] + L[k + 1]) / 2, y1 = L[k + 1];
    // inner flight: floor landing (door side, x high) → half-landing; well-side rail
    flight(fx1, y0, fx0, ym, s.innerFlightZ, [0]);      // building side: against the building line
    landing(s.midLandingX, ym, false);
    // outer flight: half-landing → next floor landing; outer and well-side rails
    flight(fx0, ym, fx1, y1, s.outerFlightZ, [0, 1]);
    landing(s.floorLandingX, y1, true, k === L.length - 2 ? zSkin : s.z1 - 0.05);
  }
  // top landing: guard over the open stair well (no flight continues above)
  const yt = L[L.length - 1], xw = s.floorLandingX[0] + edge;
  guard([P(xw, yt, s.outerFlightZ[1] + sw), P(xw, yt, zSkin)]);

  const plateMesh = mesh('Stair_Treads_Landings', mergeGeometries(plates.map((p) => (p.index ? p.toNonIndexed() : p)))!, m.stair);
  const steelMesh = mesh('Stair_Stringers_Rails', mergeGeometries(steel.map((p) => (p.index ? p.toNonIndexed() : p)))!, m.stair);
  return group('Stair', [plateMesh, steelMesh]);
}

/** Skin bottom edge raised to the stair cut height over the stair's width on the back face. */
export function stairCut(cfg: BuildingConfig, bottom: Profile): Profile {
  const s = cfg.stair;
  const per = buildPerimeter(cfg.skin.outline);
  const seg = per.segs.find((q) => q.face === 'back' && q.kind === 'line');
  if (!seg) return bottom;
  const uOf = (x: number) => Math.min(seg.u0 + seg.len, Math.max(seg.u0, seg.u0 + (seg.p0![0] - x)));
  const ua = uOf(s.x1);
  let ub = uOf(s.x0);
  if (s.cutExtend) {
    // remove whole panel columns past the half-landing: the rest of the back line + cutExtend columns of the next corner arc
    const k = per.segs.indexOf(seg), arc = per.segs[(k + 1) % per.segs.length];
    const face = cfg.skin.faces.find((f) => f.id === arc.face);
    ub = seg.u0 + seg.len + (face ? (arc.len * Math.min(s.cutExtend, face.cols)) / face.cols : 0);
  }
  if (ub - ua < 1e-3) return bottom;
  const y = s.skinCutTop;
  if (s.cutFillet) {
    // Anjali option 2: quarter-circle top corners (skin fills the corner) and a flared base (cut widens at the ground)
    const W = ub - ua, rt = Math.min(s.cutFillet.top, W / 2), rb = s.cutFillet.bottom, n = 16;
    const pts: [number, number][] = [];
    const L = (u: number) => sampleProfile(bottom, u);
    for (let k = 0; k <= n; k++) { const u = ua - rb + (rb * k) / n, b = L(ua - rb); pts.push([u, Math.max(L(u), b + rb - Math.sqrt(Math.max(0, rb * rb - (u - ua + rb) ** 2)))]); }
    for (let k = 0; k <= n; k++) { const u = ua + (rt * k) / n; pts.push([u + 1e-6, Math.max(L(u), y - rt + Math.sqrt(Math.max(0, rt * rt - (u - ua - rt) ** 2)))]); }
    for (let k = 0; k <= n; k++) { const u = ub - rt + (rt * k) / n; pts.push([u - 1e-6, Math.max(L(u), y - rt + Math.sqrt(Math.max(0, rt * rt - (u - ub + rt) ** 2)))]); }
    for (let k = 0; k <= n; k++) { const u = ub + (rb * k) / n, b = L(ub + rb); pts.push([u, Math.max(L(u), b + rb - Math.sqrt(Math.max(0, rb * rb - (u - ub - rb) ** 2)))]); }
    return normaliseProfile([...bottom.filter(([u]) => u < ua - rb), ...pts, ...bottom.filter(([u]) => u > ub + rb)]);
  }
  return normaliseProfile([
    ...bottom.filter(([u]) => u < ua),
    [ua, sampleProfile(bottom, ua)], [ua, Math.max(y, sampleProfile(bottom, ua))],
    [ub, Math.max(y, sampleProfile(bottom, ub))], [ub, sampleProfile(bottom, ub)],
    ...bottom.filter(([u]) => u > ub),
  ]);
}

/** Overhead water tanks (drawing A-104). */
export function buildOHT(cfg: BuildingConfig, m: Materials): THREE.Group {
  const o = cfg.oht;
  const tanks = o.centres.map(([x, z], i) => {
    const g = new THREE.CylinderGeometry(o.diameter / 2, o.diameter / 2, o.height, 32);
    g.translate(x, o.y0 + o.height / 2, z);
    return mesh(`OHT_${i + 1}`, g, m.volume);
  });
  return group('OHT', tanks);
}
