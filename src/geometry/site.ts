import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingConfig, Vec2 } from '../model/config';
import type { Materials } from '../materials/materials';
import { box, extrudePlan, group, mesh } from './util';

/** plan strip of given thickness centred on the segment a→b */
function strip(a: Vec2, b: Vec2, t: number): Vec2[] {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
  const nx = (-dz / L) * t / 2, nz = (dx / L) * t / 2;
  return [[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]];
}

const merge = (gs: THREE.BufferGeometry[]) => mergeGeometries(gs.map((g) => (g.index ? g.toNonIndexed() : g)))!;

function buildGate(cfg: BuildingConfig, m: Materials): THREE.Object3D[] {
  const s = cfg.site, gt = s.gate, y0 = s.ground.y1;
  const zAt = (x: number) => gt.a[1] + ((x - gt.a[0]) / (gt.b[0] - gt.a[0])) * (gt.b[1] - gt.a[1]);
  const posts: THREE.BufferGeometry[] = [], leaves: THREE.BufferGeometry[] = [];
  const p = gt.post / 2, gap = 0.02;
  for (const x of gt.posts) posts.push(box(x - p, x + p, y0, y0 + gt.height + 0.15, zAt(x) - p, zAt(x) + p));
  for (let i = 0; i + 1 < gt.posts.length; i++) {
    const xa = gt.posts[i] + p + gap, xb = gt.posts[i + 1] - p - gap, xm = (xa + xb) / 2;
    for (const [u, v] of [[xa, xm - gap / 2], [xm + gap / 2, xb]])      // double leaf per bay
      leaves.push(extrudePlan(strip([u, zAt(u)], [v, zAt(v)], gt.thickness), y0 + 0.05, y0 + gt.height));
  }
  return [mesh('Gate_Posts', merge(posts), m.support), mesh('Gate_Leaves', merge(leaves), m.support)];
}

function buildGuard(cfg: BuildingConfig, m: Materials): THREE.Group {
  const g = cfg.site.guard, y0 = g.floorY, y1 = y0 + g.height;
  const walls: THREE.BufferGeometry[] = g.solid.map((poly) => extrudePlan(poly, y0, y1));
  const glass: THREE.BufferGeometry[] = [], doors: THREE.BufferGeometry[] = [];
  const pane = (x0: number, x1: number, z0: number, z1: number, a: number, b: number, t: number) =>
    x1 - x0 < z1 - z0
      ? box((x0 + x1) / 2 - t / 2, (x0 + x1) / 2 + t / 2, a, b, z0, z1)
      : box(x0, x1, a, b, (z0 + z1) / 2 - t / 2, (z0 + z1) / 2 + t / 2);
  for (const [x0, x1, z0, z1] of g.windows) {
    walls.push(box(x0, x1, y0, y0 + g.sill, z0, z1), box(x0, x1, y0 + g.head, y1, z0, z1));
    glass.push(pane(x0, x1, z0, z1, y0 + g.sill, y0 + g.head, 0.02));
  }
  for (const [x0, x1, z0, z1] of g.doors) {
    walls.push(box(x0, x1, y0 + g.head, y1, z0, z1));
    doors.push(pane(x0, x1, z0, z1, y0, y0 + g.head, 0.04));
  }
  const roof = extrudePlan(g.roof.poly, y1, y1 + g.roof.t);
  return group('GuardRoom', [
    mesh('Guard_Walls', merge(walls), m.partition),
    mesh('Guard_Roof', roof, m.slabEdge),
    mesh('Guard_Glass', merge(glass), m.glass),
    mesh('Guard_Doors', merge(doors), m.door),
  ]);
}

export function buildSite(cfg: BuildingConfig, m: Materials): THREE.Group {
  const s = cfg.site;
  const g = s.ground;
  const ground = mesh('Ground', box(g.x0, g.x1, g.y0, g.y1, g.z0, g.z1), m.ground);
  ground.castShadow = false;
  // the measured plinth top is coplanar with the ground top; lift it 5 mm to avoid z-fighting
  const p = s.plinth;
  const plinth = mesh('Plinth', box(p.x0, p.x1, p.y0, p.y1 + 0.005, p.z0, p.z1), m.ground);   // FrontColor in source
  const walls = s.walls.map((poly, i) => mesh(`BoundaryWall_${i + 1}`, extrudePlan(poly, s.wallY[0], s.wallY[1]), m.wall));
  return group('Site', [ground, plinth, ...walls, ...buildGate(cfg, m), buildGuard(cfg, m)]);
}
