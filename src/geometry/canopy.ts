import * as THREE from 'three';
import type { BuildingConfig, Profile, Vec2 } from '../model/config';
import type { Materials } from '../materials/materials';
import { box, group, mesh, MeshBuilder, setOutline } from './util';
import { evalPerimeter, sampleProfile, segAt } from './perimeter';
import { clipPanel, emitPiece, type PanelPiece, type SkinLayout, type SurfaceMap } from './skin';
import { apertureLoops, holeDiameter, makeField } from './apertureField';

/** Baseline: the separate white porch canopy (F5 off). */
function baselineCanopy(cfg: BuildingConfig, m: Materials): THREE.Group {
  const c = cfg.canopy;
  return group('Canopy', [mesh('Canopy_Slab', box(c.x0, c.x1, c.y0, c.y1, c.z0, c.z1), m.canopy)]);
}

const S = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * t * (t * (6 * t - 15) + 10); };

/**
 * F5: the skin peels off the Zone B edge as ONE surface.
 * Ribbon coordinates (u, v): u = facade arc length (same columns as the wall), v = −(arc length from the bend start):
 *   v > 0  vertical drop on the wall plane, continuing the skin below the Zone B edge
 *   v ∈ [−πR/2, 0]  quarter bend, tangent-continuous with the wall and the deck
 *   v < −πR/2  deck, out to the projection (with optional droop)
 * v is true arc length, so circular holes stay circular and the aperture field flows over the bend.
 */
/** dNorth: the north facade's single aperture size (perFace sizing) – the canopy peels out of the north face */
export function buildCanopy(cfg: BuildingConfig, layout: SkinLayout, m: Materials, dNorth = 0): THREE.Group {
  const cb = cfg.canopyBlend;
  if (!cb.enabled) return baselineCanopy(cfg, m);

  const per = layout.perimeter;
  const R = cb.bendRadius, D = cb.projection, bend = (Math.PI * R) / 2;
  const jv = cfg.skin.jointV;
  const yEdge = (u: number) => sampleProfile(layout.bottom, u);            // Zone B edge (curved or measured)

  // deck level per u. "follow": the skin peels straight off the local Zone B edge (no vertical drop).
  // "level": deck at deckY, reached by a perforated vertical tongue under the edge; where the edge is
  // lower than deckY + R the deck follows it down, so the surface stays one continuous peel.
  const yDeck = (u: number) => {
    const peel = yEdge(u) - jv - R;
    return cb.deckMode === 'follow' ? peel : Math.min(cb.deckY, peel);
  };

  const dProj = (u: number) => {                                         // plan end shape
    if (cb.endShape === 'straight') return D;
    // rounded: elliptical taper to zero projection at the ends → the peel closes back into the wall
    const r = Math.min(cb.endRadius, (cb.u1 - cb.u0) / 2);
    const e = Math.min(u - cb.u0, cb.u1 - u);
    if (e >= r) return D;
    const k = (r - e) / r;
    return D * Math.sqrt(Math.max(0, 1 - k * k));
  };
  const vMax = (u: number) => yEdge(u) - jv - (yDeck(u) + R);               // top of the ribbon (one joint below the skin)
  const vMin = (u: number) => {                                          // free edge (bend truncated when projection < R)
    const d = dProj(u);
    return d >= R ? -(bend + d - R) : -R * Math.acos(Math.max(-1, 1 - d / R));
  };

  const section = (u: number, v: number) => {
    const w = -v, yd = yDeck(u);
    if (w <= 0) return { h: 0, y: yd + R + v, ch: 1, cy: 0 };          // (ch, cy) = outward surface normal in (h, y)
    if (w <= bend) { const f = w / R; return { h: R * (1 - Math.cos(f)), y: yd + R - R * Math.sin(f), ch: Math.cos(f), cy: Math.sin(f) }; }
    const q = (w - bend) / Math.max(1e-6, D - R);
    const slope = (2 * cb.droop * q) / Math.max(1e-6, D - R);
    const n = Math.hypot(slope, 1);
    return { h: R + (w - bend), y: yd - cb.droop * q * q, ch: slope / n, cy: 1 / n };
  };
  const map: SurfaceMap = (u, v, off) => {
    const p = evalPerimeter(per, u);
    const s = section(u, v);
    return {
      x: p.x + p.nx * (s.h + s.ch * off), y: s.y + s.cy * off, z: p.z + p.nz * (s.h + s.ch * off),
      nx: p.nx * s.ch, ny: s.cy, nz: p.nz * s.ch,
    };
  };

  // profiles for the clipper (bottom = free edge, top = joint under the Zone B edge)
  const prof = (f: (u: number) => number): Profile => {
    const p: Profile = [];
    for (let u = cb.u0; u < cb.u1; u += 0.05) p.push([u, f(u)]);
    p.push([cb.u1, f(cb.u1)]);
    return p;
  };
  const bottom = prof(vMin), top = prof(vMax);

  // columns = the wall's panel columns clipped to the canopy extent → the grid flows from the wall
  const cols = layout.columns
    .filter((c) => c.u1 > cb.u0 && c.u0 < cb.u1)
    .map((c) => ({ ...c, u0: Math.max(c.u0, cb.u0), u1: Math.min(c.u1, cb.u1) }));
  // rows in v: one bend row, deck rows of rowPitch, wall-drop rows of rowPitch
  const vTop = Math.max(...top.map((p) => p[1])), vBot = Math.min(...bottom.map((p) => p[1]));
  const bounds = [0, -bend];
  for (let v = -bend - cb.rowPitch; v > vBot; v -= cb.rowPitch) bounds.push(v);
  bounds.push(vBot - 0.01);
  for (let v = cb.rowPitch; v < vTop; v += cb.rowPitch) bounds.unshift(v);
  bounds.unshift(vTop + 0.01);
  const rows: Vec2[] = [];
  for (let i = 0; i + 1 < bounds.length; i++) rows.push([bounds[i + 1] + jv / 2, bounds[i] - jv / 2]);

  // aperture field continues; openness fades towards the free edge
  const a = cfg.skin.apertures;
  const field = makeField(cfg, layout);
  // perFace: the size cannot change within the facade → keep the north size, thin the holes out toward the tip instead
  const perFace = a.graded && a.sizing === 'perFace' && dNorth > 0;
  const pieces: PanelPiece[] = [];
  for (const col of cols) {
    rows.forEach(([r0, r1], ri) => {
      for (const p of clipPanel(col, r0, r1, bottom, top, 0.04)) {
        const piece: PanelPiece = { column: col, row: ri, outline: p.outline, trimmed: true, holes: [] };
        if (cfg.skin.showHoles) {
          const W = col.u1 - col.u0, H = r1 - r0;
          const dAt = (u: number, v: number) => {
            const q = map(u, v, 0);
            const base = perFace ? dNorth : a.graded ? holeDiameter(a, field(q.x, q.y, q.z, u)) : cfg.skin.holes[cfg.skin.faces[col.faceIndex].holeType].d;
            return perFace ? base : base * keepAt(v);
          };
          /** openness factor along the peel: 1 on the wall → cb.openness at the tip */
          const keepAt = (v: number) => 1 + (cb.openness - 1) * (v >= 0 ? 0 : S(-v / (bend + D - R)));
          const dRef = Math.max(0.05, dAt((col.u0 + col.u1) / 2, (r0 + r1) / 2));
          const uniform = a.graded && a.layout === 'uniform';
          const pitch = uniform ? (col.u1 - col.u0 > 0.3 ? W / Math.max(1, Math.round(a.holesAcross * W / 1.194)) : W) : Math.max(dRef / a.fill, dRef + 2 * a.minLigament);
          const kc = Math.max(1, Math.round(W / pitch)), kr = Math.max(1, Math.floor(H / pitch + 0.15));
          const cw = W / kc, ch = H / kr;
          for (let i = 0; i < kc; i++) for (let j = 0; j < kr; j++) {
            const u = col.u0 + (i + 0.5) * cw, v = r0 + (j + 0.5) * ch;
            const d = Math.min(dAt(u, v), Math.min(cw, ch) - 2 * a.minLigament);
            if (d < 0.04) continue;                                       // solid zone
            if (perFace) {                                                // same size, fewer holes toward the tip
              const h = Math.sin(u * 127.1 + v * 311.7) * 43758.5453;
              if (h - Math.floor(h) > keepAt(v) * keepAt(v)) continue;  // area factor = size factor² of the graded version
            }
            if (!inside(u, v, p.outline, d / 2 + a.minLigament)) continue;
            piece.holes.push(...apertureLoops(a.graded ? a.shape : undefined, u, v, d, cfg.skin.circleSegments, Math.round(u / cw) + j + ri * kr, a.minLigament));
          }
        }
        pieces.push(piece);
      }
    });
  }

  const mb = new MeshBuilder();
  for (const piece of pieces) emitPiece(mb, per, piece, cfg.skin.thickness, cfg.skin.cornerArcDivisions, map, R / 6);
  const ribbon = mesh('Canopy_SkinPeel', mb.build(), m.skin);
  // loop outlines for the sketch/diagram views (like the wall skin)
  const ol: number[] = [];
  for (const piece of pieces) {
    for (const loop of [piece.outline, ...piece.holes]) {
      for (let i = 0; i < loop.length; i++) {
        const [ua, va] = loop[i], [ub, vb] = loop[(i + 1) % loop.length];
        const n = Math.max(1, Math.ceil(Math.abs(vb - va) / (R / 6)));
        for (let k = 0; k < n; k++) for (const t of [k / n, (k + 1) / n]) {
          const q = map(ua + (ub - ua) * t, va + (vb - va) * t, 0.002);
          ol.push(q.x, q.y, q.z);
        }
      }
    }
  }
  const og = new THREE.BufferGeometry();
  og.setAttribute('position', new THREE.Float32BufferAttribute(ol, 3));
  setOutline(ribbon, og);

  const parts: THREE.Object3D[] = [ribbon];

  // free-edge fascia (edge thickness) following the plan end shape
  if (cb.edgeThickness > 0) {
    const fb = new MeshBuilder();
    let prev: number[] | null = null;
    for (let u = cb.u0; u <= cb.u1 + 1e-9; u += Math.min(0.05, (cb.u1 - cb.u0) / 50)) {
      const q = map(u, vMin(u), 0);
      const a0 = fb.vertex(q.x, q.y, q.z, q.nx, 0, q.nz);
      const a1 = fb.vertex(q.x, q.y - cb.edgeThickness, q.z, q.nx, 0, q.nz);
      if (prev) { fb.tri(prev[0], prev[1], a1); fb.tri(prev[0], a1, a0); }
      prev = [a0, a1];
    }
    parts.push(mesh('Canopy_EdgeFascia', fb.build(), m.skin));
  }

  // optional glass layer under the deck
  if (cb.glass) {
    const gb = new MeshBuilder();
    let prev: number[] | null = null;
    for (let u = cb.u0; u <= cb.u1 + 1e-9; u += Math.min(0.1, (cb.u1 - cb.u0) / 50)) {
      const p = evalPerimeter(per, u);
      const h = Math.max(R, dProj(u) - 0.05);
      const y = yDeck(u) - 0.08;
      const a0 = gb.vertex(p.x + p.nx * R * 0.5, y, p.z + p.nz * R * 0.5, 0, -1, 0);
      const a1 = gb.vertex(p.x + p.nx * h, y, p.z + p.nz * h, 0, -1, 0);
      if (prev) { gb.tri(prev[0], a1, prev[1]); gb.tri(prev[0], a0, a1); }
      prev = [a0, a1];
    }
    const g = mesh('Canopy_Glass', gb.build(), m.glass);
    g.castShadow = false;
    parts.push(g);
  }

  // supports
  if (cb.support === 'columns') {
    const g0 = cfg.site.ground.y1;
    for (const u of [cb.u0 + Math.min(cb.endRadius, 1), cb.u1 - Math.min(cb.endRadius, 1)]) {
      const p = evalPerimeter(per, u, segAt(per, u));
      const h = dProj(u) - 0.2;
      const yd = yDeck(u);
      const c = new THREE.CylinderGeometry(0.05, 0.05, yd - g0, 16);
      c.translate(p.x + p.nx * h, (yd + g0) / 2, p.z + p.nz * h);
      parts.push(mesh('Canopy_Column', c, m.mullion));
    }
  }

  return group('Canopy', parts);
}

function inside(u: number, v: number, poly: Vec2[], margin: number): boolean {
  let inn = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) inn = !inn;
  }
  if (!inn) return false;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    const vx = bx - ax, vy = by - ay;
    const t = Math.max(0, Math.min(1, ((u - ax) * vx + (v - ay) * vy) / (vx * vx + vy * vy || 1)));
    if (Math.hypot(u - ax - t * vx, v - ay - t * vy) < margin) return false;
  }
  return true;
}
