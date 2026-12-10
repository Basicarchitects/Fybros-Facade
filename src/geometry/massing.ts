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
  // user 2026-12-09: 'Structure for beams.pdf' – stair well + lift shafts cut through every slab
  const core = f.core, coreHoles = core ? [core.stairWell, core.liftShaft].map(rectPts) : [];
  const lastI = f.slabs.length - 1, rf0 = core?.roof;
  const holesOf = (i: number) => [...(i === 0 ? l1Holes : []), ...coreHoles,
    ...(i === lastI && rf0 ? rf0.holes.map(rectPts) : [])];   // roof: void (user 2026-12-10: no sunk panels, slab runs through at its own level)
  const slabs = f.slabs.map(([a, b], i) => mesh(`Slab_L${i + 1}`,
    i === 0 ? extrudePlan(roundedRectPoints(f.slabOutline), a, b, holesOf(i))
      : coreHoles.length ? extrudePlan(roundedRectPoints(upper), a, b, holesOf(i)) : plate(upper, a, b), m.slabEdge));
  // In the source model the bands start inside the slab (coplanar bottoms → z-fighting);
  // only the part above the slab is visible, so start each band at its slab's top.
  // user 2026-12-07: the band clashed with the transom (frameLine = glass line on the straights, R1400 < R1800 at the
  // corners → poked through); it now sits 5 mm behind the transom, so the transom is the front surface
  const bandLine = insetRect(f.glassLine, f.mullion.depth + 0.005);
  const bands = f.bands.map(([a, b], i) => mesh(`SlabBand_L${i + 1}`, ring(bandLine, 0.1, Math.max(a, f.slabs[i][1]), b), m.slab));
  // user 2026-12-09: L01 edge band (450 deep) round the building, below the thinner stilt-roof slab
  if (f.stiltBand) bands.unshift(mesh('StiltBand_L1', ring(f.slabOutline, f.stiltBand.width, f.stiltBand.y[0], f.stiltBand.y[1]), m.slabEdge));
  // user 2026-12-10: L01 edge beams C / A + the 'RCC LUMP' strips protruding 150 from their outer faces, full beam depth
  const lumps: THREE.Object3D[] = [];
  if (f.rccLump) {
    const top = f.slabs[0][1], bot = top - f.rccLump.depth, L = f.rccLump;
    L.beams.forEach((r, i) => lumps.push(mesh(`EdgeBeam_L1_${i ? 'A' : 'C'}`, box(r.x0, r.x1, bot, top, r.z0, r.z1), m.slab)));
    L.lump.forEach((r, i) => lumps.push(mesh(`RCCLump_L1_${i ? 'A' : 'C'}`, box(r.x0, r.x1, bot, top, r.z0, r.z1), m.concrete)));
  }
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
    extrudePlan(roundedRectPoints(upper), top, top + fin,
      holesOf(i)), m.slab)) : [];   // user 2026-12-10: no sunk toilets, finish runs through
  // SL1 175 thick panels (PDF: grids 1–2 and 4–5 on L01–L02): 25 mm thickening under the 150 slab
  if (core) for (const li of core.thick175) for (const r of core.thickPanels)
    beams.push(mesh('Slab175', box(r.x0, r.x1, f.slabs[li][1] - 0.175, f.slabs[li][1] - 0.15, r.z0, r.z1), m.slabEdge));
  // lift core (230 walls, mid wall between the cars) stilt FFL → lift roof slab, internal RCC dog-leg stair
  const coreParts: THREE.Object3D[] = [];
  const beamBox = (b: { x0: number; z0: number; x1: number; z1: number; w: number; d: number }, top: number, name: string) => {
    const h = b.w / 2;
    return mesh(name, b.x0 === b.x1
      ? box(b.x0 - h, b.x0 + h, top - b.d, top, Math.min(b.z0, b.z1), Math.max(b.z0, b.z1))
      : box(Math.min(b.x0, b.x1), Math.max(b.x0, b.x1), top - b.d, top, b.z0 - h, b.z0 + h), m.slab);
  };
  if (core) {
    // roof slab ('Structure for beams.pdf' roof plan): deeper grid 1/5 beams, 450×725 end beam, B cantilever, sunk TOC panel
    const rTop = f.slabs[lastI][1], R = core.roof;
    for (const b of R.beams) beams.push(beamBox(b, rTop, 'RoofBeam'));
    // stilt slab beams (TOS +525): the typical grid + the stilt-only lines, MS bridge edge beams
    for (const b of [...(f.gridBeams ?? []), ...core.stiltBeams]) beams.push(beamBox(b, core.stiltTop, 'StiltBeam'));
    // mumty roof slab: 230×450 beams round the edge
    const vr = cfg.top.volume;
    if (vr.roof) beams.push(mesh('MumtyBeams', ring(vr.outline, core.mumtyBeam.w, vr.roof.y - core.mumtyBeam.d, vr.roof.y), m.slab));
    // stilt: sump trap door 1500×1500 + manhole covers on the ground
    for (const c of core.covers) coreParts.push(mesh(c.name, box(c.x - c.s / 2, c.x + c.s / 2, c.y, c.y + 0.012, c.z - c.s / 2, c.z + c.s / 2), m.mullion));
  }
  if (core) {
    const L = core.liftShaft, t = core.wall, yTop = core.liftRoof;
    const wy0 = f.columnY[0], wy1 = yTop - 0.15;
    const o = { x0: L.x0 - t, x1: L.x1 + t, z0: L.z0 - t, z1: L.z1 + t };
    coreParts.push(
      mesh('LiftWall_N', box(o.x0, o.x1, wy0, wy1, o.z0, L.z0), m.concrete), mesh('LiftWall_S', box(o.x0, o.x1, wy0, wy1, L.z1, o.z1), m.concrete),
      mesh('LiftWall_W', box(o.x0, L.x0, wy0, wy1, L.z0, L.z1), m.concrete), mesh('LiftWall_E', box(L.x1, o.x1, wy0, wy1, L.z0, L.z1), m.concrete),
      mesh('LiftWall_Mid', box(core.liftMidX - t / 2, core.liftMidX + t / 2, wy0, wy1, L.z0, L.z1), m.concrete),
      mesh('LiftRoofSlab', box(o.x0, o.x1, wy1, yTop, o.z0, o.z1), m.slabEdge));
    // dog-leg: flight 1 (UP, C side) from the floor landing towards grid 2, mid landing at grid 2, flight 2 back
    const S = core.stair, W = core.stairWell, n = S.risers;
    for (let k = 0; k + 1 < S.ffl.length; k++) {
      const y0 = S.ffl[k], r = (S.ffl[k + 1] - y0) / (2 * n), go = (S.zStart - (W.z0 + S.landing)) / n, yl = y0 + n * r;
      for (let s = 0; s < n; s++) {
        const za = S.zStart - s * go, zb = za - go;
        const h1 = y0 + (s + 1) * r, h2 = yl + (s + 1) * r;
        coreParts.push(mesh('Stair_Step', box(S.x1[0], S.x1[1], h1 - r - S.waist, h1, zb, za), m.concrete));
        coreParts.push(mesh('Stair_Step', box(S.x2[0], S.x2[1], h2 - r - S.waist, h2, W.z0 + S.landing + s * go, W.z0 + S.landing + (s + 1) * go), m.concrete));
      }
      coreParts.push(mesh('Stair_Landing', box(W.x0, W.x1, yl - S.waist, yl, W.z0, W.z0 + S.landing), m.concrete));
    }
  }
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
    group('Slabs', slabs), group('Flooring', finishes), group('SlabBands', bands), group('EdgeBeams', beams), group('RCCLump', lumps), group('Ceilings', ceilings),
    group('GroundFrame', cols), group('Top', topParts), group('Core', coreParts),
  ]);
}
