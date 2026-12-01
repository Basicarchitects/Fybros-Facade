import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingConfig } from '../model/config';
import type { Materials } from '../materials/materials';
import { buildPerimeter, evalPerimeter } from './perimeter';
import { group, mesh, MeshBuilder, ring } from './util';

/** Vertical glass ribbon following a rounded-rect outline. */
function glassRibbon(cfg: BuildingConfig, y0: number, y1: number): THREE.BufferGeometry {
  const per = buildPerimeter(cfg.floors.glassLine);
  const mb = new MeshBuilder();
  for (const s of per.segs) {
    const n = s.kind === 'arc' ? 12 : 1;
    for (let i = 0; i < n; i++) {
      const a = evalPerimeter(per, s.u0 + (s.len * i) / n, s);
      const b = evalPerimeter(per, s.u0 + (s.len * (i + 1)) / n, s);
      const i0 = mb.vertex(a.x, y0, a.z, a.nx, 0, a.nz);
      const i1 = mb.vertex(b.x, y0, b.z, b.nx, 0, b.nz);
      const i2 = mb.vertex(b.x, y1, b.z, b.nx, 0, b.nz);
      const i3 = mb.vertex(a.x, y1, a.z, a.nx, 0, a.nz);
      mb.tri(i0, i1, i2); mb.tri(i0, i2, i3);
    }
  }
  return mb.build();
}

/** Mullion positions (u) on the frame line: fixed pitch on flats, `perCorner` on arcs. */
function mullionStations(cfg: BuildingConfig) {
  const per = buildPerimeter(cfg.floors.frameLine);
  const { pitchLong, pitchShort, perCorner } = cfg.floors.mullion;
  const out: { u: number; seg: (typeof per.segs)[number] }[] = [];
  for (const s of per.segs) {
    if (s.kind === 'line') {
      const pitch = s.face === 'left' || s.face === 'right' ? pitchLong : pitchShort;
      const n = Math.round(s.len / pitch);
      for (let i = 0; i <= n; i++) out.push({ u: s.u0 + (s.len * i) / n, seg: s });
    } else {
      for (let i = 1; i <= perCorner; i++) out.push({ u: s.u0 + (s.len * i) / (perCorner + 1), seg: s });
    }
  }
  return { per, out };
}

export function buildGlazing(cfg: BuildingConfig, m: Materials): THREE.Group {
  const f = cfg.floors;
  const { per, out } = mullionStations(cfg);
  const { width, depth } = f.mullion;

  const floors = f.glazing.map(([y0, y1], k) => {
    const glass = mesh(`Glass_L${k + 1}`, glassRibbon(cfg, y0, y1), m.glass);
    glass.castShadow = false;
    const verts = out.map(({ u, seg }) => {
      const p = evalPerimeter(per, u, seg);
      const g = new THREE.BoxGeometry(width, y1 - y0 + 0.054, depth);
      const ang = Math.atan2(p.nx, p.nz);
      g.rotateY(ang);
      g.translate(p.x - (p.nx * depth) / 2, (y0 + y1) / 2, p.z - (p.nz * depth) / 2);
      return g;
    });
    const transoms = [y0 - 0.027, y1].map((y) => ring(f.frameLine, depth, y, y + 0.027));
    const frame = mesh(`Mullions_L${k + 1}`, mergeGeometries([...verts, ...transoms].map((g) => (g.index ? g.toNonIndexed() : g)))!, m.mullion);
    return group(`Glazing_L${k + 1}`, [glass, frame]);
  });

  // ground-floor lobby: glass on four sides of the frame between z0..z1
  // lobby glass top clipped to the L1 slab underside (source glass runs 51 mm into the slab)
  const fr = cfg.ground.frame;
  const lg = { ...cfg.ground.lobbyGlass, y1: Math.min(cfg.ground.lobbyGlass.y1, f.slabs[0][0]) };
  const mb = new MeshBuilder();
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  mb.quad(V(fr.x1, lg.y0, lg.z1), V(fr.x1, lg.y0, lg.z0), V(fr.x1, lg.y1, lg.z0), V(fr.x1, lg.y1, lg.z1)); // +x
  mb.quad(V(fr.x0, lg.y0, lg.z0), V(fr.x0, lg.y0, lg.z1), V(fr.x0, lg.y1, lg.z1), V(fr.x0, lg.y1, lg.z0)); // -x
  mb.quad(V(fr.x0, lg.y0, lg.z1), V(fr.x1, lg.y0, lg.z1), V(fr.x1, lg.y1, lg.z1), V(fr.x0, lg.y1, lg.z1)); // +z
  mb.quad(V(fr.x1, lg.y0, lg.z0), V(fr.x0, lg.y0, lg.z0), V(fr.x0, lg.y1, lg.z0), V(fr.x1, lg.y1, lg.z0)); // -z
  const lobby = mesh('Glass_Lobby', mb.build(), m.glass);
  lobby.castShadow = false;

  return group('Glazing', [...floors, lobby]);
}
