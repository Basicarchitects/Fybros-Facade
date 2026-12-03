import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingConfig } from '../model/config';
import type { Materials } from '../materials/materials';
import { interiors } from '../model/interiors';
import { box, group, mesh } from './util';

/**
 * Internal walls + doors read from the floor plans (A-101 stilt, A-102 L01/L02, A-103 L03/L04).
 * Walls run FFL → underside of the next slab; each door opening gets a head (and a sill for the shaft doors)
 * filled to the wall, leaves per the door schedule (FD1 1200 double, D2 900, LD1 900 lift, SD1 1365 double, SD2 950, SD3 720).
 */
export function buildInteriors(cfg: BuildingConfig, m: Materials): THREE.Group {
  const slabs = cfg.floors.slabs;
  const levels: [string, number, number][] = [
    ['Stilt', cfg.site.plinth.y1, slabs[0][0]],
    ...[1, 2, 3, 4].map((k) => [`L0${k}`, slabs[k - 1][1], slabs[k][0]] as [string, number, number]),
  ];
  const out: THREE.Object3D[] = [];
  for (const [name, y0, y1] of levels) {
    const lv = interiors[name];
    if (!lv) continue;
    const walls: THREE.BufferGeometry[] = [], leaves: THREE.BufferGeometry[] = [], frames: THREE.BufferGeometry[] = [];
    for (const [x0, x1, z0, z1] of lv.walls) walls.push(box(x0, x1, y0, y1, z0, z1).toNonIndexed());
    for (const d of lv.doors) {
      const top = Math.min(y0 + d.sill + d.h, y1);
      walls.push(box(d.x0, d.x1, top, y1, d.z0, d.z1).toNonIndexed());                       // head
      if (d.sill > 0) walls.push(box(d.x0, d.x1, y0, y0 + d.sill, d.z0, d.z1).toNonIndexed()); // shaft-door sill
      const alongX = d.x1 - d.x0 > d.z1 - d.z0;
      const span = alongX ? [d.x0, d.x1] : [d.z0, d.z1];
      const c = alongX ? (d.z0 + d.z1) / 2 : (d.x0 + d.x1) / 2;
      const ft = 0.05, lt = 0.04, b = y0 + d.sill;
      const bx = (s0: number, s1: number, h0: number, h1: number, t: number) =>
        (alongX ? box(s0, s1, h0, h1, c - t / 2, c + t / 2) : box(c - t / 2, c + t / 2, h0, h1, s0, s1)).toNonIndexed();
      frames.push(bx(span[0], span[0] + ft, b, top, 0.1), bx(span[1] - ft, span[1], b, top, 0.1), bx(span[0], span[1], top - ft, top, 0.1));
      const w = (span[1] - span[0] - 2 * ft) / d.leaves;
      for (let i = 0; i < d.leaves; i++) {
        const s0 = span[0] + ft + i * w;
        leaves.push(bx(s0 + 0.003, s0 + w - 0.003, b + 0.01, top - ft, lt));
      }
    }
    const parts = [mesh(`IntWalls_${name}`, mergeGeometries(walls)!, m.partition)];
    if (leaves.length) parts.push(mesh(`Doors_${name}`, mergeGeometries(leaves)!, m.door), mesh(`DoorFrames_${name}`, mergeGeometries(frames)!, m.mullion));
    out.push(group(`Interior_${name}`, parts));
  }
  return group('Interiors', out);
}
