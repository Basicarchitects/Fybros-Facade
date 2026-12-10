import * as THREE from 'three';
import type { BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingConfig } from '../model/config';
import { evalPerimeter, type PanelColumn } from './perimeter';
import { pointInPoly, type PanelPiece, type SkinLayout } from './skin';
import { mesh } from './util';

/**
 * Secondary steel that carries the skin back to the slabs:
 *  - a post (RHS 80 × 120) behind every vertical panel joint, spanning slab to slab wherever panels exist,
 *  - cleat brackets fixing each post end onto / under the slab edge,
 *  - above the top slab the posts cantilever up to the skin top, tied back to the parapet by a horizontal strut.
 * Posts follow the panels: they stop at trims, curved edges and the terrace opening.
 * Per "for canopy and facade ref.pdf" + "facade details and joinery.pdf" (sections): a catwalk at every slab where the skin runs past it —
 * a perforated SS deck flush with TOS spanning the 600 gap from the slab edge to the skin, with an edge angle at the skin.
 */
export function buildSupports(cfg: BuildingConfig, layout: SkinLayout, mat: THREE.Material, walkMat: THREE.Material): THREE.Group | null {
  const s = cfg.skin, per = layout.perimeter, t = s.thickness;
  const W = 0.08, D = 0.12;                                  // post: 80 wide along the facade, 120 deep
  const steel: THREE.BufferGeometry[] = [], walk: THREE.BufferGeometry[] = [];
  let geos = steel;

  /** box member from a to b; `n` = horizontal outward normal, the section's depth axis */
  const member = (a: THREE.Vector3, b: THREE.Vector3, w: number, d: number, n: THREE.Vector3) => {
    const dir = b.clone().sub(a), len = dir.length();
    if (len < 1e-3) return;
    const Y = dir.normalize();
    const Z = n.clone().sub(Y.clone().multiplyScalar(n.dot(Y))).normalize();
    const X = new THREE.Vector3().crossVectors(Y, Z);
    const g = new THREE.BoxGeometry(w, len, d);
    g.applyMatrix4(new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(a.clone().add(b).multiplyScalar(0.5)));
    geos.push(g.toNonIndexed());
  };

  // storeys the posts can span: slab top → next slab bottom; above the top slab: cantilever to the skin top
  const slabs = cfg.floors.slabs;
  const yTop = layout.rows[layout.rows.length - 1][1];
  const spans: { y0: number; y1: number; top: boolean; i: number }[] = [];
  for (let i = 0; i < slabs.length - 1; i++) spans.push({ y0: slabs[i][1], y1: slabs[i + 1][0], top: false, i });
  spans.push({ y0: slabs[slabs.length - 1][1], y1: yTop, top: true, i: slabs.length - 1 });

  const gapL1 = s.outline.x1 - cfg.floors.slabOutline.x1;  // skin outer face → L1 slab edge (600)
  const gapUp = s.outline.x1 - cfg.floors.glassLine.x1;    // upper slabs end behind the glass/transom line (user 2026-12-07)
  const gapOf = (i: number) => (i === 0 ? gapL1 : gapUp);
  const par = cfg.top.parapet, yStrut = par.y1 - 0.12;
  const parapetIn = Math.min(par.outline.x0 - s.outline.x0, s.outline.x1 - par.outline.x1);   // skin → parapet face
  const byCol = new Map<PanelColumn, PanelPiece[]>();
  for (const p of layout.pieces) (byCol.get(p.column) ?? byCol.set(p.column, []).get(p.column)!).push(p);
  const covered = (col: PanelColumn, u: number, y: number) => (byCol.get(col) ?? []).some((p) => pointInPoly(u, y, p.outline));

  const cols = layout.columns, L = per.length;
  for (let i = 0; i < cols.length; i++) {
    const a = cols[i], b = cols[(i + 1) % cols.length];
    const ub = i + 1 === cols.length ? b.u0 + L : b.u0;
    if (ub - a.u1 > 0.3) continue;                            // not a joint
    const uj = (a.u1 + ub) / 2;
    const p = evalPerimeter(per, uj % L);
    const n = new THREE.Vector3(p.nx, 0, p.nz);
    const inset = t + D / 2 + 0.003;                          // just behind the panel back face
    const at = (y: number, back = inset) => new THREE.Vector3(p.x - p.nx * back, y, p.z - p.nz * back);
    // post only where panels exist on both sides of the joint, so it never shows past a trimmed edge
    const has = (y: number) => covered(a, a.u1 - 0.01, y) && covered(b, b.u0 + 0.01, y);

    for (const sp of spans) {
      // runs of panel cover along this joint inside the storey
      const step = 0.05;
      let run0: number | null = null;
      for (let y = sp.y0; y <= sp.y1 + 1e-6; y += step) {
        const yy = Math.min(y, sp.y1), on = has(Math.min(Math.max(yy, sp.y0 + 0.02), sp.y1 - 0.02));
        if (on && run0 === null) run0 = yy;
        if ((!on || yy >= sp.y1) && run0 !== null) {
          const r1 = on ? yy : yy - step;
          if (r1 - run0 > 0.4) {
            member(at(run0), at(r1), W, D, n);
            // cleats onto the slab top / under the slab soffit where the post meets a slab
            const c0 = t + 0.003 + D;                          // bracket arm: post back → slab edge
            const cleat = (y0: number, y1: number, gap: number) => { const cd = gap - c0; member(at(y0, c0 + cd / 2), at(y1, c0 + cd / 2), 0.16, cd, n); };
            if (run0 - sp.y0 < 0.06) cleat(sp.y0, sp.y0 + 0.1, gapOf(sp.i));
            if (!sp.top && sp.y1 - r1 < 0.06) cleat(sp.y1 - 0.1, sp.y1, gapOf(sp.i + 1));
            // cantilever above the roof slab: horizontal strut from the post back into the parapet top
            if (sp.top && run0 - sp.y0 < 0.06 && r1 > yStrut + 0.1) {
              member(at(yStrut, t + D + 0.003), at(yStrut, parapetIn + 0.02), 0.08, 0.08, n);
            }
          }
          run0 = null;
        }
      }
    }
  }
  // Catwalks per "facade details and joinery.pdf" (wall sections, 1:~125): at every slab the skin passes,
  //  - 6 mm SS 316 perforated plate deck, top flush with TOS, slab edge → skin back (Ø15 @ 24 staggered, ~35 % open: rain drains through),
  //  - 50 × 100 SS channel bearers @ ~1.2 m c/c, cantilevered off the slab edge face on a 150 × 200 × 12 anchor plate (2 anchor bolts),
  //  - 50 × 150 upstand angle at the skin, TOS −75 (panel joint on the slab mid-line) → FFL (TOS +75), fixing the panel edges.
  const frame: BufferGeometry[] = [];
  const coveredAt = (u: number, y: number) => cols.some((c) => u >= c.u0 && u <= c.u1 && covered(c, u, y));
  const step = 0.02, d0 = t + 0.003, PL = 0.006, BD = 0.10;   // fine step: the deck ends at the edge band, no stubs into openings (user 2026-12-07)
  for (const [si, [, yTop]] of slabs.entries()) {
    const gap = gapOf(si);
    let run: number[] = [];
    const flush = () => {
      const P = (q: ReturnType<typeof evalPerimeter>, d: number, y: number) => new THREE.Vector3(q.x - q.nx * d, y, q.z - q.nz * d);
      geos = frame;
      for (let k = 0; k + 1 < run.length; k += 60) {                                   // bearers ~1.2 m c/c
        const a = evalPerimeter(per, run[k] + (k ? 0 : 0.15)), out = new THREE.Vector3(a.nx, 0, a.nz);
        member(P(a, gap - 0.012, yTop - PL - BD / 2), P(a, d0 + 0.05, yTop - PL - BD / 2), 0.05, BD, new THREE.Vector3(0, 1, 0));
        member(P(a, gap - 0.006, yTop - PL), P(a, gap - 0.006, yTop - PL - 0.2), 0.15, 0.012, out);   // anchor plate on the slab edge face
      }
      // deck + angle as long members: straights in one piece, curves as chords within 1 mm (clean Rhino export, user 2026-12-08)
      const q = run.map((u) => evalPerimeter(per, u)), keep = [0];
      for (let i = 0, j = 2; j <= q.length; j++) {
        const A = q[i], B = q[Math.min(j, q.length - 1)], dx = B.x - A.x, dz = B.z - A.z, l = Math.hypot(dx, dz) || 1;
        const off = j < q.length && q.slice(i + 1, j).some((c) => Math.abs((c.x - A.x) * dz - (c.z - A.z) * dx) / l > 0.001);
        if (off || j === q.length) { i = j - 1; keep.push(i); }
      }
      for (let k = 0; k + 1 < keep.length; k++) {
        const a = q[keep[k]], b = q[keep[k + 1]];
        const n = new THREE.Vector3(a.nx + b.nx, 0, a.nz + b.nz).normalize();
        geos = walk; member(P(a, (d0 + gap) / 2, yTop - PL / 2), P(b, (d0 + gap) / 2, yTop - PL / 2), PL, gap - d0, n);   // perforated SS deck
        geos = frame; member(P(a, d0 + 0.025, yTop), P(b, d0 + 0.025, yTop), 0.15, 0.05, n);                             // upstand angle at the skin
      }
      run = [];
    };
    for (let u = 0; u <= L + 1e-6; u += step) {
      const uu = Math.min(u, L);
      if (coveredAt(uu, yTop + 0.15) && coveredAt(uu, yTop - 0.3)) run.push(uu); else flush();   // skin above and below: inside the banded cavity
    }
    flush();
  }
  if (!steel.length && !walk.length) return null;
  const deck = walk.length ? mergeGeometries(walk)! : null;
  if (deck) {                                                // plan UVs in metres for the perforation alpha map
    const pos = deck.getAttribute('position'), uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) { uv[2 * i] = pos.getX(i); uv[2 * i + 1] = pos.getZ(i); }
    deck.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  const g = new THREE.Group(); g.name = 'SkinSupport';
  if (steel.length) g.add(mesh('SkinSupport_Steel', mergeGeometries(steel)!, mat));
  if (deck) g.add(mesh('Catwalk_SS_Perforated', deck, walkMat));                   // user 2026-12-10: perforated SS plate catwalk, rain drains through
  if (frame.length) g.add(mesh('Catwalk_Frame_SS', mergeGeometries(frame)!, mat));   // bearers, anchor plates, upstand angles
  return g;
}
