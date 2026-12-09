import * as THREE from 'three';
import type { BuildingConfig, FaceId, Profile, Vec2 } from '../model/config';
import { filletProfile,
  buildPerimeter, evalPerimeter, normaliseProfile, panelColumns, profileBreaks, sampleProfile,
  type PanelColumn, type Perimeter,
} from './perimeter';
import { MeshBuilder, setOutline } from './util';
import { zoneProfile } from './curves';
import { stairCut } from './stair';

/** A trimmed panel piece in unrolled (u, y) coordinates, counter-clockwise. */
export interface PanelPiece {
  column: PanelColumn;
  row: number;
  outline: Vec2[];
  /** true when a profile trimmed this piece */
  trimmed: boolean;
  /** hole loops (u, y), clockwise — filled in by the aperture stage (P2+) */
  holes: Vec2[][];
}

export interface SkinLayout {
  perimeter: Perimeter;
  columns: PanelColumn[];
  rows: Vec2[];
  pieces: PanelPiece[];
  bottom: Profile;
  top: Profile;
}

export function skinRows(cfg: BuildingConfig): Vec2[] {
  const { yBase, rowHeights, jointV: joint } = cfg.skin;
  const rows: Vec2[] = [];
  let y = yBase;
  for (const h of rowHeights) { rows.push([y, y + h]); y += h + joint; }
  return rows;
}

/** Linear crossing of two piecewise-linear functions on [a,b] where f-g changes sign. */
function crossings(f: (u: number) => number, g: (u: number) => number, a: number, b: number): number[] {
  const da = f(a) - g(a), db = f(b) - g(b);
  if (da * db < 0) return [a + (da / (da - db)) * (b - a)];
  return [];
}

/**
 * Clip the panel rectangle [u0,u1]×[y0,y1] to the band bottom(u) ≤ y ≤ top(u).
 * Returns one polygon per contiguous run, dropping runs thinner than `minSize`.
 */
export function clipPanel(
  col: PanelColumn, y0: number, y1: number, bottom: Profile, top: Profile, minSize: number,
): { outline: Vec2[]; trimmed: boolean }[] {
  const { u0, u1 } = col;
  const lo = (u: number) => Math.max(y0, sampleProfile(bottom, u));
  const hi = (u: number) => Math.min(y1, sampleProfile(top, u));

  // breakpoints: profile vertices + where the profiles cross the row lines
  let br = [u0, u1, ...profileBreaks(bottom, u0, u1), ...profileBreaks(top, u0, u1)];
  br = [...new Set(br)].sort((a, b) => a - b);
  const extra: number[] = [];
  for (let i = 0; i + 1 < br.length; i++) {
    const a = br[i], b = br[i + 1];
    const bt = (u: number) => sampleProfile(bottom, u), tp = (u: number) => sampleProfile(top, u);
    const cY0 = () => y0, cY1 = () => y1;
    extra.push(...crossings(bt, cY0, a, b), ...crossings(bt, cY1, a, b), ...crossings(tp, cY0, a, b), ...crossings(tp, cY1, a, b));
  }
  br = [...new Set([...br, ...extra])].sort((a, b) => a - b);
  // crossings of lo/hi (where the piece pinches to zero height)
  const pinch: number[] = [];
  for (let i = 0; i + 1 < br.length; i++) pinch.push(...crossings(hi, lo, br[i], br[i + 1]));
  br = [...new Set([...br, ...pinch])].sort((a, b) => a - b);

  const eps = 1e-6;
  const runs: number[][] = [];
  let cur: number[] = [];
  // the band is open or closed over each whole interval (all crossings are breakpoints)
  for (let i = 0; i + 1 < br.length; i++) {
    const m = (br[i] + br[i + 1]) / 2;
    if (hi(m) - lo(m) > eps) {
      if (!cur.length) cur.push(br[i]);
      cur.push(br[i + 1]);
    } else if (cur.length) { runs.push(cur); cur = []; }
  }
  if (cur.length) runs.push(cur);

  const out: { outline: Vec2[]; trimmed: boolean }[] = [];
  for (const run of runs) {
    if (run.length < 2) continue;
    const bottomPts: Vec2[] = run.map((u) => [u, lo(u)]);
    const topPts: Vec2[] = run.slice().reverse().map((u) => [u, hi(u)]);
    const poly = dedupe([...bottomPts, ...topPts]);
    if (poly.length < 3) continue;
    const width = run[run.length - 1] - run[0];
    const height = Math.max(...run.map((u) => hi(u) - lo(u)));
    if (width < minSize || height < minSize) continue;          // sliver: drop
    const trimmed = run[0] > u0 + eps || run[run.length - 1] < u1 - eps || run.some((u) => lo(u) > y0 + eps || hi(u) < y1 - eps);
    out.push({ outline: poly, trimmed });
  }
  return out;
}

function dedupe(p: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const q of p) {
    const l = out[out.length - 1];
    if (!l || Math.hypot(l[0] - q[0], l[1] - q[1]) > 1e-7) out.push(q);
  }
  if (out.length > 1) {
    const a = out[0], b = out[out.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-7) out.pop();
  }
  return out;
}

/**
 * F5: across the canopy extent the skin edge comes down to one level peel line (deck + bend radius),
 * blended into the Zone B edge with C2 smootherstep windows over the canopy end radius.
 * Where the Zone B edge is already lower, it is kept.
 */
function peelEdge(cfg: BuildingConfig, edge: Profile, L: number): Profile {
  const cb = cfg.canopyBlend;
  const yPeel = cb.deckY + cb.bendRadius + cfg.skin.jointV;
  const t = Math.max(0.3, Math.min(cb.endRadius, (cb.u1 - cb.u0) / 2));
  const S = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * k * (k * (6 * k - 15) + 10); };
  const out: Profile = edge.filter(([u]) => u < cb.u0 - 1e-9);
  for (let u = cb.u0; u <= cb.u1 + 1e-9; u += 0.05) {
    const c = sampleProfile(edge, u);
    const w = S((u - cb.u0) / t) * S((cb.u1 - u) / t);
    out.push([u, c + (Math.min(c, yPeel) - c) * w]);
  }
  out.push(...edge.filter(([u]) => u > cb.u1 + 1e-9));
  if (out[out.length - 1][0] < L) out.push([L, out[out.length - 1][1]]);
  return out;
}

/** Replace each u-range of a profile by one cubic Hermite curve between the raw profile's end points, tangent to the raw edges on both sides (no fillet kinks). */
function sCurveProfile(p: Profile, raw: Profile, ranges: [number, number][]): Profile {
  let out = p;
  const e = 0.05, slope = (u0: number, u1: number) => (sampleProfile(raw, u1) - sampleProfile(raw, u0)) / (u1 - u0);
  for (const [a, b] of ranges) {
    const ya = sampleProfile(raw, a), yb = sampleProfile(raw, b), w = b - a;
    const ma = a - e < 0 ? 0 : slope(a - e, a), mb = slope(b, b + e), n = Math.ceil(w / 0.05);
    const mid: Profile = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      mid.push([a + w * t, (2 * t3 - 3 * t2 + 1) * ya + (t3 - 2 * t2 + t) * w * ma + (-2 * t3 + 3 * t2) * yb + (t3 - t2) * w * mb]);
    }
    out = [...out.filter(([u]) => u < a - 1e-9), ...mid, ...out.filter(([u]) => u > b + 1e-9)];
  }
  return out;
}

/**
 * User 2026-12-07 (New Design): the bottom-row panels from u = 0 to u1 go (skin bottom held at the row joint above),
 * and the corner panel before u = 0 (wrapping round the perimeter end) drops to the base on the north end's 45° line
 * with the same fillets, tangent to the joint exactly at u = 0 (corner of the 45° line at -t).
 */
function bottomDrop(b: Profile, d: { u1: number; row: number }, rows: [number, number][], jointV: number, L: number, r: number): Profile {
  const Y = rows[d.row][1] + jointV / 2, y0 = sampleProfile(b, L);
  const slope = (5.962 - 3.522) / (29.396 - 26.923);                      // north end of the lintel cut (D)
  const t = r * Math.tan(Math.atan(slope) / 2), D = (Y - y0) / slope;
  const F = filletProfile([[-D - 6, y0], [-t - D, y0], [-t, Y], [6, Y]], r, 0.04);   // v = u - L (< 0) … u (>= 0)
  const G = (v: number) => sampleProfile(F, v);
  const vs = [...F.map(([v]) => v).filter((v) => v < -1e-6 && v > -D - 3), 0];
  const uA = L + vs[0];
  return normaliseProfile([
    [0, Y], [d.u1, Y], [d.u1 + 1e-4, sampleProfile(b, d.u1 + 1e-4)],
    ...b.filter(([u]) => u > d.u1 + 1e-4 && u < uA - 1e-6),
    ...vs.map((v): [number, number] => [L + v, Math.max(sampleProfile(b, L + v), G(v))]),
  ]);
}

/** "Anjali comments": the rectangular opening with filleted corners (same extent, rounded corners only). */
function roundedOpening(o: { u0: number; u1: number; y0: number; y1: number }, r: number, squareU1 = false, stretch = 1, rx?: number, rx1?: number) {
  // elliptical corners: Ry capped at half the height, Rx stretched along the facade (or fixed = one panel width)
  const R = Math.min(r, (o.y1 - o.y0) / 2), Rx = Math.min(rx ?? R * stretch, (o.u1 - o.u0) / 2);
  const Rx1 = Math.min(rx1 ?? Rx, (o.u1 - o.u0) / 2);   // u1 end: its own column width
  const arc = (dx: number, w: number) => (dx >= w ? 0 : R - R * Math.sqrt(Math.max(0, 1 - ((w - dx) / w) ** 2)));
  const dy = (u: number) => Math.max(arc(u - o.u0, Rx), squareU1 ? 0 : arc(o.u1 - u, Rx1));
  const BIG = 1e3, inside = (u: number) => u >= o.u0 && u <= o.u1;
  return {
    u0: o.u0, u1: o.u1,
    lo: (u: number) => (inside(u) ? o.y0 + dy(u) : BIG),
    hi: (u: number) => (inside(u) ? o.y1 - dy(u) : BIG),
  };
}

/**
 * User 2026-12-03: each end of the L4 cutout sits in ONE panel column: a rounded nose bulging into that column
 * (deepest at the outer joint), meeting the cutout's top and bottom edges with two small fillets at the inner joint.
 * Columns beyond it are fully open (no long wedge tips).
 */
function noseOpening(o0: { u0: number; u1: number; y0: number; y1: number }, columns: PanelColumn[], rf: number, frac = 1) {
  let o = o0;
  const H = (o.y1 - o.y0) / 2, yc = (o.y0 + o.y1) / 2, kb = 1.15;
  const q = Math.sqrt(1 - 1 / (kb * kb));
  const colAt = (u: number) => columns.find((c) => u > c.u0 - 1e-6 && u < c.u1 + 1e-6);
  // nose at the opening end, inner joint = the other side of that end column
  const cL = colAt(o.u0 + 1e-3), cR = colAt(o.u1 - 1e-3);
  let DL = cL ? cL.u1 - o.u0 : 1.2, DR = cR ? o.u1 - cR.u0 : 1.2;
  // option 3: each nose sits in ONE end column, from its inner joint out to frac of the column width (rest stays panel)
  if (frac < 1) {
    if (cL) { DL = (cL.u1 - cL.u0) * frac; o = { ...o, u0: cL.u1 - DL }; }
    if (cR) { DR = (cR.u1 - cR.u0) * frac; o = { ...o, u1: cR.u0 + DR }; }
  }
  // ellipse through the nose, crossing the top/bottom edge exactly at the inner joint
  const ell = (d: number, D: number) => { const e = (D * q) / (1 - q), a = D + e; const t = (a - d) / a; return d <= 0 ? 0 : t <= 0 ? 1e3 : kb * H * Math.sqrt(1 - t * t); };
  const smin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - (h * h * k) / 4; };
  const half = (u: number) => smin(Math.min(ell(u - o.u0, DL), ell(o.u1 - u, DR)), H, rf);
  const BIG = 1e3, inside = (u: number) => u > o.u0 && u < o.u1;
  return {
    u0: o.u0, u1: o.u1, nose: true,
    lo: (u: number) => (inside(u) ? yc - half(u) : BIG),
    hi: (u: number) => (inside(u) ? yc + half(u) : BIG),
  };
}

/**
 * The end column of a nose cutout as ONE piece per row (C-shaped outline: panel with the nose bitten out of one side),
 * instead of two band pieces meeting in a seam at the nose tip. null = not applicable (falls back to the bands).
 */
function nosePiece(col: PanelColumn, y0: number, y1: number, bottom: Profile, top: Profile,
  lens: { u0: number; u1: number; lo: (u: number) => number; hi: (u: number) => number }): Vec2[] | null | 'none' {
  const left = lens.u0 > col.u0 + 1e-6 && lens.u0 < col.u1 - 1e-6, right = lens.u1 > col.u0 + 1e-6 && lens.u1 < col.u1 - 1e-6;
  if (left === right) return null;
  const Bot = (u: number) => Math.max(y0, sampleProfile(bottom, u)), Top = (u: number) => Math.min(y1, sampleProfile(top, u));
  const n = Math.max(8, Math.ceil((col.u1 - col.u0) / 0.02));
  const us = (a: number, b: number) => Array.from({ length: n + 1 }, (_, k) => a + ((b - a) * k) / n);
  for (const u of us(col.u0, col.u1)) if (Top(u) - Bot(u) < 1e-4) return null;
  const t = left ? lens.u0 + 1e-6 : lens.u1 - 1e-6, j = left ? col.u1 : col.u0;     // nose tip (just inside the lens: at the tip itself lo/hi read as 'outside'), inner joint
  const L = (u: number) => Math.min(Top(u), Math.max(Bot(u), lens.lo(u))), U = (u: number) => Math.max(Bot(u), Math.min(Top(u), lens.hi(u)));
  const span = us(t, j);
  if (span.every((u) => U(u) - L(u) < 1e-4)) return 'none';          // nose misses this row: plain panel
  const bot: Vec2[] = us(col.u0, col.u1).map((u) => [u, Bot(u)]), tp: Vec2[] = us(col.u1, col.u0).map((u) => [u, Top(u)]);
  const out: Vec2[] = left
    ? [...bot, ...us(j, t).map((u) => [u, L(u)] as Vec2), ...us(t, j).map((u) => [u, U(u)] as Vec2), ...tp]
    : [...bot, ...tp, ...us(j, t).map((u) => [u, U(u)] as Vec2), ...us(t, j).map((u) => [u, L(u)] as Vec2)];
  return out.filter((p, i) => i === 0 || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 1e-5);
}

/** Smooth lens replacing a rectangular opening: superellipse in (u, y), swelling a little upward. */
function lensOf(o: { u0: number; u1: number; y0: number; y1: number }) {
  const yc = (o.y0 + o.y1) / 2, h = (o.y1 - o.y0) / 2, p = 2.6;
  const g = (u: number) => {
    const s = (u - o.u0) / (o.u1 - o.u0);
    return s <= 0 || s >= 1 ? -1 : Math.pow(1 - Math.pow(Math.abs(2 * s - 1), p), 1 / p);
  };
  const BIG = 1e3;
  return {
    u0: o.u0, u1: o.u1,
    lo: (u: number) => { const k = g(u); return k < 0 ? BIG : yc - (h + 0.15) * k; },
    hi: (u: number) => { const k = g(u); return k < 0 ? BIG : yc + (h - 0.15) * k; }   // user 2026-12-03: lens top = terrace slab soffit, upper panels cover the slab,
  };
}

/** Profile f(u, base(u)) sampled finely across one panel column (base vertices kept). */
function combine(base: Profile, col: PanelColumn, f: (u: number, y: number) => number, extra: number[] = []): Profile {
  const us = new Set<number>([col.u0, col.u1, ...profileBreaks(base, col.u0, col.u1), ...extra.filter((u) => u > col.u0 && u < col.u1)]);
  for (let u = col.u0; u < col.u1; u += 0.04) us.add(u);
  return normaliseProfile([...us].sort((a, b) => a - b).map((u) => [u, f(u, sampleProfile(base, u))] as [number, number]));
}

const lensBreaks = (l: { u0: number; u1: number }) => [l.u0 - 1e-4, l.u0, l.u1, l.u1 + 1e-4];

export function layoutSkin(cfg: BuildingConfig): SkinLayout {
  const s = cfg.skin;
  const perimeter = buildPerimeter(s.outline);
  const columns = panelColumns(perimeter, s.faces, s.jointU);
  const rows = skinRows(cfg);
  // F4: curved zones replace the measured rectilinear trims
  const c = cfg.curves;
  const fil = !c.enabled && s.fillet?.enabled ? s.fillet.radius : 0;    // "Anjali comments": fillet the measured trims
  let bottom = normaliseProfile(c.enabled ? zoneProfile(c.zoneB, perimeter.length) : fil ? sCurveProfile(filletProfile(s.bottomProfile, fil), s.bottomProfile, s.fillet.bottomSCurves ?? []) : s.bottomProfile);
  const top = normaliseProfile(c.enabled ? zoneProfile(c.zoneA, perimeter.length) : fil ? sCurveProfile(filletProfile(s.fillet.topProfile ?? s.topProfile, fil), s.fillet.topProfile ?? s.topProfile, s.fillet.sCurves ?? []) : s.topProfile);
  if (fil && s.fillet.bottomDrop) bottom = bottomDrop(bottom, s.fillet.bottomDrop, rows, s.jointV, perimeter.length, fil);
  if (cfg.canopyBlend.enabled) bottom = normaliseProfile(peelEdge(cfg, bottom, perimeter.length));
  const stairLensOn = !!(fil && cfg.stair.cutFillet);
  if (!stairLensOn) bottom = stairCut(cfg, bottom);                // skin stops at both sides of the MS stair
  const minSize = 0.04;                                            // min ligament — slivers below this are dropped
  const pieces: PanelPiece[] = [];
  // fluid option: the open terrace band becomes a smooth lens (superellipse ends, tips in the joints)
  // option 3: the cutout snaps to the panel row joints: the row above stays full size over the top slab, the strips over the bottom slab go
  const snapRows = (o: { u0: number; u1: number; y0: number; y1: number }) => !fil ? o : {
    ...o,
    y0: Math.max(...rows.map(([a]) => a).filter((a) => a <= o.y0 + 1e-6), o.y0 - 1),
    y1: Math.max(...rows.map(([, b]) => b).filter((b) => b <= o.y1 + 1e-6), o.y0),
  };
  // options 1 / 2: the rounded end starts at the outer joint of its end column and stays inside that ONE panel
  const onePanelOpening = (o: { u0: number; u1: number; y0: number; y1: number }, squareU1: boolean) => {
    const cl = columns.find((cc) => o.u0 > cc.u0 - 1e-6 && o.u0 < cc.u1 - 1e-6), cr = columns.find((cc) => o.u1 > cc.u0 + 1e-6 && o.u1 < cc.u1 + 1e-6);
    const q = { ...o, u0: cl ? cl.u0 : o.u0, u1: squareU1 || !cr ? o.u1 : cr.u1 };
    return roundedOpening(q, s.fillet.openingRadius ?? 1.2, squareU1, 1, cl ? cl.u1 - cl.u0 : undefined, cr ? cr.u1 - cr.u0 : undefined);
  };
  type Lens = { u0: number; u1: number; lo: (u: number) => number; hi: (u: number) => number; nose?: boolean };
  const lenses: Lens[] = c.enabled ? s.openings.map(lensOf) : fil ? s.openings.map(snapRows).map((o) => s.fillet.openingEnd === 'nose' || s.fillet.openingEnd === 'halfNose' ? noseOpening({ ...o, u1: s.fillet.noseU1 ?? s.fillet.openingU1 ?? o.u1 }, columns, s.fillet.noseFillet ?? 0.3, s.fillet.openingEnd === 'halfNose' ? 0.5 : 1) : onePanelOpening({ ...o, u1: s.fillet.openingU1 ?? o.u1 }, !!s.fillet.openingU1 && !s.fillet.openingRoundU1)) : [];
  // Anjali 2/3: the stair cut as a rounded opening over whole panel columns, top at a row joint, fillets top AND bottom
  if (stairLensOn) {
    const st = cfg.stair, seg = perimeter.segs.find((q) => q.face === 'back' && q.kind === 'line');
    if (seg) {
      const uOf = (x: number) => Math.min(seg.u0 + seg.len, Math.max(seg.u0, seg.u0 + (seg.p0![0] - x)));
      const ua = uOf(st.x1), ub = uOf(st.x0);
      const ca = columns.find((cc) => ua > cc.u0 - 1e-3 && ua < cc.u1), cbs = columns.filter((cc) => cc.u0 < ub - 1e-3);
      const last = cbs.length ? columns.indexOf(cbs[cbs.length - 1]) : -1;
      const ext = last >= 0 ? columns[Math.min(columns.length - 1, last + (st.cutExtend ?? 0))] : undefined;   // extra columns past the half-landing end
      const u0 = ca ? ca.u0 : ua, u1 = ext ? ext.u1 : cbs.length ? cbs[cbs.length - 1].u1 : ub;
      const y1 = rows.map(([, b]) => b).reduce((p, b) => (Math.abs(b - st.skinCutTop) < Math.abs(p - st.skinCutTop) ? b : p));
      const y0 = sampleProfile(bottom, (u0 + u1) / 2);
      const ry = st.cutFillet!.top, rx = (ca ? ca.u1 - ca.u0 : 1.2);
      const join = lenses.some((l) => l.u1 > u0 - 1e-3 && l.u0 < u0);   // L4 cutout continues to the left: that top corner stays square
      const dy = (dx: number) => (dx >= rx ? 0 : ry - ry * Math.sqrt(Math.max(0, 1 - ((rx - dx) / rx) ** 2)));
      const inside = (u: number) => u >= u0 && u <= u1;
      lenses.push({
        u0, u1,
        lo: (u) => (inside(u) ? y0 - 1e-3 + dy(Math.min(u - u0, u1 - u)) : 1e3),
        hi: (u) => (inside(u) ? y1 - (join ? (u1 - u < rx ? dy(u1 - u) : 0) : dy(Math.min(u - u0, u1 - u))) : 1e3),
      });
    }
  }
  const unionLens = (ls: Lens[]): Lens | undefined => ls.length < 2 ? ls[0] : {
    u0: Math.min(...ls.map((l) => l.u0)), u1: Math.max(...ls.map((l) => l.u1)),
    lo: (u) => Math.min(...ls.map((l) => l.lo(u))),
    hi: (u) => { const h = ls.filter((l) => l.lo(u) < 1e3 - 1).map((l) => l.hi(u)); return h.length ? Math.max(...h) : 1e3; },
  };
  for (const col of columns) {
    const lens = unionLens(lenses.filter((l) => col.u1 > l.u0 && col.u0 < l.u1));
    const bands: [Profile, Profile][] = lens
      ? [[bottom, combine(top, col, (u, t) => Math.min(t, lens.lo(u)), lensBreaks(lens))], [combine(bottom, col, (u, b) => Math.max(b, lens.hi(u)), lensBreaks(lens)), top]]
      : [[bottom, top]];
    rows.forEach(([y0, y1], r) => {
      const uc = (col.u0 + col.u1) / 2, yc = (y0 + y1) / 2;
      if (!lenses.length && s.openings.some((o) => uc > o.u0 && uc < o.u1 && yc > o.y0 && yc < o.y1)) return;   // measured open area
      const np = lens ? nosePiece(col, y0, y1, bottom, top, lens) : null;
      if (np && np !== 'none') { pieces.push({ column: col, row: r, outline: np, trimmed: true, holes: [] }); return; }
      for (const [bt, tp] of np === 'none' ? [[bottom, top] as [Profile, Profile]] : bands) {
        for (const p of clipPanel(col, y0, y1, bt, tp, minSize)) {
          if (fil && p.trimmed && Math.abs(signedArea(p.outline)) < (s.fillet.minPiece ?? 0) && thinPiece(p.outline, s.fillet.minPieceDim ?? 0.15)) continue;   // Anjali: drop thin slivers, keep wedges that finish the cutout edge
          pieces.push({ column: col, row: r, outline: p.outline, trimmed: p.trimmed, holes: [] });
        }
      }
    });
  }
  return { perimeter, columns, rows, pieces, bottom, top };
}

/* ------------------------------- meshing ---------------------------------- */

/** a leftover is a sliver when its bounding box is thinner than `dim` in u or y (wedges at row joints stay) */
function thinPiece(p: Vec2[], dim: number): boolean {
  const us = p.map((q) => q[0]), ys = p.map((q) => q[1]);
  return Math.max(...us) - Math.min(...us) < dim || Math.max(...ys) - Math.min(...ys) < dim;
}

function signedArea(p: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length]; a += x0 * y1 - x1 * y0; }
  return a / 2;
}

export function pointInPoly(x: number, y: number, p: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function distToLoop(x: number, y: number, p: Vec2[]): number {
  let d = Infinity;
  for (let i = 0; i < p.length; i++) {
    const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length];
    const vx = bx - ax, vy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1)));
    d = Math.min(d, Math.hypot(x - ax - t * vx, y - ay - t * vy));
  }
  return d;
}

/**
 * Conforming red/green refinement: split every edge whose |Δu| exceeds `du` at its midpoint
 * (decided per edge, shared by both neighbours → no T-junctions), until none remain.
 * Used on curved panels so every triangle spans at most one arc division.
 */
export function refineByU(pts: Vec2[], tris: number[][], du: number, maxPasses = 10, dv = Infinity): { pts: Vec2[]; tris: number[][] } {
  const P = pts.slice();
  let T = tris.map((t) => t.slice());
  const key = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  for (let pass = 0; pass < maxPasses; pass++) {
    const mid = new Map<string, number>();
    for (const [a, b, c] of T) {
      for (const [i, j] of [[a, b], [b, c], [c, a]]) {
        if ((Math.abs(P[i][0] - P[j][0]) > du * 1.0001 || Math.abs(P[i][1] - P[j][1]) > dv * 1.0001) && !mid.has(key(i, j))) {
          P.push([(P[i][0] + P[j][0]) / 2, (P[i][1] + P[j][1]) / 2]);
          mid.set(key(i, j), P.length - 1);
        }
      }
    }
    if (!mid.size) break;
    const next: number[][] = [];
    for (const t of T) {
      const [a, b, c] = t;
      const m = [mid.get(key(a, b)), mid.get(key(b, c)), mid.get(key(c, a))];
      const n = m.filter((x) => x !== undefined).length;
      if (n === 0) { next.push(t); continue; }
      if (n === 3) {
        const [ab, bc, ca] = m as number[];
        next.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
        continue;
      }
      // rotate so the first split edge is (v0,v1)
      let v = [a, b, c], mm = m;
      while (mm[0] === undefined) { v = [v[1], v[2], v[0]]; mm = [mm[1], mm[2], mm[0]]; }
      const [v0, v1, v2] = v;
      if (n === 1) { next.push([v0, mm[0]!, v2], [mm[0]!, v1, v2]); continue; }
      if (mm[1] !== undefined) {               // edges (v0,v1) and (v1,v2)
        next.push([v0, mm[0]!, v2], [mm[0]!, v1, mm[1]!], [mm[0]!, mm[1]!, v2]);
      } else {                                 // edges (v0,v1) and (v2,v0)
        next.push([v0, mm[0]!, mm[2]!], [mm[0]!, v1, v2], [mm[0]!, v2, mm[2]!]);
      }
    }
    T = next;
  }
  return { pts: P, tris: T };
}

/**
 * Emit one panel piece as a thin shell: outer face, inner face, and edge walls
 * (outer contour + every hole), all mapped from (u, y) onto the curved perimeter.
 */
export type SurfaceMap = (u: number, v: number, off: number) => { x: number; y: number; z: number; nx: number; ny: number; nz: number };

/** `mapper` overrides the default wall mapping (used by the canopy ribbon); `dv` refines along the 2nd coordinate. */
export function emitPiece(
  mb: MeshBuilder, per: Perimeter, piece: PanelPiece, thickness: number, arcDiv: number,
  mapper?: SurfaceMap, dv = Infinity, duMax = Infinity,
) {
  const seg = piece.column.seg;
  let outer = piece.outline.slice();
  if (signedArea(outer) < 0) outer = outer.reverse();
  const holes = piece.holes.map((h) => (signedArea(h) > 0 ? h.slice().reverse() : h));

  const map: SurfaceMap = mapper ?? ((u, y, off) => {
    const p = evalPerimeter(per, u, seg);
    return { x: p.x + p.nx * off, y, z: p.z + p.nz * off, nx: p.nx, ny: 0, nz: p.nz };
  });

  let all: Vec2[] = [...outer, ...holes.flat()];
  let tris = THREE.ShapeUtils.triangulateShape(
    outer.map(([u, y]) => new THREE.Vector2(u, y)),
    holes.map((h) => h.map(([u, y]) => new THREE.Vector2(u, y))),
  ).filter(([a, b, c]) => Math.abs(cross2(all[a], all[b], all[c])) > 1e-12);

  if (seg.kind === 'arc' || dv < Infinity || duMax < Infinity) {
    const du = Math.min(duMax, seg.kind === 'arc' ? (piece.column.u1 - piece.column.u0) / arcDiv : Infinity);
    const r = refineByU(all, tris, du, 10, dv);
    all = r.pts; tris = r.tris;
  }

  for (const [off, sign] of [[0, 1], [-thickness, -1]] as const) {
    const base = mb.pos.length / 3;
    for (const [u, y] of all) {
      const m = map(u, y, off);
      mb.vertex(m.x, m.y, m.z, m.nx * sign, m.ny * sign, m.nz * sign, u, y);   // uv = unrolled metres (GRC texture)
    }
    for (const [a, b, c] of tris) {
      const ccw = cross2(all[a], all[b], all[c]) > 0;      // CCW in (u,y) faces outward
      if (ccw === (sign > 0)) mb.tri(base + a, base + b, base + c);
      else mb.tri(base + a, base + c, base + b);
    }
  }

  if (thickness > 0) {
    // side walls from the refined boundary (edges used by exactly one triangle) → watertight shell
    // directed edges in CCW order: a boundary edge s→e has the material on its left
    const count = new Map<string, [number, number, number]>();
    for (const t of tris) {
      const [a, b, c] = cross2(all[t[0]], all[t[1]], all[t[2]]) > 0 ? t : [t[0], t[2], t[1]];
      for (const [i, j] of [[a, b], [b, c], [c, a]]) {
        const k = i < j ? `${i}_${j}` : `${j}_${i}`;
        const e = count.get(k);
        if (e) e[2]++; else count.set(k, [i, j, 1]);
      }
    }
    for (const [s, e, n] of count.values()) {
      if (n !== 1) continue;
      const a0 = map(all[s][0], all[s][1], 0), b0 = map(all[e][0], all[e][1], 0);
      const a1 = map(all[s][0], all[s][1], -thickness), b1 = map(all[e][0], all[e][1], -thickness);
      mb.quad(
        new THREE.Vector3(a0.x, a0.y, a0.z), new THREE.Vector3(a1.x, a1.y, a1.z),
        new THREE.Vector3(b1.x, b1.y, b1.z), new THREE.Vector3(b0.x, b0.y, b0.z),
      );
    }
  }
}

function cross2(a: Vec2, b: Vec2, c: Vec2): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
}

/** Flat panel for export: loops (three xyz) on the outer face, outward normal, thickness, its triangle range in the mesh. */
export type FlatPanel = { loops: number[][][]; n: number[]; t: number; tri: [number, number] };

/** One mesh per facade face so Rhino gets a clean layer per element. */
export function buildSkin(cfg: BuildingConfig, layout: SkinLayout, mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Skin';
  const byFace = new Map<FaceId, MeshBuilder>();
  const outlines = new Map<FaceId, number[]>();
  const flat = new Map<FaceId, FlatPanel[]>();
  for (const piece of layout.pieces) {
    const f = piece.column.face;
    if (!byFace.has(f)) byFace.set(f, new MeshBuilder());
    const fmb = byFace.get(f)!, tri0 = fmb.idx.length / 3;
    emitPiece(fmb, layout.perimeter, piece, cfg.skin.thickness, cfg.skin.cornerArcDivisions);
    // straight panels: exact profile for the .3dm export (clean extrusion with true circle holes, user 2026-12-09)
    if (piece.column.seg.kind !== 'arc' && cfg.skin.thickness > 0) {
      const sg = piece.column.seg, p0 = evalPerimeter(layout.perimeter, piece.column.u0, sg);
      const loops = [piece.outline, ...piece.holes].map((l) => l.map(([u, y]) => { const p = evalPerimeter(layout.perimeter, u, sg); return [p.x, y, p.z]; }));
      (flat.get(f) ?? flat.set(f, []).get(f)!).push({ loops, n: [p0.nx, 0, p0.nz], t: cfg.skin.thickness, tri: [tri0, fmb.idx.length / 3] });
    }
    // SketchUp-style outlines: panel contour + hole rims (true loops, not crease detection)
    const lines = (outlines.get(f) ?? outlines.set(f, []).get(f)!);
    const seg = piece.column.seg;
    const step = seg.kind === 'arc' ? (piece.column.u1 - piece.column.u0) / cfg.skin.cornerArcDivisions : Infinity;
    for (const loop of [piece.outline, ...piece.holes]) {
      for (let i = 0; i < loop.length; i++) {
        const [ua, ya] = loop[i], [ub, yb] = loop[(i + 1) % loop.length];
        const n = Math.max(1, Math.ceil(Math.abs(ub - ua) / step));
        for (let k = 0; k < n; k++) {
          const t0 = k / n, t1 = (k + 1) / n;
          for (const t of [t0, t1]) {
            const u = ua + (ub - ua) * t, p = evalPerimeter(layout.perimeter, u, seg);
            lines.push(p.x + p.nx * 0.002, ya + (yb - ya) * t, p.z + p.nz * 0.002);
          }
        }
      }
    }
  }
  for (const [face, mb] of byFace) {
    if (mb.empty) continue;
    const m = new THREE.Mesh(mb.build(), mat);
    m.name = `Skin_${face}`;
    if (flat.get(face)?.length) m.userData.flatPanels = flat.get(face);
    const og = new THREE.BufferGeometry();
    og.setAttribute('position', new THREE.Float32BufferAttribute(outlines.get(face) ?? [], 3));
    setOutline(m, og);                             // viewer edges only; never exported
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}
