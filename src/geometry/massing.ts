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
  // corner columns sit under the slab's filleted corners: the outer column corner is pulled in along
  // the diagonal until it lies inside the slab arc with `cover`, so no column projects past the slab edge
  const so = f.slabOutline, R = typeof so.r === 'number' ? so.r : Math.min(...so.r), cover = 0.6;    // user: columns well back from the (unchanged) slab edge
  const fit = (x: number, z: number, sx: number, sz: number) => {
    const cx = sx < 0 ? so.x0 + R : so.x1 - R, cz = sz < 0 ? so.z0 + R : so.z1 - R;   // arc centre of that corner
    const reach = (R - cover) / Math.SQRT2;
    const ox = sx < 0 ? Math.max(x, cx - reach) : Math.min(x, cx + reach);
    const oz = sz < 0 ? Math.max(z, cz - reach) : Math.min(z, cz + reach);
    const x0 = sx < 0 ? ox : ox - c, z0 = sz < 0 ? oz : oz - c;
    return box(x0, x0 + c, cy0, cy1, z0, z0 + c);
  };
  const cols = [
    fit(fr.x0, fr.z1, -1, 1), fit(fr.x1, fr.z1, 1, 1), fit(fr.x1, fr.z0, 1, -1), fit(fr.x0, fr.z0, -1, -1),
  ].map((g, i) => mesh(`Column_${i + 1}`, g, m.concrete));
  // The measured ground beam (beamY) lies entirely inside the L1 slab, so it is not built.

  // top: parapet ring behind the top band (starts on the L5 slab top) + the L5 volume
  const t = cfg.top;
  const l5Top = f.slabs[f.slabs.length - 1][1];
  const parapet = mesh('Parapet_L5', ring(t.parapet.outline, t.parapet.thickness, Math.max(t.parapet.y0, l5Top), t.parapet.y1), m.concrete);
  const rf = t.volume.roof;
  const volume = mesh('RoofVolume_L5', extrudePlan(roundedRectPoints(t.volume.outline), t.volume.y0, rf ? rf.y : t.volume.y1), m.volume);
  const topParts = [parapet, volume];
  if (rf) topParts.push(mesh('RoofVolume_Parapet', ring(t.volume.outline, rf.parapet, rf.y, t.volume.y1), m.volume));

  return group('Massing', [
    group('Slabs', slabs), group('SlabBands', bands), group('Ceilings', ceilings),
    group('GroundFrame', cols), group('Top', topParts),
  ]);
}
