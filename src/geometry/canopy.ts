import * as THREE from 'three';
import type { BuildingConfig } from '../model/config';
import type { Materials } from '../materials/materials';
import { box, group, mesh } from './util';

/** Baseline: the separate white porch canopy (F5 replaces this with a skin peel in P5). */
export function buildCanopy(cfg: BuildingConfig, m: Materials): THREE.Group {
  const c = cfg.canopy;
  return group('Canopy', [mesh('Canopy_Slab', box(c.x0, c.x1, c.y0, c.y1, c.z0, c.z1), m.canopy)]);
}
