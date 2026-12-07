import * as THREE from 'three';
import type { BuildingConfig, StyleId } from '../model/config';
import { createMaterials } from '../materials/materials';
import { layoutSkin, buildSkin, type SkinLayout } from './skin';
import { buildMassing } from './massing';
import { buildGlazing } from './glazing';
import { buildSite } from './site';
import { buildCanopy } from './canopy';
import { buildSignage } from './signage';
import { buildSupports } from './supports';
import { buildBand } from './band';
import { buildStair, buildOHT } from './stair';
import { buildInteriors } from './interiors';
import { buildCurveEdges, buildCurvatureComb, curveStats, type CurveStats } from './curves';
import { sampleProfile } from './perimeter';
import { buildFlaps } from './flaps';
import { applyApertures, type ApertureStats, type Hole } from './apertureField';

export interface BuildResult {
  root: THREE.Group;
  skin: SkinLayout;
  holes: Hole[];
  /** debug overlays — never exported */
  overlays: { comb: THREE.LineSegments | null };
  stats: { panels: number; trimmed: number; perFace: Record<string, number>; triangles: number; apertures: ApertureStats; curves: Record<'A' | 'B', CurveStats> | null };
}

/**
 * THE geometry function: config → three.js scene graph.
 * Viewer, exporters and checks all consume this output; nothing else creates geometry.
 */
export function buildBuilding(cfg: BuildingConfig, style: StyleId = 'realistic'): BuildResult {
  const mats = createMaterials(cfg, style);
  const skin = layoutSkin(cfg);
  const ap = applyApertures(cfg, skin);

  const skinGroup = buildSkin(cfg, skin, mats.skin);
  const support = buildSupports(cfg, skin, mats.support, mats.catwalk);       // steel behind the joints, on the Skin layer
  if (support) skinGroup.add(support);
  const band = buildBand(cfg, skin, mats.concrete);   // cast-concrete finish (user 2026-12-07)                               // return band skin → glass at every free edge
  if (band) skinGroup.add(band);
  const flaps = buildFlaps(cfg, skin, mats.skin);                            // punched-disc option: the discs, hinged and tilted
  if (flaps) skinGroup.add(flaps);

  const root = new THREE.Group();
  root.name = 'Fybros';
  root.add(
    buildSite(cfg, mats),
    buildMassing(cfg, mats),
    buildGlazing(cfg, mats),
    ...(cfg.skin.off ? [] : [skinGroup, buildCurveEdges(cfg, skin.perimeter, mats, (u) => sampleProfile(skin.bottom, u))]),
    buildCanopy(cfg, skin, mats, typeof ap.stats.facades.N.d === 'number' ? ap.stats.facades.N.d : 0),
    buildSignage(cfg, mats),
    buildStair(cfg, mats),
    buildInteriors(cfg, mats),
    buildOHT(cfg, mats),
  );

  const perFace: Record<string, number> = {};
  for (const p of skin.pieces) perFace[p.column.face] = (perFace[p.column.face] ?? 0) + 1;
  let triangles = 0;
  root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (g) triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return {
    root, skin, holes: ap.holes,
    overlays: { comb: cfg.curves.enabled && cfg.curves.comb ? buildCurvatureComb(cfg, skin.perimeter) : null },
    stats: { panels: skin.pieces.length, trimmed: skin.pieces.filter((p) => p.trimmed).length, perFace, triangles, apertures: ap.stats, curves: cfg.curves.enabled ? curveStats(cfg) : null },
  };
}
