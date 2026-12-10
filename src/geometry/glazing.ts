import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingConfig } from '../model/config';
import type { Materials } from '../materials/materials';
import { buildPerimeter, evalPerimeter, type Perimeter, type PerimSeg } from './perimeter';
import { group, insetRect, mesh, MeshBuilder, ring } from './util';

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
  const PROUD = 0.025;   // mullions/transoms stand 25 mm proud of the glass face (no z-fighting)
  const TH = width;      // user 2026-12-10: transoms 50 high, same as the mullion width
  const stations = [...new Set(panes.map((p) => +p.u0.toFixed(4)))].map((u) => ({ u, seg: panes.find((p) => +p.u0.toFixed(4) === u)!.seg }));

  // user 2026-12-09: spandrel round the edge beam on the listed slabs: the vision glass below stops 25 under the beam
  // soffit; transom (bottom) + spandrel glass + transom (top) cover beam + slab up to the sill above
  const sp = f.spandrel, beamD = f.beams?.enabled ? f.beams.depth : 0;
  const glz = f.glazing.map(([a, b], k) => (sp?.slabs.includes(k + 1) ? [a, Math.min(b, f.slabs[k + 1][1] - beamD - 0.025)] : [a, b]) as [number, number]);
  const floors = glz.map(([y0, y1], k) => {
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
    // user 2026-12-10: mullions run on up over the spandrel zone to the sill above
    const vTop = sp?.slabs.includes(k + 1) && glz[k + 1] ? glz[k + 1][0] - TH : y1 + TH;
    const verts = stations.map(({ u, seg }) => {
      const p = evalPerimeter(per, u, seg);
      const g = new THREE.BoxGeometry(width, vTop - (y0 - TH), depth);
      g.rotateY(Math.atan2(p.nx, p.nz));
      g.translate(p.x - p.nx * (depth / 2 - PROUD), (y0 - TH + vTop) / 2, p.z - p.nz * (depth / 2 - PROUD));
      return g;
    });
    const transoms = [y0 - TH, y1].map((y) => ring(insetRect(f.glassLine, -PROUD), depth, y, y + TH));
    const frame = mesh(`Mullions_L${k + 1}`, mergeGeometries([...verts, ...transoms].map((g) => (g.index ? g.toNonIndexed() : g)))!, m.mullion);
    return group(`Glazing_L${k + 1}`, [glass, spandrel, walls, frame]);
  });

  // transom (opaque spandrel) on the glass line over each upper slab edge: from the glass head below to the
  // glass sill above (terrace: to the slab top). L1 slab protrudes and stays exposed. user 2026-12-07 (section)
  const tr: (readonly [number, number])[] = [], spGlass: THREE.BufferGeometry[] = [];
  glz.slice(0, -1).forEach(([, y1], k) => {
    const a = y1 + TH, b = glz[k + 1][0] - TH;
    if (!sp?.slabs.includes(k + 1)) { tr.push([a, b]); return; }
    const T = sp.transom;
    tr.push([a, a + T], [b - T, b]);                                                  // bottom + top transom
    spGlass.push(ring(insetRect(f.glassLine, 0.012), 0.012, a + T, b - T));          // spandrel glass on the glass plane
  });
  const last = glz[glz.length - 1][1], tTop = f.slabs[f.slabs.length - 1][1];
  if (tTop > last + TH + 0.003) tr.push([last + TH, tTop] as const);
  const transomPanels = mesh('Glazing_Transoms', mergeGeometries(tr.map(([a, b]) => ring(f.glassLine, depth, a, b)).map((g) => (g.index ? g.toNonIndexed() : g)))!, m.mullion);
  // user 2026-12-10: spandrel glass transparent, same material as the vision glass
  const spandrels = spGlass.length ? [mesh('Glazing_Spandrel', mergeGeometries(spGlass.map((g) => (g.index ? g.toNonIndexed() : g)))!, m.glass)] : [];
  spandrels.forEach((s) => (s.castShadow = false));

  // ground-floor lobby: glass on four sides of the frame between z0..z1
  // lobby glass top clipped to the L1 slab underside (source glass runs 51 mm into the slab)
  const fr = cfg.ground.frame;
  // user 2026-12-10: glass + mullions run right up to the L1 slab underside (was stopping 370 short at +3.021)
  const lg = { ...cfg.ground.lobbyGlass, y1: f.slabs[0][0] };
  const mb = new MeshBuilder();
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // user 2026-12-08: GL1 entrance door (Fybros plans.pdf A-000 stilt plan): 1650 double glass swing door on the +x
  // glass line, centred on the MS bridge between the grid 2 and 3 columns, 2400 high, glass fanlight above
  const dr = { z0: -45.565, z1: -43.915, top: lg.y0 + 2.4 };
  const qx = (za: number, zb: number, ya: number, yb: number) => mb.quad(V(fr.x1, ya, zb), V(fr.x1, ya, za), V(fr.x1, yb, za), V(fr.x1, yb, zb));
  qx(lg.z0, dr.z0, lg.y0, lg.y1); qx(dr.z1, lg.z1, lg.y0, lg.y1); qx(dr.z0, dr.z1, dr.top, lg.y1);   // +x around the door
  mb.quad(V(fr.x0, lg.y0, lg.z0), V(fr.x0, lg.y0, lg.z1), V(fr.x0, lg.y1, lg.z1), V(fr.x0, lg.y1, lg.z0)); // -x
  mb.quad(V(fr.x0, lg.y0, lg.z1), V(fr.x1, lg.y0, lg.z1), V(fr.x1, lg.y1, lg.z1), V(fr.x0, lg.y1, lg.z1)); // +z
  mb.quad(V(fr.x1, lg.y0, lg.z0), V(fr.x0, lg.y0, lg.z0), V(fr.x0, lg.y1, lg.z0), V(fr.x1, lg.y1, lg.z0)); // -z
  const lobby = mesh('Glass_Lobby', mb.build(), m.glass);
  lobby.castShadow = false;

  // user 2026-12-08: stilt glass mullions, 50 × 100 black aluminium, ≤ 1200 c/c on all four sides + sill and head
  const bx = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return g.toNonIndexed();
  };
  const MW = 0.05, MD = 0.1, H = (y: number) => [y - MW / 2, y + MW / 2] as const;
  const fm: THREE.BufferGeometry[] = [];
  const posts = (a: number, b: number, skip?: [number, number]) => {
    const n = Math.max(1, Math.ceil((b - a) / 1.2));
    return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n).filter((s) => !skip || s < skip[0] - 0.05 || s > skip[1] + 0.05);
  };
  for (const x of [fr.x0, fr.x1]) {   // ±x faces: posts along z (+x skips the door, which brings its own frame)
    for (const z of posts(lg.z0, lg.z1, x === fr.x1 ? [dr.z0, dr.z1] : undefined)) fm.push(bx(x - MD / 2, x + MD / 2, lg.y0, lg.y1, z - MW / 2, z + MW / 2));
    for (const y of [lg.y0 + MW / 2, lg.y1 - MW / 2]) fm.push(bx(x - MD / 2, x + MD / 2, ...H(y), lg.z0, lg.z1));
  }
  for (const z of [lg.z0, lg.z1]) {   // ±z faces: posts along x
    for (const x of posts(fr.x0, fr.x1)) fm.push(bx(x - MW / 2, x + MW / 2, lg.y0, lg.y1, z - MD / 2, z + MD / 2));
    for (const y of [lg.y0 + MW / 2, lg.y1 - MW / 2]) fm.push(bx(fr.x0, fr.x1, ...H(y), z - MD / 2, z + MD / 2));
  }
  // door frame: jambs + head transom (75 wide), meeting stile, frameless 12 mm leaves, SS pull handles both sides
  const FW = 0.075, xd = fr.x1, zm = (dr.z0 + dr.z1) / 2;
  fm.push(bx(xd - MD / 2, xd + MD / 2, lg.y0, lg.y1, dr.z0 - FW, dr.z0), bx(xd - MD / 2, xd + MD / 2, lg.y0, lg.y1, dr.z1, dr.z1 + FW),
    bx(xd - MD / 2, xd + MD / 2, dr.top, dr.top + FW, dr.z0, dr.z1));
  const leaves = new MeshBuilder(), hw: THREE.BufferGeometry[] = [];
  for (const [a, b] of [[dr.z0 + 0.005, zm - 0.003], [zm + 0.003, dr.z1 - 0.005]]) {
    leaves.quad(V(xd, lg.y0 + 0.01, b), V(xd, lg.y0 + 0.01, a), V(xd, dr.top - 0.003, a), V(xd, dr.top - 0.003, b));
    fm.push(bx(xd - 0.03, xd + 0.03, lg.y0 + 0.01, lg.y0 + 0.11, a, b), bx(xd - 0.03, xd + 0.03, dr.top - 0.1, dr.top - 0.003, a, b));   // patch rails
    const zh = a < zm ? b - 0.1 : a + 0.1;   // pull handles near the meeting edge
    for (const s of [-1, 1]) {
      hw.push(bx(xd + s * 0.06 - 0.0125, xd + s * 0.06 + 0.0125, lg.y0 + 0.6, lg.y0 + 1.8, zh - 0.0125, zh + 0.0125));
      for (const y of [lg.y0 + 0.7, lg.y0 + 1.7]) hw.push(bx(Math.min(xd, xd + s * 0.06), Math.max(xd, xd + s * 0.06), y - 0.01, y + 0.01, zh - 0.01, zh + 0.01));
    }
  }
  const doorGlass = mesh('Glass_Door_GL1', leaves.build(), m.glass);
  doorGlass.castShadow = false;
  const frames = mesh('Mullions_Stilt', mergeGeometries(fm)!, m.mullion);
  const handles = mesh('Door_GL1_Handles', mergeGeometries(hw)!, new THREE.MeshStandardMaterial({ color: '#c9ccd0', metalness: 0.9, roughness: 0.25 }));

  return group('Glazing', [...floors, transomPanels, ...spandrels, lobby, frames, doorGlass, handles]);
}
