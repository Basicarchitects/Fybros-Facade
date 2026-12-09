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
import { getOutline } from './util';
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

  // level shift (user 2026-12-08): the wall canopy and the stair are built at the shifted levels (they span the shift line),
  // the rest of the building is built as drawn and moved down after; the site never moves
  const ls = cfg.levelShift, sh = (y: number) => (!ls ? y : y > ls.above ? y + ls.dy : ls.cap !== undefined && y > ls.cap ? ls.cap : y);
  const wallCan = !!ls && !cfg.canopyBlend.enabled;   // canopy y0/y1 are stored at the shifted levels (user 2026-12-08: sliders show real heights)
  const canopy = buildCanopy(cfg,
    skin, mats, typeof ap.stats.facades.N.d === 'number' ? ap.stats.facades.N.d : 0);
  const root = new THREE.Group();
  root.name = 'Fybros';
  root.add(
    buildSite(cfg, mats),
    buildMassing(cfg, mats),
    buildGlazing(cfg, mats),
    ...(cfg.skin.off ? [] : [skinGroup, buildCurveEdges(cfg, skin.perimeter, mats, (u) => sampleProfile(skin.bottom, u))]),
    canopy,
    buildSignage(cfg, mats),
    buildStair(cfg, mats),
    buildInteriors(cfg, mats),
    buildOHT(cfg, mats),
  );

  if (ls) {
    const keep = new Set<THREE.Object3D>(root.children.filter((o) => o.name === 'Site' || o.name === 'Stair' || (wallCan && o === canopy)));
    shiftLevels(root, keep, sh);
  }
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

/** move every vertex above the shift line (world y), skipping the kept subtrees; instances move by their origin */
function shiftLevels(root: THREE.Object3D, keep: Set<THREE.Object3D>, sh: (y: number) => number) {
  root.updateMatrixWorld(true);
  const done = new Set<THREE.BufferGeometry>(), v = new THREE.Vector3(), inv = new THREE.Matrix4(), m = new THREE.Matrix4();
  const visit = (o: THREE.Object3D) => {
    if (keep.has(o)) return;
    const im = o as THREE.InstancedMesh, g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (im.isInstancedMesh) {
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, m); v.setFromMatrixPosition(m).applyMatrix4(im.matrixWorld);
        const dy = sh(v.y) - v.y;
        if (dy) { m.elements[13] += dy / (im.matrixWorld.elements[5] || 1); im.setMatrixAt(i, m); }
      }
      im.instanceMatrix.needsUpdate = true;
    } else {
      inv.copy(o.matrixWorld).invert();
      // the viewer outline (panel contours, hole rims) moves with its mesh (user 2026-12-09: rims sat 145 above the holes)
      for (const gg of [g, getOutline(o)]) {
        if (!gg?.attributes.position || done.has(gg)) continue;
        done.add(gg);
        const p = gg.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
          const y = sh(v.y);
          if (y !== v.y) { v.y = y; v.applyMatrix4(inv); p.setXYZ(i, v.x, v.y, v.z); }
        }
        p.needsUpdate = true; gg.computeBoundingBox(); gg.computeBoundingSphere();
      }
    }
    o.children.forEach(visit);
  };
  visit(root);
}
