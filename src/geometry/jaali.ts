import type { Vec2 } from '../model/config';

/**
 * GRC jaali patterns, tiled per panel in unrolled (u, y) space.
 *  petal      – flower-of-life: lens petals on every edge of a triangular lattice (6-petal flowers)
 *  quatrefoil – lens petals on every edge of a square lattice (4-petal flowers)
 *  star       – the negative of the flower-of-life: curved-triangle openings between the petals
 *  octagram   – Islamic 8-point star on a square lattice
 *  hex        – hexagon honeycomb
 *  rosette    – 6 teardrop petals round a round centre, one flower per node
 *  circle     – round punctures on a staggered (triangular) grid
 *  cluster    – big circles on the nodes + small circles in every gap (two sizes)
 *  crescent   – crescent moons (a circle minus an offset circle), turning 60° from node to node
 *  truchet    – quarter-circle slots, each square tile turned at random: the arcs link into meandering curves (ribs at tile edges)
 *  wheel      – chakra: a circle split into 6 sectors by spokes round a solid hub
 *  scale      – fish-scale arches: half circles, rounded side up, rows offset by half a pitch
 *  mesh       – expanded-metal look: wide diamonds on a staggered (rhombic) lattice, 2:1
 * R = lattice pitch (m), t = GRC rib width between openings (m).
 */
export type JaaliPattern = 'petal' | 'quatrefoil' | 'star' | 'octagram' | 'hex' | 'rosette' | 'mesh' | 'circle' | 'cluster' | 'crescent' | 'scale' | 'truchet' | 'wheel' | 'phyllo' | 'halftone' | 'pill' | 'flow' | 'flap' | 'interlace';
const SQUARE = (p: JaaliPattern) => p === 'quatrefoil' || p === 'interlace' || p === 'octagram' || p === 'truchet' || p === 'flap';
const MOTIF = (p: JaaliPattern) => p !== 'petal' && p !== 'quatrefoil' && p !== 'star' && p !== 'interlace' && !PAIRED(p);
/** patterns laid out over a PAIR of panels (one big motif centred on the joint), not per panel */
export const PAIRED = (p: JaaliPattern) => p === 'phyllo' || p === 'halftone' || p === 'pill' || p === 'flow';
const MESH_H = 0.5;                                    // mesh diamond height / width
/** row step of the lattice (for the tiling extent) */
const rowStep = (p: JaaliPattern, R: number, t = 0) => (p === 'mesh' ? (R * MESH_H) / 2 : p === 'scale' ? R / 2 + t / 2 : SQUARE(p) ? R : (R * S3) / 2);

const S3 = Math.sqrt(3);
/** vertex count of a flap punch: flaps.ts only hangs a disc in an unclipped punch */
export const FLAP_SEGS = 28;

interface Lattice { a1: Vec2; a2: Vec2; edges: Vec2[]; c: number; rho0: number; cell: number }
function lattice(p: JaaliPattern, R: number, t = 0): Lattice {
  if (p === 'scale') { const h = rowStep(p, R, t); return { a1: [R, 0], a2: [R / 2, h], edges: [], c: 0, rho0: 0, cell: R * h }; }
  if (p === 'mesh') { const h = (R * MESH_H) / 2; return { a1: [R, 0], a2: [R / 2, h], edges: [], c: 0, rho0: 0, cell: (R * h) }; }
  if (SQUARE(p)) return { a1: [R, 0], a2: [0, R], edges: [[R, 0], [0, R]], c: R / 2, rho0: R / Math.SQRT2, cell: R * R };
  const a1: Vec2 = [0, R], a2: Vec2 = [(R * S3) / 2, R / 2];
  return { a1, a2, edges: [a1, a2, [a2[0] - a1[0], a2[1] - a1[1]]], c: (R * S3) / 2, rho0: R, cell: (S3 / 2) * R * R };
}

function lensArea(rho: number, c: number): number {
  if (rho <= c) return 0;
  return 2 * (rho * rho * Math.acos(c / rho) - c * Math.sqrt(rho * rho - c * c));
}

/** lens along edge e from point P (clockwise loop) */
function lens(P: Vec2, e: Vec2, c: number, rho: number, n: number): Vec2[] | null {
  if (rho <= c + 1e-4) return null;
  const L = Math.hypot(e[0], e[1]), dx = e[0] / L, dy = e[1] / L, nx = -dy, ny = dx;
  const mx = P[0] + e[0] / 2, my = P[1] + e[1] / 2;
  const f0 = Math.asin(Math.sqrt(rho * rho - c * c) / rho);
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i++) {                       // +n side, tip → tip
    const f = -f0 + (2 * f0 * i) / n, s = rho * Math.sin(f), w = rho * Math.cos(f) - c;
    pts.push([mx + dx * s + nx * w, my + dy * s + ny * w]);
  }
  for (let i = n - 1; i >= 1; i--) {                   // −n side, back
    const f = -f0 + (2 * f0 * i) / n, s = rho * Math.sin(f), w = rho * Math.cos(f) - c;
    pts.push([mx + dx * s - nx * w, my + dy * s - ny * w]);
  }
  return pts;
}

/** curved triangle ABC: outside the three discs (radius rho) centred on the reflected apexes; ray-marched from the centroid */
function star(A: Vec2, B: Vec2, C: Vec2, rho: number, n: number): Vec2[] | null {
  const g: Vec2 = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3];
  const D: Vec2[] = [[A[0] + B[0] - C[0], A[1] + B[1] - C[1]], [B[0] + C[0] - A[0], B[1] + C[1] - A[1]], [C[0] + A[0] - B[0], C[1] + A[1] - B[1]]];
  const pts: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const th = -(2 * Math.PI * i) / n + Math.PI / 2, ux = Math.cos(th), uy = Math.sin(th);
    let r = Infinity;
    for (const d of D) {                                 // first hit of |g + r u − d| = rho
      const ox = g[0] - d[0], oy = g[1] - d[1], b = ox * ux + oy * uy, cc = ox * ox + oy * oy - rho * rho, disc = b * b - cc;
      if (disc < 0) continue;
      const r0 = -b - Math.sqrt(disc);
      if (r0 > 0) r = Math.min(r, r0);
    }
    if (!isFinite(r) || r < 0.004) return null;
    pts.push([g[0] + r * ux, g[1] + r * uy]);
  }
  return pts;
}

/**
 * interlace: circles of radius R/√2 on the cell centres of a square lattice (each passes through its cell's 4 corners).
 * The circle lines are the ribs (t wide): 4-petal lens flowers round every node + a concave 4-point star in every cell.
 * The star in the cell centred at g: outside the 4 side-neighbour circles (+t/2), inside its own circle (−t/2).
 */
function cellStar(g: Vec2, R: number, t: number, n: number): Vec2[] | null {
  const rho = R / Math.SQRT2, D: Vec2[] = [[g[0] + R, g[1]], [g[0] - R, g[1]], [g[0], g[1] + R], [g[0], g[1] - R]], pts: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const th = -(2 * Math.PI * i) / n, ux = Math.cos(th), uy = Math.sin(th);
    let r = rho - t / 2;
    for (const d of D) {
      const ox = g[0] - d[0], oy = g[1] - d[1], b = ox * ux + oy * uy, cc = ox * ox + oy * oy - (rho + t / 2) ** 2, disc = b * b - cc;
      if (disc < 0) continue;
      const r0 = -b - Math.sqrt(disc);
      if (r0 > 0) r = Math.min(r, r0);
    }
    if (r < 0.004) return null;
    pts.push([g[0] + r * ux, g[1] + r * uy]);
  }
  return pts;
}

/** openings around one lattice node (node at the origin), clockwise loops */
function ring(cx: number, cy: number, r: number, n: number): Vec2[] {
  const l: Vec2[] = [];
  for (let i = 0; i < n; i++) { const a = -(2 * Math.PI * i) / n; l.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return l;
}
function motif(p: JaaliPattern, R: number, t: number, segs: number, i = 0, j = 0): Vec2[][] {
  const out: Vec2[][] = [], n = segs * 3;
  if (p === 'truchet') {                               // two quarter-circle bands about opposite corners of the tile
    const w = (Math.SQRT2 - 1) * R - t - 0.005, r1 = R / 2 - w / 2, r2 = R / 2 + w / 2, h = R / 2;
    const flip = ((Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0) % 7 % 2;   // per-tile turn, fixed by the tile's position
    if (w > 0.006) for (const [cx, cy, a0] of (flip ? [[-h, -h, 0], [h, h, Math.PI]] : [[h, -h, Math.PI / 2], [-h, h, -Math.PI / 2]]) as [number, number, number][]) {
      const d1 = (t / 2) / r1, d2 = (t / 2) / r2, l: Vec2[] = [];             // stop t/2 short of the tile edge → rib at every edge
      for (let k = 0; k <= n; k++) { const a = a0 + d2 + ((Math.PI / 2 - 2 * d2) * k) / n; l.push([cx + r2 * Math.cos(a), cy + r2 * Math.sin(a)]); }
      for (let k = n; k >= 0; k--) { const a = a0 + d1 + ((Math.PI / 2 - 2 * d1) * k) / n; l.push([cx + r1 * Math.cos(a), cy + r1 * Math.sin(a)]); }
      out.push(l);
    }
  } else if (p === 'wheel') {                          // 6 annular sectors between a hub and the rim, spokes t wide
    const r = R / 2 - t / 2, rh = 0.12 * R + t / 2;
    if (r - rh > 0.01) for (let k = 0; k < 6; k++) {
      const a0 = (k * Math.PI) / 3 + Math.PI / 6, a1 = a0 + Math.PI / 3, dO = Math.asin(Math.min(1, t / 2 / r)), dI = Math.asin(Math.min(1, t / 2 / rh));
      if (a1 - a0 - 2 * dI < 0.05) continue;
      const l: Vec2[] = [];
      for (let m = 0; m <= n / 2; m++) { const a = a1 - dO - ((a1 - a0 - 2 * dO) * m) / (n / 2); l.push([r * Math.cos(a), r * Math.sin(a)]); }
      for (let m = 0; m <= 3; m++) { const a = a0 + dI + ((a1 - a0 - 2 * dI) * m) / 3; l.push([rh * Math.cos(a), rh * Math.sin(a)]); }
      out.push(l);
    }
  } else if (p === 'flap') {                           // punched disc on a square grid (the disc stays on, hinged: see flaps.ts)
    const r = R / 2 - t / 2;
    if (r > 0.004) out.push(ring(0, 0, r, FLAP_SEGS));
  } else if (p === 'circle') {
    const r = R / 2 - t / 2;
    if (r > 0.004) out.push(ring(0, 0, r, n));
  } else if (p === 'cluster') {                        // big circle on the node, small circles at the two triangle centres it owns
    const rb = 0.36 * R - t / 2, rs = R / S3 - rb - t;
    if (rb > 0.004) out.push(ring(0, 0, rb, n));
    if (rs > 0.004) for (const a of [Math.PI / 6, -Math.PI / 6]) out.push(ring((R / S3) * Math.cos(a), (R / S3) * Math.sin(a), rs, segs * 2));
  } else if (p === 'crescent') {                       // circle r minus the same circle shifted by d; horns point along th
    const r = R / 2 - t / 2, d = 0.5 * r, th = (((2 * i + j) % 6) + 6) % 6 * (Math.PI / 3), c = Math.cos(th), s0 = Math.sin(th);
    if (r > 0.006) {
      const a1 = Math.acos(d / (2 * r)), l: Vec2[] = [];
      for (let k = 0; k <= n; k++) { const a = a1 + ((2 * Math.PI - 2 * a1) * k) / n; l.push([r * Math.cos(a), r * Math.sin(a)]); }        // outer arc, far side
      for (let k = n - 1; k >= 1; k--) { const a = a1 + ((2 * Math.PI - 2 * a1) * k) / n; l.push([d + r * Math.cos(a), r * Math.sin(a)]); } // inner arc back
      out.push(l.map(([x, y]) => [x * c - y * s0, x * s0 + y * c] as Vec2));
    }
  } else if (p === 'scale') {                          // half circle, flat base on the node row, rounded top
    const r = R / 2 - t / 2, l: Vec2[] = [];
    if (r > 0.004) {
      for (let k = 0; k <= n; k++) { const a = Math.PI - (Math.PI * k) / n; l.push([r * Math.cos(a), r * Math.sin(a) - r / 2]); }
      out.push(l);
    }
  } else if (p === 'octagram') {                              // two squares overlaid; axial tips stop t short of the neighbours'
    const ro = R / 2 - t / 2, ri = ro * Math.cos(Math.PI / 4) / Math.cos(Math.PI / 8), l: Vec2[] = [];
    for (let i = 0; i < 16; i++) { const a = -(i * Math.PI) / 8, r = i % 2 ? ri : ro; l.push([r * Math.cos(a), r * Math.sin(a)]); }
    out.push(l);
  } else if (p === 'hex') {                            // flat faces to the 6 neighbours, rib t
    const rc = (R - t) / S3, l: Vec2[] = [];
    for (let i = 0; i < 6; i++) { const a = -(i * Math.PI) / 3; l.push([rc * Math.cos(a), rc * Math.sin(a)]); }
    out.push(l);
  } else if (p === 'mesh') {                           // diamond, shrunk so the rib between neighbours is t
    const a = R / 2, b = (R * MESH_H) / 2, d0 = (a * b) / Math.hypot(a, b), k = 1 - t / (2 * d0);
    if (k > 0.05) out.push([[a * k, 0], [0, -b * k], [-a * k, 0], [0, b * k]]);
  } else if (p === 'rosette') {                        // round centre + 6 teardrops pointing to the neighbours
    const rc = 0.2 * R, r1 = rc + t, r2 = R / 2 - t / 2, L = r2 - r1, W = Math.min(0.75 * L, ((r1 + r2) / 2) * Math.tan(Math.PI / 6) * 2 - t);
    if (rc > 0.004) { const c: Vec2[] = []; for (let i = 0; i < segs * 3; i++) { const a = -(2 * Math.PI * i) / (segs * 3); c.push([rc * Math.cos(a), rc * Math.sin(a)]); } out.push(c); }
    if (L > 0.01 && W > 0.004) for (let k = 0; k < 6; k++) {
      const th = Math.PI / 2 + (k * Math.PI) / 3, dx = Math.cos(th), dy = Math.sin(th), nx = -dy, ny = dx, l: Vec2[] = [];
      const half = (s: number) => (W / 2) * Math.sin(Math.PI * s) * (0.55 + 0.45 * s) * 1.25;      // fuller towards the tip side
      const n = segs * 2;
      for (let i = 0; i <= n; i++) { const s = i / n, r = r1 + s * L, w = half(s); l.push([dx * r - nx * w, dy * r - ny * w]); }
      for (let i = n - 1; i >= 1; i--) { const s = i / n, r = r1 + s * L, w = half(s); l.push([dx * r + nx * w, dy * r + ny * w]); }
      out.push(l);
    }
  }
  return out;
}

function polyArea(p: Vec2[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const [a, b] = p[i], [c, d] = p[(i + 1) % p.length]; s += a * d - c * b; }
  return Math.abs(s) / 2;
}

/** open fraction of an infinite field (0..1) */
export function jaaliOpenness(p: JaaliPattern, R: number, t: number): number {
  if (PAIRED(p)) {                                     // measured on a nominal pair of panels (2 × 1.2 m by one 3.7 m row)
    const key = `${p}|${R.toFixed(4)}|${t.toFixed(4)}`, hit = OPEN_CACHE.get(key);
    if (hit !== undefined) return hit;
    const W = 1.2, H = 1.85;
    const a = jaaliPair(p, R, t, -W, W, -H, H, 6).filter((o) => Math.abs(o.u) < W && Math.abs(o.y) < H).reduce((s, o) => s + polyArea(o.loop), 0) / (4 * W * H);
    OPEN_CACHE.set(key, a);
    return a;
  }
  const L = lattice(p, R, t);
  if (MOTIF(p)) return motif(p, R, t, 12).reduce((s, l) => s + polyArea(l), 0) / L.cell;
  if (p === 'interlace') {
    const c = cellStar([0, 0], R, t, 192);
    return (2 * lensArea(L.rho0 - t / 2, L.c) + (c ? polyArea(c) : 0)) / L.cell;
  }
  if (p === 'star') {
    const s = star([0, 0], L.a2, L.a1, R + t / 2, 48);
    return s ? polyArea(s) / (L.cell / 2) : 0;
  }
  return (L.edges.length * lensArea(L.rho0 - t / 2, L.c)) / L.cell;
}

/** pitch that gives the target open fraction (clamped to [rMin, rMax]) */
export function solveJaaliPitch(p: JaaliPattern, target: number, t: number, rMin: number, rMax: number): number {
  if (jaaliOpenness(p, rMax, t) <= target) return rMax;
  let lo = rMin, hi = rMax;
  for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (jaaliOpenness(p, m, t) < target) lo = m; else hi = m; }
  return hi;
}

/** all openings whose lattice cell overlaps the box, lattice centred on the box centre */
export function jaaliTile(p: JaaliPattern, R: number, t: number, u0: number, u1: number, y0: number, y1: number, segs = 8): { loop: Vec2[]; u: number; y: number }[] {
  const L = lattice(p, R, t), cu = (u0 + u1) / 2, cy = (y0 + y1) / 2;
  const span = Math.hypot(u1 - u0, y1 - y0) / 2 + R, N = Math.ceil(span / rowStep(p, R, t)) + 1;
  const out: { loop: Vec2[]; u: number; y: number }[] = [];
  const add = (l: Vec2[] | null) => {
    if (!l) return;
    let uu = 0, yy = 0;
    for (const [a, b] of l) { uu += a; yy += b; }
    out.push({ loop: l, u: uu / l.length, y: yy / l.length });
  };
  for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++) {
    const P: Vec2 = [cu + i * L.a1[0] + j * L.a2[0], cy + i * L.a1[1] + j * L.a2[1]];
    if (P[0] < u0 - R || P[0] > u1 + R || P[1] < y0 - R || P[1] > y1 + R) continue;
    if (MOTIF(p)) for (const l of motif(p, R, t, segs, Math.round(P[0] / R), Math.round(P[1] / R))) add(l.map(([x, y]) => [P[0] + x, P[1] + y] as Vec2));
    else if (p === 'star') {
      const A2: Vec2 = [P[0] + L.a2[0], P[1] + L.a2[1]], A1: Vec2 = [P[0] + L.a1[0], P[1] + L.a1[1]], A3: Vec2 = [A2[0] - L.a1[0], A2[1] - L.a1[1]];
      add(star(P, A2, A1, R + t / 2, segs * 4));
      add(star(P, A3, A2, R + t / 2, segs * 4));
    } else {
      for (const e of L.edges) add(lens(P, e, L.c, L.rho0 - t / 2, segs));
      if (p === 'interlace') add(cellStar([P[0] + R / 2, P[1] + R / 2], R, t, segs * 12));
    }
  }
  return out;
}

/** Sutherland–Hodgman clip of a loop to an axis-aligned box (the jaali runs into the panel frame, as cast) */
export function clipToBox(loop: Vec2[], u0: number, u1: number, y0: number, y1: number): Vec2[] {
  let pts = loop;
  const edges: [(p: Vec2) => boolean, (a: Vec2, b: Vec2) => Vec2][] = [
    [(p) => p[0] >= u0, (a, b) => { const k = (u0 - a[0]) / (b[0] - a[0]); return [u0, a[1] + k * (b[1] - a[1])]; }],
    [(p) => p[0] <= u1, (a, b) => { const k = (u1 - a[0]) / (b[0] - a[0]); return [u1, a[1] + k * (b[1] - a[1])]; }],
    [(p) => p[1] >= y0, (a, b) => { const k = (y0 - a[1]) / (b[1] - a[1]); return [a[0] + k * (b[0] - a[0]), y0]; }],
    [(p) => p[1] <= y1, (a, b) => { const k = (y1 - a[1]) / (b[1] - a[1]); return [a[0] + k * (b[0] - a[0]), y1]; }],
  ];
  for (const [inside, cut] of edges) {
    const out: Vec2[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], ia = inside(a), ib = inside(b);
      if (ia) out.push(a);
      if (ia !== ib) out.push(cut(a, b));
    }
    pts = out;
    if (pts.length < 3) return [];
  }
  return pts;
}

const OPEN_CACHE = new Map<string, number>();
const GOLDEN = Math.PI * (3 - Math.sqrt(5));            // 137.5°

/** vertical stadium (capsule) of width w, overall length L centred on (x, y) */
function capsule(x: number, y: number, w: number, L: number, n: number): Vec2[] {
  const r = w / 2, h = Math.max(0, L / 2 - r), l: Vec2[] = [];
  for (let i = 0; i <= n; i++) { const a = (Math.PI * i) / n; l.push([x + r * Math.cos(a), y + h + r * Math.sin(a)]); }
  for (let i = 0; i <= n; i++) { const a = Math.PI + (Math.PI * i) / n; l.push([x + r * Math.cos(a), y - h + r * Math.sin(a)]); }
  return l;
}
function ellipse(x: number, y: number, a: number, b: number, th: number, n: number): Vec2[] {
  const c = Math.cos(th), s = Math.sin(th), l: Vec2[] = [];
  for (let i = 0; i < n; i++) { const t = (2 * Math.PI * i) / n, ex = a * Math.cos(t), ey = b * Math.sin(t); l.push([x + ex * c - ey * s, y + ex * s + ey * c]); }
  return l;
}

/**
 * One motif over a pair of panels, centred on the pair (u0..u1 = both panels, y0..y1 = the row).
 *  phyllo  – sunflower phyllotaxis: round holes on the golden-angle spiral, small at the eye, full size from mid-radius out
 *  halftone – plain round holes on a hex grid, graded radially from a big-hole disc at the pair centre to small dots
 * R = hole spacing (phyllo) / hex hole pitch (halftone).
 */
export function jaaliPair(p: JaaliPattern, R: number, t: number, u0: number, u1: number, y0: number, y1: number, segs = 8): { loop: Vec2[]; u: number; y: number }[] {
  const cu = (u0 + u1) / 2, cy = (y0 + y1) / 2, rDiag = Math.hypot(u1 - u0, y1 - y0) / 2 + R, rMed = Math.min(u1 - u0, y1 - y0) / 2;
  const out: { loop: Vec2[]; u: number; y: number }[] = [];
  const add = (l: Vec2[]) => { let a = 0, b = 0; for (const [x, y] of l) { a += x; b += y; } out.push({ loop: l, u: a / l.length, y: b / l.length }); };
  if (p === 'phyllo') {
    const c = R / 1.905;                                // Vogel spiral: one hole per π c² ≈ hex spacing R
    for (let n = 1; ; n++) {
      const r = c * Math.sqrt(n);
      if (r > rDiag) break;
      const g = 0.45 + 0.55 * Math.min(1, r / (0.45 * rMed)), rh = (0.84 * R * g - t) / 2;
      if (rh > 0.006) add(ring(cu + r * Math.cos(n * GOLDEN), cy + r * Math.sin(n * GOLDEN), rh, segs * 2));
    }
  } else if (p === 'pill') {
    // vertical capsule slots in columns R apart (staggered half a step); slot length follows long diagonal waves in absolute (u, y)
    const w = Math.min(0.76 * R, R - t), nu = Math.ceil((u1 - u0) / 2 / R) + 1;
    for (let i = -nu; i <= nu; i++) {
      const x = cu + i * R;
      let y = y0 - R - (i & 1 ? 0.6 * R : 0);
      while (y < y1 + R) {
        const f = 0.5 + 0.5 * Math.sin(2 * Math.PI * (x / 9 + y / 13)), L = w + R * (0.2 + 2.6 * f * f);
        add(capsule(x, y + L / 2, w, L, segs));
        y += L + t;
      }
    }
  } else if (p === 'flow') {
    // hex grid of ellipses inscribed in circles of Ø R - t (so every gap >= t), turned by a smooth flow field, slimmer where it bends
    const h = (R * Math.sqrt(3)) / 2, nu = Math.ceil((u1 - u0) / 2 / R) + 1, nv = Math.ceil((y1 - y0) / 2 / h) + 1;
    for (let j = -nv; j <= nv; j++) for (let i = -nu; i <= nu; i++) {
      const x = cu + (i + (Math.abs(j) % 2) / 2) * R, y = cy + j * h;
      const th = Math.PI / 2 + 0.95 * Math.sin((2 * Math.PI * x) / 11 + 0.8 * Math.sin((2 * Math.PI * y) / 17)) + 0.35 * Math.cos((2 * Math.PI * y) / 7);
      const a = (R - t) / 2, b = a * (0.56 + 0.44 * (0.5 + 0.5 * Math.cos((2 * Math.PI * (x - y)) / 15)));
      if (b > 0.006) add(ellipse(x, y, a, b, th, segs * 2));
    }
  } else if (p === 'halftone') {
    // plain round holes on a hex grid centred on the pair; size graded radially (big disc at the centre → small dots outside)
    const h = (R * Math.sqrt(3)) / 2, nu = Math.ceil((u1 - u0) / 2 / R) + 1, nv = Math.ceil((y1 - y0) / 2 / h) + 1;
    for (let j = -nv; j <= nv; j++) for (let i = -nu; i <= nu; i++) {
      const x = cu + (i + (Math.abs(j) % 2) / 2) * R, y = cy + j * h;
      const r = Math.hypot(x - cu, y - cy) / rMed, s = Math.min(1, Math.max(0, (r - 0.45) / 1.3)), g = 0.62 + 0.38 * (1 - s * s * (3 - 2 * s));
      const rh = (R * g - t) / 2;
      if (rh > 0.006) add(ring(x, y, rh, segs * 2));
    }
  }
  return out;
}
