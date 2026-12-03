import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingConfig, Vec2 } from '../model/config';
import type { Materials } from '../materials/materials';
import { box, extrudePlan, group, mesh } from './util';
import { buildPerimeter, normaliseProfile, sampleProfile } from './perimeter';
import type { Profile } from '../model/config';

/** Bar from a to b (in an x–y plane at fixed z): w across (z), d in the plane. */
function bar(a: THREE.Vector3, b: THREE.Vector3, w: number, d: number): THREE.BufferGeometry {
  const v = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.BoxGeometry(v.length(), d, w);
  const X = v.clone().normalize();
  const Z = new THREE.Vector3(0, 0, 1);
  const Y = new THREE.Vector3().crossVectors(Z, X).normalize();
  if (Y.lengthSq() < 1e-9) return box(a.x - d / 2, a.x + d / 2, Math.min(a.y, b.y), Math.max(a.y, b.y), a.z - w / 2, a.z + w / 2);
  const Zr = new THREE.Vector3().crossVectors(X, Y).normalize();
  g.applyMatrix4(new THREE.Matrix4().makeBasis(X, Y, Zr).setPosition(a.clone().add(b).multiplyScalar(0.5)));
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
  const rail = 0.04;
  const [fx0, fx1] = s.flightX;
  const g = (fx1 - fx0) / s.treads;
  const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  const landing = (xr: Vec2, top: number, roundAtX1: boolean) => {
    plates.push(extrudePlan(landingPlan(xr[0], xr[1], s.z0, s.z1, s.cornerR, roundAtX1), top - s.landingThickness, top - 0.002));
    // guard rail along the outer edge and the free end
    const xe = roundAtX1 ? xr[1] : xr[0], xi = roundAtX1 ? xr[0] : xr[1];
    const zo = s.z0 + sw / 2, h = top + s.railHeight;
    steel.push(bar(P(xi, h, zo), P(xe, h, zo), rail, rail), bar(P(xe, h, zo), P(xe, h, s.z1), rail, rail));
    for (const [x, z] of [[xi, zo], [xe, zo], [xe, s.z1 - 0.05]] as Vec2[]) steel.push(box(x - rail / 2, x + rail / 2, top, h, z - rail / 2, z + rail / 2));
  };

  /** flight between (xa, ya) and (xb, yb) over the z band; treads + both stringers + both rails */
  const flight = (xa: number, ya: number, xb: number, yb: number, zb: Vec2, railSides: number[]) => {
    const n = s.treads, r = (yb - ya) / (n + 1), dir = Math.sign(xb - xa);
    for (let i = 1; i <= n; i++) {
      const xs = xa + dir * (i - 1) * g, xe = xa + dir * i * g, y = ya + i * r;
      plates.push(box(Math.min(xs, xe), Math.max(xs, xe), y - s.treadThickness, y, zb[0], zb[1]));
    }
    for (const [zc, side] of [[zb[0] - sw / 2, 0], [zb[1] + sw / 2, 1]] as Vec2[]) {
      steel.push(bar(P(xa, ya - sd / 2, zc), P(xb, yb - sd / 2, zc), sw, sd));
      if (railSides.includes(side)) {
        steel.push(bar(P(xa, ya + s.railHeight, zc), P(xb, yb + s.railHeight, zc), rail, rail));
        for (const [x, y] of [[xa, ya], [xb, yb]] as Vec2[]) steel.push(box(x - rail / 2, x + rail / 2, y, y + s.railHeight, zc - rail / 2, zc + rail / 2));
      }
    }
  };

  const L = s.levels;
  for (let k = 0; k < L.length - 1; k++) {
    const y0 = L[k], ym = (L[k] + L[k + 1]) / 2, y1 = L[k + 1];
    // inner flight: floor landing (door side, x high) → half-landing; well-side rail
    flight(fx1, y0, fx0, ym, s.innerFlightZ, [0]);
    landing(s.midLandingX, ym, false);
    // outer flight: half-landing → next floor landing; outer and well-side rails
    flight(fx0, ym, fx1, y1, s.outerFlightZ, [0, 1]);
    landing(s.floorLandingX, y1, true);
  }

  const plateMesh = mesh('Stair_Treads_Landings', mergeGeometries(plates.map((p) => (p.index ? p.toNonIndexed() : p)))!, m.support);
  const steelMesh = mesh('Stair_Stringers_Rails', mergeGeometries(steel.map((p) => (p.index ? p.toNonIndexed() : p)))!, m.support);
  return group('Stair', [plateMesh, steelMesh]);
}

/** Skin bottom edge raised to the stair cut height over the stair's width on the back face. */
export function stairCut(cfg: BuildingConfig, bottom: Profile): Profile {
  const s = cfg.stair;
  const per = buildPerimeter(cfg.skin.outline);
  const seg = per.segs.find((q) => q.face === 'back' && q.kind === 'line');
  if (!seg) return bottom;
  const uOf = (x: number) => Math.min(seg.u0 + seg.len, Math.max(seg.u0, seg.u0 + (seg.p0![0] - x)));
  const ua = uOf(s.x1), ub = uOf(s.x0);
  if (ub - ua < 1e-3) return bottom;
  const y = s.skinCutTop;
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
