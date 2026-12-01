import * as THREE from 'three';
import type { BuildingConfig } from '../model/config';
import type { Materials } from '../materials/materials';
import { box, extrudePlan, group, mesh } from './util';

export function buildSite(cfg: BuildingConfig, m: Materials): THREE.Group {
  const s = cfg.site;
  const g = s.ground;
  const ground = mesh('Ground', box(g.x0, g.x1, g.y0, g.y1, g.z0, g.z1), m.ground);
  ground.castShadow = false;
  // the measured plinth top is coplanar with the ground top; lift it 5 mm to avoid z-fighting
  const p = s.plinth;
  const plinth = mesh('Plinth', box(p.x0, p.x1, p.y0, p.y1 + 0.005, p.z0, p.z1), m.ground);   // FrontColor in source
  const walls = s.walls.map((poly, i) => mesh(`BoundaryWall_${i + 1}`, extrudePlan(poly, s.wallY[0], s.wallY[1]), m.wall));
  return group('Site', [ground, plinth, ...walls]);
}
