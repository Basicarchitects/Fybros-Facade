import * as THREE from 'three';
import type { BuildingConfig } from '../model/config';
import type { Materials } from '../materials/materials';
import { box, group, mesh, plate, ring } from './util';
import { roundedRectPoints } from './perimeter';
import { extrudePlan } from './util';

/** Slabs, edge bands, ceilings, ground-floor frame, top parapet and the L5 roof volume. */
export function buildMassing(cfg: BuildingConfig, m: Materials): THREE.Group {
  const f = cfg.floors;
  const slabs = f.slabs.map(([a, b], i) => mesh(`Slab_L${i + 1}`, plate(f.slabOutline, a, b), m.slabEdge));
  // In the source model the bands start inside the slab (coplanar bottoms → z-fighting);
  // only the part above the slab is visible, so start each band at its slab's top.
  const bands = f.bands.map(([a, b], i) => mesh(`SlabBand_L${i + 1}`, ring(f.frameLine, 0.1, Math.max(a, f.slabs[i][1]), b), m.slab));
  const ceilings = f.ceilings.map(([a, b], i) => mesh(`Ceiling_L${i + 1}`, plate(f.frameLine, a, b), m.slab));

  // ground floor: four corner columns + perimeter beam (pilotis)
  const gnd = cfg.ground;
  const fr = gnd.frame, c = gnd.columnSize;
  const [cy0, cy1] = gnd.columnY;
  const cols = [
    [fr.x0, fr.z1 - c], [fr.x1 - c, fr.z1 - c], [fr.x1 - c, fr.z0], [fr.x0, fr.z0],
  ].map(([x, z], i) => mesh(`Column_${i + 1}`, box(x, x + c, cy0, cy1, z, z + c), m.concrete));
  // The measured ground beam (beamY) lies entirely inside the L1 slab, so it is not built.

  // top: parapet ring behind the top band (starts on the L5 slab top) + the L5 volume
  const t = cfg.top;
  const l5Top = f.slabs[f.slabs.length - 1][1];
  const parapet = mesh('Parapet_L5', ring(t.parapet.outline, t.parapet.thickness, Math.max(t.parapet.y0, l5Top), t.parapet.y1), m.concrete);
  const volume = mesh('RoofVolume_L5', extrudePlan(roundedRectPoints(t.volume.outline), t.volume.y0, t.volume.y1), m.volume);

  return group('Massing', [
    group('Slabs', slabs), group('SlabBands', bands), group('Ceilings', ceilings),
    group('GroundFrame', cols), group('Top', [parapet, volume]),
  ]);
}
