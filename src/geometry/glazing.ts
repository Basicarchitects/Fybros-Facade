import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingConfig } from '../model/config';
import type { Materials } from '../materials/materials';
import { buildPerimeter, evalPerimeter, type Perimeter, type PerimSeg } from './perimeter';
import { group, mesh, MeshBuilder, ring } from './util';

type PaneKind = 'glass' | 'frost' | 'recess' | 'void';
interface Pane { u0: number; u1: number; kind: PaneKind; seg: PerimSeg }

/** Pane layout on the glass line: straight faces from the elevations (scaled to the face), each fillet as two curved panes split at 45°. */
function paneLayout(cfg: BuildingConfig): { per: Perimeter; panes: Pane[] } {
  const per = buildPerimeter(cfg.floors.glassLine);
  const spec = cfg.floors.panes;
  const panes: Pane[] = [];
  for (const s of per.segs) {
    if (s.kind === 'arc') {
      const h = s.u0 + s.len / 2;
      panes.push({ u0: s.u0, u1: h, kind: 'glass', seg: s }, { u0: h, u1: s.u0 + s.len, kind: 'glass', seg: s });
      continue;
    }
    const list = spec[s.face as keyof typeof spec] ?? [1];
    const w = list.map((p) => (typeof p === 'number' ? p : p[0]));
    const k = s.len / w.reduce((a, b) => a + b, 0);
    let u = s.u0;
    list.forEach((p, i) => {
      const u1 = i === list.length - 1 ? s.u0 + s.len : u + w[i] * k;
      panes.push({ u0: u, u1, kind: typeof p === 'number' ? 'glass' : p[1], seg: s });
      u = u1;
    });
  }
  return { per, panes };
}

/** Surface strip along u0..u1 of the glass line, pushed `inset` inward (curved panes subdivided). */
function strip(mb: MeshBuilder, per: Perimeter, p: Pane, y0: number, y1: number, inset = 0) {
  const n = p.seg.kind === 'arc' ? 8 : 1;
  for (let i = 0; i < n; i++) {
    const a = evalPerimeter(per, p.u0 + ((p.u1 - p.u0) * i) / n, p.seg);
    const b = evalPerimeter(per, p.u0 + ((p.u1 - p.u0) * (i + 1)) / n, p.seg);
    const ax = a.x - a.nx * inset, az = a.z - a.nz * inset, bx = b.x - b.nx * inset, bz = b.z - b.nz * inset;
    const i0 = mb.vertex(ax, y0, az, a.nx, 0, a.nz), i1 = mb.vertex(bx, y0, bz, b.nx, 0, b.nz);
    const i2 = mb.vertex(bx, y1, bz, b.nx, 0, b.nz), i3 = mb.vertex(ax, y1, az, a.nx, 0, a.nz);
    mb.tri(i0, i1, i2); mb.tri(i0, i2, i3);
  }
}

/** Solid infill set back behind the glass line (−150 walls, 1350 cutout): back face + two returns. */
function infill(mb: MeshBuilder, per: Perimeter, p: Pane, y0: number, y1: number, depth: number) {
  strip(mb, per, p, y0, y1, depth);
  for (const u of [p.u0, p.u1]) {
    const q = evalPerimeter(per, u, p.seg);
    const V = (d: number, y: number) => new THREE.Vector3(q.x - q.nx * d, y, q.z - q.nz * d);
    mb.quad(V(0, y0), V(depth, y0), V(depth, y1), V(0, y1));
  }
}

export function buildGlazing(cfg: BuildingConfig, m: Materials): THREE.Group {
  const f = cfg.floors;
  const { per, panes } = paneLayout(cfg);
  const { width, depth } = f.mullion;
  const stations = [...new Set(panes.map((p) => +p.u0.toFixed(4)))].map((u) => ({ u, seg: panes.find((p) => +p.u0.toFixed(4) === u)!.seg }));

  const floors = f.glazing.map(([y0, y1], k) => {
    const clear = new MeshBuilder(), frost = new MeshBuilder(), solid = new MeshBuilder();
    for (const p of panes) {
      if (p.kind === 'glass') strip(clear, per, p, y0, y1);
      else if (p.kind === 'frost') strip(frost, per, p, y0, y1);
      else infill(solid, per, p, y0, y1, p.kind === 'void' ? 1.35 : 0.15);
    }
    const glass = mesh(`Glass_L${k + 1}`, clear.build(), m.glass);
    const spandrel = mesh(`GlassFrosted_L${k + 1}`, frost.build(), m.glass)   // user 2026-12-03: column panes same glass as the rest;
    const walls = mesh(`GlassInfill_L${k + 1}`, solid.build(), m.concrete);
    glass.castShadow = false;
    const verts = stations.map(({ u, seg }) => {
      const p = evalPerimeter(per, u, seg);
      const g = new THREE.BoxGeometry(width, y1 - y0 + 0.054, depth);
      g.rotateY(Math.atan2(p.nx, p.nz));
      g.translate(p.x - (p.nx * depth) / 2, (y0 + y1) / 2, p.z - (p.nz * depth) / 2);
      return g;
    });
    const transoms = [y0 - 0.027, y1].map((y) => ring(f.glassLine, depth, y, y + 0.027));
    const frame = mesh(`Mullions_L${k + 1}`, mergeGeometries([...verts, ...transoms].map((g) => (g.index ? g.toNonIndexed() : g)))!, m.mullion);
    return group(`Glazing_L${k + 1}`, [glass, spandrel, walls, frame]);
  });

  // transom (opaque spandrel) on the glass line over each upper slab edge: from the glass head below to the
  // glass sill above (terrace: to the slab top). L1 slab protrudes and stays exposed. user 2026-12-07 (section)
  const tr = f.glazing.slice(0, -1).map(([, y1], k) => [y1 + 0.027, f.glazing[k + 1][0] - 0.027] as const);
  const last = f.glazing[f.glazing.length - 1][1], tTop = f.slabs[f.slabs.length - 1][1];
  if (tTop > last + 0.03) tr.push([last + 0.027, tTop] as const);
  const transomPanels = mesh('Glazing_Transoms', mergeGeometries(tr.map(([a, b]) => ring(f.glassLine, depth, a, b)).map((g) => (g.index ? g.toNonIndexed() : g)))!, m.mullion);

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

  return group('Glazing', [...floors, transomPanels, lobby]);
}
