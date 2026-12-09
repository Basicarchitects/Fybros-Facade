import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingConfig, Vec2 } from '../model/config';
import { evalPerimeter, type PerimSeg } from './perimeter';
import { pointInPoly, type SkinLayout } from './skin';
import { setOutline } from './util';

/**
 * Return band round the free boundary of the skin (top, bottom, curved trims, openings): a concrete strip, as thick as the
 * panels, running back from the skin to the glass line less a buffer, so the space between the skin and the glass is closed
 * at every edge. user 2026-12-07: band = skin–glass gap − 10 mm, one smooth continuous strip across the panel joints,
 * cast-concrete finish; groove = open reveal between the GRC and the band; over = band on the panel edge, proud of the face.
 *
 * The free edges of all panels are chained end to end (bridging the joints) and each chain is swept as one strip,
 * so the band has no steps or seams at the joints; it is split only at sharp corners.
 */
type Pt = { u: number; y: number; seg: PerimSeg };
type Edge = { pts: Pt[]; len: number };

export function buildBand(cfg: BuildingConfig, layout: SkinLayout, mat: THREE.Material): THREE.Mesh | null {
  const s = cfg.skin, B = s.band;
  if (!B?.enabled) return null;
  const t = s.thickness, gap = cfg.floors.glassLine.x0 - s.outline.x0;   // concentric rounded rects: one gap all round
  const gr = B.groove ?? 0, bt = B.thickness ?? t;   // band thickness (user 2026-12-08: 150)
  // depth inward from the skin outer face; o = band offset outward of the panel edge (over)
  const d0 = B.over ? -(B.proud ?? 0.04) : t + gr, d1 = gap - B.buffer, o = B.over ? t + Math.max(gr, 0.003) : 0;
  if (!(d1 > d0)) return null;
  const per = layout.perimeter, Lp = per.length, probe = Math.max(s.jointU, s.jointV) + 0.03;
  const boxes = layout.pieces.map((p) => {
    let a = Infinity, b = -Infinity, c = Infinity, e = -Infinity;
    for (const [u, y] of p.outline) { a = Math.min(a, u); b = Math.max(b, u); c = Math.min(c, y); e = Math.max(e, y); }
    return [a, b, c, e];
  });
  const covered1 = (u: number, y: number, self: number) => layout.pieces.some((p, i) => i !== self
    && u >= boxes[i][0] && u <= boxes[i][1] && y >= boxes[i][2] && y <= boxes[i][3] && pointInPoly(u, y, p.outline));
  // closed loop: the panels at u = 0 and u = length are neighbours across the seam
  const covered = (u: number, y: number, self: number) => covered1(u, y, self) || covered1(u - Lp, y, self) || covered1(u + Lp, y, self);
  const P = (u: number, y: number, off: number, seg: PerimSeg) => {
    const p = evalPerimeter(per, u, seg);
    return [p.x - p.nx * off, y, p.z - p.nz * off];
  };

  // 1. free edges of every panel (ccw outlines, outward normal), subdivided on the arcs
  const edges: Edge[] = [];
  layout.pieces.forEach((piece, pi) => {
    const seg = piece.column.seg, L0 = piece.outline;
    let sa = 0;
    for (let i = 0; i < L0.length; i++) { const [a, b] = L0[i], [c, e] = L0[(i + 1) % L0.length]; sa += a * e - c * b; }
    const L = sa > 0 ? L0 : L0.slice().reverse();
    const step = seg.kind === 'arc' ? (piece.column.u1 - piece.column.u0) / s.cornerArcDivisions : Infinity;
    for (let i = 0; i < L.length; i++) {
      const A = L[i], C = L[(i + 1) % L.length], du = C[0] - A[0], dy = C[1] - A[1], len = Math.hypot(du, dy);
      if (len < 1e-4) continue;
      const n: Vec2 = [dy / len, -du / len];
      // joint to a neighbour; short stubs (trim meets a joint) count as joints if any part touches a neighbour
      const fr = len < 0.3 ? [0.1, 0.5, 0.9] : [0.5];
      if (fr.some((f) => covered(A[0] + du * f + n[0] * probe, A[1] + dy * f + n[1] * probe, pi))) continue;
      const k = Math.max(1, Math.ceil(Math.abs(du) / step)), pts: Pt[] = [];
      for (let j = 0; j <= k; j++) pts.push({ u: A[0] + (du * j) / k, y: A[1] + (dy * j) / k, seg });
      edges.push({ pts, len });
    }
  });
  if (!edges.length) return null;

  // 2. chain: end of one edge → nearest start of another (same panel: touching; next panel: across the joint)
  const w = (e: Pt) => P(e.u, e.y, 0, e.seg);
  const ends = edges.map((e) => w(e.pts[e.pts.length - 1])), starts = edges.map((e) => w(e.pts[0]));
  const cand: [number, number, number][] = [], maxBridge = 2.5 * Math.max(s.jointU, s.jointV) + 0.02;
  for (let i = 0; i < edges.length; i++) for (let j = 0; j < edges.length; j++) {
    if (i === j) continue;
    const dd = Math.hypot(ends[i][0] - starts[j][0], ends[i][1] - starts[j][1], ends[i][2] - starts[j][2]);
    if (dd < maxBridge) cand.push([dd, i, j]);
  }
  cand.sort((a, b) => a[0] - b[0]);
  const next = new Array<number>(edges.length).fill(-1), hasPrev = new Array<boolean>(edges.length).fill(false);
  for (const [, i, j] of cand) if (next[i] < 0 && !hasPrev[j]) { next[i] = j; hasPrev[j] = true; }
  const used = new Array<boolean>(edges.length).fill(false), chains: { ids: number[]; closed: boolean }[] = [];
  const walk = (s0: number) => {
    const ids: number[] = [];
    let i = s0;
    while (i >= 0 && !used[i]) { used[i] = true; ids.push(i); i = next[i]; }
    chains.push({ ids, closed: i === s0 });
  };
  for (let i = 0; i < edges.length; i++) if (!hasPrev[i] && !used[i]) walk(i);
  for (let i = 0; i < edges.length; i++) if (!used[i]) walk(i);   // loops

  // 3. sweep each chain: points + segment normals, mitred point normals, split into runs at sharp corners
  const parts: THREE.BufferGeometry[] = [], ol: number[] = [];
  const cosSharp = Math.cos((35 * Math.PI) / 180);
  const link = (a: Pt, b: Pt): Vec2 | null => {
    let du = b.u - a.u;
    du -= Lp * Math.round(du / Lp);
    const dy = b.y - a.y, len = Math.hypot(du, dy);
    return len > 1e-3 ? [dy / len, -du / len] : null;
  };
  const sweep = (q: Pt[], nn: Vec2[]) => {
    if (q.length < 2) return;
    const line = (off: number, dep: number) => q.map((p, i) => P(p.u + nn[i][0] * off, p.y + nn[i][1] * off, dep, p.seg));
    const Od0 = line(o, d0), Od1 = line(o, d1), Id0 = line(o - bt, d0), Id1 = line(o - bt, d1);
    const strip = (A: number[][], Bv: number[][]) => {
      const pos: number[] = [], idx: number[] = [], n = A.length;
      for (let i = 0; i < n; i++) pos.push(...A[i]);
      for (let i = 0; i < n; i++) pos.push(...Bv[i]);
      for (let i = 0; i < n - 1; i++) idx.push(i, i + 1, n + i + 1, i, n + i + 1, n + i);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const N = g.attributes.normal, uv: number[] = [];   // uv in metres for the concrete texture
      for (let i = 0; i < 2 * n; i++) {
        const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
        if (Math.abs(N.getY(i)) > 0.7) uv.push(x, z); else uv.push(x + z, y);
      }
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      parts.push(g);
    };
    strip(Od0, Od1);                 // edge face
    strip(Id0, Id1);                 // panel-side face
    strip(Od1, Id1);                 // back edge at the glass
    strip(Id0, Od0);                 // front edge
    for (const Ln of [Od0, Od1, Id0, Id1]) for (let i = 0; i < Ln.length - 1; i++) ol.push(...Ln[i], ...Ln[i + 1]);
  };
  for (const ch of chains) {
    // soft segment = joint bridge or short stub (trim meeting a joint): cut off where it makes a kink
    const pts: Pt[] = [], soft: boolean[] = [];
    for (const id of ch.ids) {
      const e = edges[id], stub = e.len < 0.15;
      if (pts.length) soft.push(true);
      e.pts.forEach((p, j) => { pts.push(p); if (j < e.pts.length - 1) soft.push(stub); });
    }
    for (let i = 1; i < pts.length; i++) if (!link(pts[i - 1], pts[i])) { pts.splice(i, 1); soft.splice(i - 1, 1); i--; }
    for (let i = 1; i < pts.length - 1; i++) {
      const a = link(pts[i - 1], pts[i])!, b = link(pts[i], pts[i + 1])!;
      const du = pts[i + 1].u - pts[i - 1].u, short = Math.hypot(du - Lp * Math.round(du / Lp), pts[i + 1].y - pts[i - 1].y) < 0.2;
      if (short && (soft[i - 1] || soft[i]) && a[0] * b[0] + a[1] * b[1] < cosSharp) {
        pts.splice(i, 1); soft.splice(i - 1, 2, true); i = Math.max(0, i - 2);
        if (i > 0 && !link(pts[i - 1], pts[i])) { pts.splice(i, 1); soft.splice(i - 1, 1); }
      }
    }
    if (ch.closed && pts.length > 2) { if (link(pts[pts.length - 1], pts[0])) pts.push(pts[0]); else pts[pts.length - 1] = pts[0]; }
    const sn: Vec2[] = [];   // sn[i] = normal of segment pts[i] → pts[i + 1]
    for (let i = 0; i < pts.length - 1; i++) { const nb = link(pts[i], pts[i + 1]); if (nb) sn.push(nb); }
    const m = pts.length;
    if (m < 2 || sn.length !== m - 1) continue;
    // mitred normal per point; corner where the direction turns sharply
    const pn: Vec2[] = [], sharp: boolean[] = [];
    for (let i = 0; i < m; i++) {
      const a = i > 0 ? sn[i - 1] : ch.closed ? sn[sn.length - 1] : null, b = i < m - 1 ? sn[i] : ch.closed ? sn[0] : null;
      if (!a || !b) { pn.push((a ?? b)!); sharp.push(false); continue; }
      const c = a[0] * b[0] + a[1] * b[1], sx = a[0] + b[0], sy = a[1] + b[1], l = Math.hypot(sx, sy) || 1;
      const h = Math.max(0.35, (sx * a[0] + sy * a[1]) / l);
      pn.push([sx / l / h, sy / l / h]);
      sharp.push(c < cosSharp);
    }
    let r0 = 0;
    for (let i = 1; i < m; i++) if (sharp[i] || i === m - 1) { sweep(pts.slice(r0, i + 1), pn.slice(r0, i + 1)); r0 = i; }
  }

  if (!parts.length) return null;
  const g = mergeGeometries(parts)!;
  const m2 = mat.clone();
  m2.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(g, m2);
  mesh.name = 'Skin_Band';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const og = new THREE.BufferGeometry();
  og.setAttribute('position', new THREE.Float32BufferAttribute(ol, 3));
  setOutline(mesh, og);
  return mesh;
}
