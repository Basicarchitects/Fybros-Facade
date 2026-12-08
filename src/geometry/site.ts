import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingConfig, Vec2 } from '../model/config';
import type { Materials } from '../materials/materials';
import { box, extrudePlan, group, mesh, rectPts } from './util';
import { northGrid } from './canopy';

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
  // user 2026-12-08 (A-101 plan): single grill door from the last gate post back to the guard room front-left corner,
  // closing the enclosure; 50 frame, 25 sq bars at 125 c/c, gate height
  const out = [mesh('Gate_Posts', merge(posts), m.support), mesh('Gate_Leaves', merge(leaves), m.support)];
  const zg = Math.max(...s.guard.roof.poly.map((q) => q[1])) - 0.3;        // guard room front face (roof overhang 300)
  const a: Vec2 = [gt.b[0], gt.b[1] - p - gap], e: Vec2 = [gt.b[0], zg + gap], y1 = y0 + gt.height;
  const dx = e[0] - a[0], dz = e[1] - a[1], L = Math.hypot(dx, dz), at = (d: number): Vec2 => [a[0] + (d / L) * dx, a[1] + (d / L) * dz];
  const df: THREE.BufferGeometry[] = [
    extrudePlan(strip(a, e, 0.05), y0 + 0.05, y0 + 0.1), extrudePlan(strip(a, e, 0.05), y1 - 0.05, y1),
    extrudePlan(strip(a, at(0.05), 0.05), y0 + 0.05, y1), extrudePlan(strip(at(L - 0.05), e, 0.05), y0 + 0.05, y1),
  ];
  const nb = Math.floor((L - 0.1) / 0.125);
  for (let k = 1; k < nb; k++) { const [x, z] = at(0.05 + ((L - 0.1) * k) / nb); df.push(box(x - 0.0125, x + 0.0125, y0 + 0.1, y1 - 0.05, z - 0.0125, z + 0.0125)); }
  out.push(mesh('GrillDoor_Leaf', merge(df), m.support));
  return out;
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

/** north boundary wall grill (user 2026-12-08): 25 sq bars at 125 c/c on a 50×50 bottom rail, 50×75 top rail;
 *  skipped where the wall is raised solid for the canopy */
function buildGrill(cfg: BuildingConfig, m: Materials): THREE.Object3D {
  const s = cfg.site, G = s.grill!, y0 = G.y0, y1 = s.wallY[1], c = cfg.canopy;
  const [sa, sb] = northGrid(cfg).span, skip = (z: number) => !!c.wall && z > sa && z < sb;
  const rails: THREE.BufferGeometry[] = [], bars: THREE.BufferGeometry[] = [], b = 0.0125;
  let run: Vec2[] = [];
  const flush = () => {
    run = run.filter((q, i) => i === 0 || i === run.length - 1 ||                        // one rail per straight, not per 50 mm step
      Math.abs((q[0] - run[i - 1][0]) * (run[i + 1][1] - q[1]) - (q[1] - run[i - 1][1]) * (run[i + 1][0] - q[0])) > 1e-9);
    for (let i = 0; i + 1 < run.length; i++) rails.push(
      extrudePlan(strip(run[i], run[i + 1], 0.05), y0, y0 + 0.05), extrudePlan(strip(run[i], run[i + 1], 0.05), y1 - 0.075, y1));
    run = [];
  };
  for (let i = 0; i + 1 < G.line.length; i++) {
    const [a, e] = [G.line[i], G.line[i + 1]], L = Math.hypot(e[0] - a[0], e[1] - a[1]), n = Math.max(1, Math.round(L / 0.05));
    for (let k = 0; k <= n; k++) {
      const t = k / n, q: Vec2 = [a[0] + t * (e[0] - a[0]), a[1] + t * (e[1] - a[1])];
      if (skip(q[1])) { if (run.length) { run.push(q); flush(); } continue; }
      if (!run.length || k > 0 || i === 0) run.push(q);
    }
    const nb = Math.floor(L / 0.125);
    for (let k = 0; k <= nb; k++) {
      const t = (k * 0.125 + (L - nb * 0.125) / 2) / L, x = a[0] + t * (e[0] - a[0]), z = a[1] + t * (e[1] - a[1]);
      if (!skip(z)) bars.push(box(x - b, x + b, y0 + 0.05, y1 - 0.075, z - b, z + b));
    }
  }
  flush();
  return group('NorthGrill', [mesh('Grill_Rails', merge(rails), m.support), mesh('Grill_Bars', merge(bars), m.support)]);
}

export function buildSite(cfg: BuildingConfig, m: Materials): THREE.Group {
  const s = cfg.site;
  const g = s.ground;
  // user 2026-12-08: stilt slab cutouts (A-000) through the ground and plinth, down into the basement
  const holes = cfg.slabCutouts.enabled ? cfg.slabCutouts.ground.map(rectPts) : [];
  const ground = mesh('Ground', extrudePlan(rectPts(g), g.y0, g.y1, holes), m.ground);
  ground.castShadow = false;
  // the measured plinth top is coplanar with the ground top; lift it 5 mm to avoid z-fighting
  const p = s.plinth;
  const plinth = mesh('Plinth', extrudePlan(rectPts(p), p.y0, p.y1 + 0.005, holes), m.ground);   // FrontColor in source
  const G = s.grill, xg = G ? Math.min(...G.line.map((q) => q[0])) + 2 : Infinity;   // north arm = ring points past the grill start
  const walls = s.walls.map((poly, i) => {
    if (!G) return mesh(`BoundaryWall_${i + 1}`, extrudePlan(poly, s.wallY[0], s.wallY[1]), m.wall);
    const upper = poly.filter((q) => q[0] < xg);
    return mesh(`BoundaryWall_${i + 1}`, merge([extrudePlan(poly, s.wallY[0], G.y0), extrudePlan(upper, G.y0, s.wallY[1])]), m.wall);
  });
  return group('Site', [ground, plinth, ...buildBasement(cfg, m), ...walls, ...(G ? [buildGrill(cfg, m)] : []), ...buildGate(cfg, m), buildGuard(cfg, m)]);
}

/** basement (A-000): RC box under the stilt floor, open to the lobby through the slab cutouts. user 2026-12-08 */
function buildBasement(cfg: BuildingConfig, m: Materials): THREE.Object3D[] {
  const b = cfg.basement;
  if (!b.enabled) return [];
  const top = cfg.site.ground.y0, w = b.wall;
  const inner = { x0: b.x0 + w, x1: b.x1 - w, z0: b.z0 + w, z1: b.z1 - w };
  return [group('Basement', [
    mesh('Basement_Floor', box(b.x0, b.x1, b.floorY - b.slab, b.floorY, b.z0, b.z1), m.concrete),
    mesh('Basement_Walls', extrudePlan(rectPts(b), b.floorY, top, [rectPts(inner)]), m.concrete),
  ])];
}
