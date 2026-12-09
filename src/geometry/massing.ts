import * as THREE from 'three';
import type { BuildingConfig } from '../model/config';
import type { Materials } from '../materials/materials';
import { box, group, insetRect, mesh, plate, ring } from './util';
import { roundedRectPoints } from './perimeter';
import { extrudePlan, rectPts } from './util';

/** Slabs, edge bands, ceilings, ground-floor frame, top parapet and the L5 roof volume. */
export function buildMassing(cfg: BuildingConfig, m: Materials): THREE.Group {
  const f = cfg.floors;
  // section (user 2026-12-07): only the L1 (stilt roof) slab protrudes; the upper slabs end behind the glass line,
  // their edge hidden by the glazing transom (glazing.ts)
  const upper = insetRect(f.glassLine, f.mullion.depth);
  const l1Holes = cfg.slabCutouts.enabled ? cfg.slabCutouts.l1.map(rectPts) : [];   // user 2026-12-08: double-height lobby (A-000)
  const slabs = f.slabs.map(([a, b], i) => mesh(`Slab_L${i + 1}`,
    i === 0 ? extrudePlan(roundedRectPoints(f.slabOutline), a, b, l1Holes) : plate(upper, a, b), m.slabEdge));
  // In the source model the bands start inside the slab (coplanar bottoms → z-fighting);
  // only the part above the slab is visible, so start each band at its slab's top.
  // user 2026-12-07: the band clashed with the transom (frameLine = glass line on the straights, R1400 < R1800 at the
  // corners → poked through); it now sits 5 mm behind the transom, so the transom is the front surface
  const bandLine = insetRect(f.glassLine, f.mullion.depth + 0.005);
  const bands = f.bands.map(([a, b], i) => mesh(`SlabBand_L${i + 1}`, ring(bandLine, 0.1, Math.max(a, f.slabs[i][1]), b), m.slab));
  // user 2026-12-09: L01 edge band (450 deep) round the building, below the thinner stilt-roof slab
  if (f.stiltBand) bands.unshift(mesh('StiltBand_L1', ring(f.slabOutline, f.stiltBand.width, f.stiltBand.y[0], f.stiltBand.y[1]), m.slabEdge));
  // user 2026-12-08: perimeter edge beams per the section (600 × 450 below slab top) under L2–L4 + terrace, behind the band
  const bm = f.beams, beamLine = insetRect(bandLine, 0.1);
  const beams = bm?.enabled ? f.slabs.slice(1).map(([, top], i) =>
    mesh(`EdgeBeam_L${i + 2}`, ring(beamLine, bm.width, top - bm.depth, top), m.slab)) : [];
  // user 2026-12-09: interior grid beams ('Structure for beams.pdf') under every slab, top = slab top
  for (const [, top] of f.slabs) for (const b of f.gridBeams ?? []) {
    const h = b.w / 2;
    beams.push(mesh('GridBeam', b.x0 === b.x1
      ? box(b.x0 - h, b.x0 + h, top - b.d, top, Math.min(b.z0, b.z1), Math.max(b.z0, b.z1))
      : box(Math.min(b.x0, b.x1), Math.max(b.x0, b.x1), top - b.d, top, b.z0 - h, b.z0 + h), m.slab));
  }
  // user 2026-12-09: floor finish over the top of slab on every level, inside the glass line (L01 keeps the lobby cutouts)
  const fin = f.finish ?? 0, finishes = fin > 0 ? f.slabs.map(([, top], i) => mesh(`Flooring_L${i + 1}`,
    extrudePlan(roundedRectPoints(upper), top, top + fin, i === 0 ? l1Holes : []), m.slab)) : [];
  const ceilings = f.ceilings.map(([a, b], i) => mesh(`Ceiling_L${i + 1}`, plate(f.frameLine, a, b), m.slab));

  // perimeter RC columns from the plans (stilt FFL → terrace slab), each behind a frosted pane of the glazing
  const [cy0, cy1] = f.columnY;
  const cols = f.columns.map((c, i) => mesh(`Column_${i + 1}`, box(c.x0, c.x1, cy0, cy1, c.z0, c.z1), m.concrete));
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
    group('Slabs', slabs), group('Flooring', finishes), group('SlabBands', bands), group('EdgeBeams', beams), group('Ceilings', ceilings),
    group('GroundFrame', cols), group('Top', topParts),
  ]);
}
