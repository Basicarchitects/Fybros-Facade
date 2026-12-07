import type { ApertureField, ApertureShape, BuildingConfig, Facade, HoleType, PerFacade, Vec2 } from '../model/config';
import { evalPerimeter } from './perimeter';
import { clipToBox, jaaliOpenness, jaaliPair, jaaliTile, PAIRED, solveJaaliPitch } from './jaali';
import { distToLoop, pointInPoly, type PanelPiece, type SkinLayout } from './skin';

export interface Hole { piece: PanelPiece; u: number; y: number; d: number; violation: boolean; x: number; z: number; /** d relative to its cell (halftone tone) */ tone: number }

/** skin face id → facade (north = +x face). Corner panels go with the short face they turn from. */
export const FACADE_OF: Record<string, Facade> = {
  right: 'N', left: 'S', front: 'E', cornerFR: 'E', cornerFL: 'E', back: 'W', cornerBR: 'W', cornerBL: 'W',
};
export const FACADES: Facade[] = ['N', 'S', 'E', 'W'];
export const FACADE_NAME: Record<Facade, string> = { N: 'North', S: 'South', E: 'East', W: 'West' };

/** per-facade aperture schedule: what is built and how open it is */
export interface FacadeStats {
  /** aperture size (m): one value when sizing = perFace; [min, max] when the size varies */
  d: number | [number, number];
  holes: number;
  panelArea: number;   // m² of skin panel (trimmed outline)
  openArea: number;    // m² of aperture
  openness: number;    // %
  target: number;      // required %
  ok: boolean;         // openness ≥ target − 0.5 %
}

export interface ApertureStats {
  holes: number;
  violations: number;
  /** max relative diameter jump between neighbouring holes (0.08 = 8 %) */
  maxNeighbourDelta: number;
  neighbourOk: boolean;
  /** open area / panel area per face, % */
  opennessPerFace: Record<string, number>;
  dRange: [number, number];
  /** uniform grid: factor applied to the size range so the largest hole fits the cell */
  dScale: number;
  /** schedule per facade (N/S/E/W incl. their corners) */
  facades: PerFacade<FacadeStats>;
  /** true when every facade has a single aperture size */
  constantPerFacade: boolean;
}

const ease = (t: number, e: ApertureField['easing']) =>
  e === 'smoothstep' ? t * t * (3 - 2 * t) : e === 'easeIn' ? t * t : e === 'easeOut' ? 1 - (1 - t) * (1 - t) : t;

/**
 * Normalised field value t ∈ [0,1] at a skin point (0 = largest holes).
 * Every mode is a continuous function of position, so grading runs seamlessly over joints and corners.
 */
export function makeField(cfg: BuildingConfig, layout: SkinLayout) {
  const a = cfg.skin.apertures;
  const o = cfg.skin.outline;
  const [nx, nz] = cfg.north;
  const west: Vec2 = [nz, -nx];                         // north rotated 90° anticlockwise seen from above
  let dx = west[0] - nx, dz = west[1] - nz;
  const len = Math.hypot(dx, dz); dx /= len; dz /= len;
  const corners: Vec2[] = [[o.x0, o.z0], [o.x0, o.z1], [o.x1, o.z0], [o.x1, o.z1]];
  const ss = corners.map(([x, z]) => x * dx + z * dz);
  const sMin = Math.min(...ss), sMax = Math.max(...ss);
  const yMin = cfg.skin.yBase, yMax = yMin + cfg.skin.rowHeights.reduce((p, h) => p + h + cfg.skin.jointV, 0);
  const L = layout.perimeter.length;

  return (x: number, y: number, z: number, u: number): number => {
    let t: number;
    switch (a.mode) {
      case 'bloom': {
        const dist = (c: number) => { const d = Math.abs(u - c) % L; return Math.min(d, L - d); };   // shortest way round
        const tAt = (cu: number) => {
          const r = Math.hypot(dist(cu) / a.bloomRadius[0], (y - a.bloomCenter[1]) / a.bloomRadius[1]);
          return Math.min(1, Math.max(0, (r - a.bloomCore) / (1 - a.bloomCore)));
        };
        t = tAt(a.bloomCenter[0]);
        if (a.bloomMirror) {                                                             // opposite face blooms too,
          const g = a.bloomMirrorGain ?? 1;                                              // a little weaker (S < N)
          t = Math.min(t, 1 - g * (1 - tAt(a.bloomCenterS ?? a.bloomCenter[0] + L / 2)));
        }
        break;
      }
      case 'vertical': t = (yMax - y) / (yMax - yMin); break;                       // large at top
      case 'around': t = (1 - Math.cos((2 * Math.PI * (u - a.aroundPeakU)) / L)) / 2; break;
      case 'radial': {
        const [cx, cy, cz] = a.radialCenter;
        t = Math.hypot(x - cx, y - cy, z - cz) / a.radialRadius; break;
      }
      default: t = (x * dx + z * dz - sMin) / (sMax - sMin);                       // north → west
    }
    t = Math.min(1, Math.max(0, t));
    if (a.invert) t = 1 - t;
    t = ease(t, a.easing);
    if (a.steps > 1) t = Math.round(t * (a.steps - 1)) / (a.steps - 1);
    return t;
  };
}

/** Hole diameter from the field value; geometric = constant ratio per step (even to the eye). */
export function holeDiameter(a: ApertureField, t: number): number {
  return a.interp === 'geometric' ? a.dMax * Math.pow(a.dMin / a.dMax, t) : a.dMax + (a.dMin - a.dMax) * t;
}

export function circle(u: number, y: number, r: number, n: number): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i < n; i++) {                       // clockwise
    const th = -(2 * Math.PI * i) / n;
    pts.push([u + r * Math.cos(th), y + r * Math.sin(th)]);
  }
  return pts;
}

/**
 * One aperture outline (clockwise) centred on its cell at (u, y); d = the shape's width, so every
 * shape fits the same cell + ligament as a circle of diameter d. k = cell index: triangles flip
 * up/down in a checkerboard so neighbouring cells interlock, diamonds and hexagons stay upright.
 */
export function aperture(shape: ApertureShape | undefined, u: number, y: number, d: number, segs: number, k = 0): Vec2[] {
  const r = d / 2;
  const reg = (n: number, R: number, rot: number, dy = 0): Vec2[] => {
    const pts: Vec2[] = [];
    for (let i = 0; i < n; i++) { const th = rot - (2 * Math.PI * i) / n; pts.push([u + R * Math.cos(th), y + dy + R * Math.sin(th)]); }
    return pts;
  };
  switch (shape) {
    case 'triangle': {                                        // isosceles, base = height = d, fills the d × d box
      const s = k % 2 === 0 ? 1 : -1;                         // up / down
      return [[u, y + s * r], [u + r, y - s * r], [u - r, y - s * r]];
    }
    case 'hexagon': return reg(6, r, Math.PI / 2);           // pointy-top, d vertex to vertex (fits the cell both ways)
    case 'diamond': return reg(4, r, Math.PI / 2);
    default: return circle(u, y, r, segs);
  }
}

/** deterministic 0..1 noise from a position + channel, so irregular openings never change between renders/exports */
function hash(u: number, y: number, c: number): number {
  const v = Math.sin(u * 127.1 + y * 311.7 + c * 74.7) * 43758.5453;
  return v - Math.floor(v);
}
const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [[x0, y1], [x1, y1], [x1, y0], [x0, y0]];   // clockwise

/**
 * All opening loops of one cell. Rectangular families stay inside the same d × d box as a circle of
 * diameter d (same cell, same ligament); sub-openings keep `gap` of solid metal between them.
 */
export function apertureLoops(shape: ApertureShape | undefined, u: number, y: number, d: number, segs: number, k: number, gap: number): Vec2[][] {
  const r = d / 2, x0 = u - r, y0 = y - r;
  const h = (c: number) => hash(u, y, c);
  switch (shape) {
    case 'rectIrregular': {                                   // one rectangle, random proportion + slide in the box
      const a = 0.38 + 0.62 * h(1);
      const [w, hh] = h(2) < 0.5 ? [d, d * a] : [d * a, d];
      const ox = (d - w) * h(3), oy = (d - hh) * h(4);
      return [rect(x0 + ox, y0 + oy, x0 + ox + w, y0 + oy + hh)];
    }
    case 'slots': {                                           // barcode: 2–3 vertical bars, random widths + heights
      const n = d < 0.45 ? 1 : d < 0.8 ? 2 : 3;
      const ws = Array.from({ length: n }, (_, i) => 0.5 + h(10 + i));
      const free = d - gap * (n - 1), sum = ws.reduce((p, q) => p + q, 0);
      const out: Vec2[][] = [];
      let x = x0;
      ws.forEach((wi, i) => {
        const w = (free * wi) / sum, hh = d * (0.55 + 0.45 * h(20 + i)), oy = (d - hh) * h(30 + i);
        out.push(rect(x, y0 + oy, x + w, y0 + oy + hh));
        x += w + gap;
      });
      return out;
    }
    case 'split': {                                           // Mondrian: one vertical + one horizontal cut, 2–4 rectangles
      if (d < 0.45) return [rect(x0, y0 + d * 0.2, x0 + d, y0 + d * 0.8)];
      const cx = x0 + gap / 2 + (d - gap) * (0.28 + 0.44 * h(1));
      const cyL = y0 + gap / 2 + (d - gap) * (0.25 + 0.5 * h(2));
      const cyR = h(5) < 0.5 ? cyL : y0 + gap / 2 + (d - gap) * (0.25 + 0.5 * h(3));   // stagger the cut sometimes
      const cells = [
        rect(x0, y0, cx - gap / 2, cyL - gap / 2), rect(x0, cyL + gap / 2, cx - gap / 2, y0 + d),
        rect(cx + gap / 2, y0, x0 + d, cyR - gap / 2), rect(cx + gap / 2, cyR + gap / 2, x0 + d, y0 + d),
      ];
      const drop = h(4) < 0.45 ? Math.floor(h(6) * 4) : -1;  // sometimes leave one quarter solid
      return cells.filter((_, i) => i !== drop);
    }
    default: return [aperture(shape, u, y, d, segs, k)];
  }
}

function polyArea(p: Vec2[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const [a, b] = p[i], [c, d] = p[(i + 1) % p.length]; s += a * d - c * b; }
  return Math.abs(s) / 2;
}

/** Fills piece.holes for every panel piece; returns the hole list + acceptance stats. */
/** measured hole type of a panel column; a filleted corner panel copies its nearest neighbouring face (middle panel → the long N/S face) */
export function holeTypeOf(cfg: BuildingConfig, col: PanelPiece['column']): HoleType {
  const F = cfg.skin.faces, f = F[col.faceIndex];
  if (!f.id.startsWith('corner')) return f.holeType;
  const prev = F[(col.faceIndex + F.length - 1) % F.length], next = F[(col.faceIndex + 1) % F.length];
  const pos = (col.col + 0.5) / f.cols;
  if (Math.abs(pos - 0.5) < 1e-6) return (prev.id === 'right' || prev.id === 'left' ? prev : next).holeType;
  return (pos < 0.5 ? prev : next).holeType;
}

export function applyApertures(cfg: BuildingConfig, layout: SkinLayout): { holes: Hole[]; stats: ApertureStats } {
  const s = cfg.skin, a = s.apertures;
  const field = makeField(cfg, layout);
  const at = (u: number, y: number, seg: PanelPiece['column']['seg']) => {
    const p = evalPerimeter(layout.perimeter, u, seg);
    return { x: p.x, z: p.z, t: field(p.x, y, p.z, u) };
  };
  // uniform grid: scale the whole size range so the largest hole fits the smallest cell with the
  // min ligament → the gradient stays intact and no hole is ever clamped (no violations)
  let dScale = 1;
  const nsAcross = a.holesAcrossNS ?? 0;                          // >0: N + S faces get their own (coarser) grid
  const kcOf = (face: string) => (nsAcross > 0 && (face === 'right' || face === 'left') ? nsAcross : Math.max(1, Math.round(a.holesAcross)));
  if (a.graded && a.layout === 'uniform' && nsAcross <= 0) {
    const kc = Math.max(1, Math.round(a.holesAcross));
    let minCell = Infinity;
    for (const col of layout.columns) {
      const W = col.u1 - col.u0, cw = W / kc;
      for (const [y0, y1] of layout.rows) {
        const H = y1 - y0, kr = Math.max(1, Math.floor((H / cw) * (a.rowDensity ?? 1) + 0.15));
        minCell = Math.min(minCell, cw, H / kr);
      }
    }
    dScale = Math.min(1, (minCell - 2 * a.minLigament) / a.dMax);
  }
  const dOf = (t: number) => holeDiameter(a, t) * dScale;
  const perFace = a.graded && a.sizing === 'perFace';
  // per-face grids: size each hole relative to its cell, so the open-area tone stays continuous
  // where the grid density changes (N/S coarse grid → corner/E/W fine grid): halftone, not a step
  const nsCol = layout.columns.find((c) => c.face === 'right');
  const refCell = !perFace && nsAcross > 0 && nsCol ? (nsCol.u1 - nsCol.u0) / nsAcross : 0;

  // filleted corner panels are wider than the flat ones: give them as many hole columns as fit the cell width
  // of their facade's flat panels, so the hole density reads the same round the corner
  const flatCell: Record<string, number> = {};
  {
    const acc: Record<string, [number, number]> = {};
    for (const c of layout.columns) {
      if (c.face.startsWith('corner')) continue;
      const f = FACADE_OF[c.face] ?? 'N';
      acc[f] ??= [0, 0]; acc[f][0] += (c.u1 - c.u0) / kcOf(c.face); acc[f][1]++;
    }
    for (const [f, [sum, n]] of Object.entries(acc)) flatCell[f] = sum / n;
  }
  const kcAt = (col: PanelPiece['column']) => {
    const ref = col.face.startsWith('corner') ? flatCell[FACADE_OF[col.face] ?? 'N'] : 0;
    return ref ? Math.max(1, Math.round((col.u1 - col.u0) / ref)) : kcOf(col.face);
  };

  /** hole grid of one panel (computed on the full panel so trimmed pieces stay aligned with their neighbours) */
  const gridOf = (piece: PanelPiece, dFixedFor: (face: string) => number) => {
    const col = piece.column;
    const [y0, y1] = layout.rows[piece.row];
    const W = col.u1 - col.u0, H = y1 - y0;
    let kc: number, kr: number, dFixed = 0, edgeKeep: number;
    if (!a.graded) {
      const ht = s.holes[holeTypeOf(cfg, col)];
      kc = ht.cols; kr = Math.max(1, Math.round(H / ht.pitch)); dFixed = ht.d;
      edgeKeep = Math.min(a.minLigament, (Math.min(W / kc, H / kr) - ht.d) / 2) - 1e-6;
    } else if (a.layout === 'uniform' || perFace) {
      // same grid on every panel → continuous halftone; only the size follows the field / facade
      kc = kcAt(col);
      const ref = col.face.startsWith('corner') ? flatCell[FACADE_OF[col.face] ?? 'N'] : 0;   // corner: rows of the flat panels
      kr = Math.max(1, Math.floor((H / (ref || W / kc)) * (a.rowDensity ?? 1) + 0.15));
      edgeKeep = a.minLigament;
      if (perFace) dFixed = dFixedFor(col.face);
    } else {
      // pitch from the largest hole the field asks for anywhere on this panel
      const dPanel = Math.max(...[[col.u0, y0], [col.u1, y0], [col.u0, y1], [col.u1, y1], [(col.u0 + col.u1) / 2, (y0 + y1) / 2]]
        .map(([u, y]) => dOf(at(u, y, col.seg).t)));
      const pitch = Math.max(dPanel / a.fill, dPanel + 2 * a.minLigament);
      kc = Math.max(1, Math.floor(W / pitch)); kr = Math.max(1, Math.floor(H / pitch));   // floor: cells never smaller than the pitch
      edgeKeep = a.minLigament;
    }
    return { col, y0, kc, kr, cw: W / kc, ch: H / kr, dFixed, edgeKeep };
  };

  // perFace: the largest aperture every cell of a facade can take with its ligament (one size per facade)
  const capOf: PerFacade<number> = { N: Infinity, S: Infinity, E: Infinity, W: Infinity };
  if (perFace) for (const piece of layout.pieces) {
    const g = gridOf(piece, () => 0);
    const f = FACADE_OF[g.col.face] ?? 'N';
    capOf[f] = Math.min(capOf[f], Math.min(g.cw, g.ch) - 2 * a.minLigament);
  }

  let holes: Hole[] = [];
  let area: Record<string, [number, number]> = {};
  const place = (dFac: PerFacade<number>) => {
    holes = []; area = {};
    const dFor = (face: string) => dFac[FACADE_OF[face] ?? 'N'];
    for (const piece of layout.pieces) {
      piece.holes = [];
      const face = piece.column.face;
      area[face] ??= [0, 0];
      area[face][0] += polyArea(piece.outline);
      if (!s.showHoles) continue;
      const { col, y0, kc, kr, cw, ch, dFixed, edgeKeep } = gridOf(piece, dFor);
      for (let i = 0; i < kc; i++) {
        for (let j = 0; j < kr; j++) {
          const u = col.u0 + (i + 0.5) * cw, y = y0 + (j + 0.5) * ch;
          const p = at(u, y, col.seg);
          let d = !a.graded || perFace ? dFixed : dOf(p.t) * (refCell > 0 ? Math.min(cw, ch) / refCell : 1);
          let violation = false;
          if (a.graded && !perFace) {
            const dAllowed = Math.min(cw, ch) - 2 * a.minLigament;     // ligament to cell edge on both sides
            // per-face grids: a hole larger than its cell is capped (ligament kept) – intended, not a violation
            if (d > dAllowed) { violation = nsAcross <= 0; d = Math.max(0.01, dAllowed); }
          }
          const r = d / 2;
          // trimmed pieces: drop holes that would cut the trim edge or leave a sliver < ligament
          if (piece.trimmed && (!pointInPoly(u, y, piece.outline) || distToLoop(u, y, piece.outline) < r + edgeKeep)) continue;
          const loops = apertureLoops(a.graded ? a.shape : undefined, u, y, d, s.circleSegments, layout.columns.indexOf(col) * kc + i + j + piece.row * kr, a.minLigament);
          piece.holes.push(...loops);
          holes.push({ piece, u, y, d, violation, x: p.x, z: p.z, tone: refCell > 0 ? d / Math.min(cw, ch) : d });
          for (const l of loops) area[face][1] += polyArea(l);
        }
      }
    }
  };
  const facadeSums = () => {
    const out = {} as PerFacade<[number, number]>;
    for (const f of FACADES) out[f] = [0, 0];
    for (const [face, [pa, ha]] of Object.entries(area)) { const f = FACADE_OF[face]; if (f) { out[f][0] += pa; out[f][1] += ha; } }
    return out;
  };

  const dFac: PerFacade<number> = { ...a.facadeD };
  const J = a.jaali?.enabled ? a.jaali : null;
  /** GRC jaali: one lattice per panel (centred, inside a solid border), pitch per facade */
  // New Design: opening size varies over each facade (concentric rings round the facade centre, or a soft drifting density)
  const box = {} as PerFacade<[number, number, number, number]>;
  for (const piece of layout.pieces) {
    const F = FACADE_OF[piece.column.face] ?? 'N', [y0, y1] = layout.rows[piece.row], b = (box[F] ??= [Infinity, -Infinity, Infinity, -Infinity]);
    b[0] = Math.min(b[0], piece.column.u0); b[1] = Math.max(b[1], piece.column.u1); b[2] = Math.min(b[2], y0); b[3] = Math.max(b[3], y1);
  }
  const V = J?.vary;
  const varyAt = (F: Facade, u: number, y: number): number => {
    if (!V || !(V.amp > 0) || !box[F]) return 1;
    const [u0, u1, y0, y1] = box[F], W = V.wave, TAU = Math.PI * 2;
    let t: number;
    if (V.mode === 'rings') t = 0.5 - 0.5 * Math.cos((TAU * Math.hypot(u - (u0 + u1) / 2, y - (y0 + y1) / 2)) / W);   // 0 at the centre (large) → 1 half a wave out (small)
    else {
      const uu = (u - u0) / W, yy = (y - y0) / W;
      t = 0.5 + 0.28 * Math.sin(TAU * uu + 1.8 * Math.sin(TAU * yy * 0.6)) + 0.22 * Math.sin(TAU * yy * 0.9 + 0.8 * Math.cos(TAU * uu * 0.45));
      t = Math.min(1, Math.max(0, t));
    }
    return (1 - V.amp * t) / (1 - V.amp / 2);                 // mean ≈ 1: the rings swing the openings either side of the facade size
  };
  // paired patterns: columns of one face taken two by two (left to right); the motif spans the pair
  const pairOf = new Map<string, [number, number]>();
  if (J && PAIRED(J.pattern)) {
    const byFace = new Map<string, [number, number][]>();
    for (const piece of layout.pieces) {
      const c = piece.column, l = byFace.get(c.face) ?? [];
      if (!l.some(([a]) => Math.abs(a - c.u0) < 1e-6)) l.push([c.u0, c.u1]);
      byFace.set(c.face, l);
    }
    for (const [face, l] of byFace) {
      l.sort((a, b) => a[0] - b[0]);
      for (let i = 0; i < l.length; i += 2) {
        const pr: [number, number] = i + 1 < l.length ? [l[i][0], l[i + 1][1]] : l[i];
        pairOf.set(`${face}|${l[i][0].toFixed(4)}`, pr);
        if (i + 1 < l.length) pairOf.set(`${face}|${l[i + 1][0].toFixed(4)}`, pr);
      }
    }
  }
  const tile = (R: number, t: number, col: PanelPiece['column'], y0: number, y1: number) => {
    if (!PAIRED(J!.pattern)) return jaaliTile(J!.pattern, R, t, col.u0, col.u1, y0, y1);
    const [pu0, pu1] = pairOf.get(`${col.face}|${col.u0.toFixed(4)}`) ?? [col.u0, col.u1];
    return jaaliPair(J!.pattern, R, t, pu0, pu1, y0, y1).filter((o) => o.u > col.u0 - R && o.u < col.u1 + R);
  };
  const placeJaali = (pitch: PerFacade<number>, scale: PerFacade<number>, rib: PerFacade<number>) => {
    holes = []; area = {};
    for (const piece of layout.pieces) {
      piece.holes = [];
      const face = piece.column.face, col = piece.column;
      area[face] ??= [0, 0];
      area[face][0] += polyArea(piece.outline);
      if (!s.showHoles) continue;
      const F = FACADE_OF[face] ?? 'N', [y0, y1] = layout.rows[piece.row], R = pitch[F], k0 = scale[F];
      for (const o of tile(R, rib[F], col, y0, y1)) {
        const k = Math.min(1, k0 * varyAt(F, o.u, o.y));             // never past full size (the rib stays)
        if (k < 0.999) o.loop = o.loop.map(([u, y]) => [o.u + (u - o.u) * k, o.y + (y - o.y) * k] as Vec2);   // opening size, same pattern
        // keep openings fully inside the piece with the border all round (box test first, then the outline)
        const b = J!.border;
        let cl = clipToBox(o.loop, col.u0 + b, col.u1 - b, y0 + b, y1 - b);   // runs into the frame, as cast
        if (!cl.length) continue;
        if (piece.trimmed) {
          // trimmed (curved-edge) piece: keep the frame along the cut too. Points clipped onto the box sit exactly b from
          // the straight sides, so test with a small tolerance; an opening that crosses the cut shrinks about its centre to fit.
          const fits = (l: Vec2[]) => l.every(([u, y]) => pointInPoly(u, y, piece.outline) && distToLoop(u, y, piece.outline) >= b - 2e-3);
          let cu = 0, cy = 0;
          for (const [u, y] of cl) { cu += u; cy += y; }
          cu /= cl.length; cy /= cl.length;
          let ok: Vec2[] | null = fits(cl) ? cl : null;
          for (const k of [0.8, 0.6, 0.45]) {
            if (ok) break;
            const sl = cl.map(([u, y]) => [cu + (u - cu) * k, cy + (y - cy) * k] as Vec2);
            if (fits(sl)) ok = sl;
          }
          if (!ok) continue;
          cl = ok;
        }
        let sa = 0;
        for (let i = 0; i < cl.length; i++) { const [p0, p1] = cl[i], [q0, q1] = cl[(i + 1) % cl.length]; sa += p0 * q1 - q0 * p1; }
        if (Math.abs(sa) / 2 < 0.5 * J!.rib * J!.rib) continue;                 // no tiny clipped corners
        const loop = sa > 0 ? cl.slice().reverse() : cl;                      // clockwise, like the hole grid
        piece.holes.push(loop);
        const pp = at(o.u, o.y, col.seg);
        holes.push({ piece, u: o.u, y: o.y, d: R, violation: false, x: pp.x, z: pp.z, tone: R });
        area[face][1] += Math.abs(sa) / 2;
      }
    }
  };
  if (J?.grad) {
    // New 1: one hole size per facade, constant over the whole facade (N largest → S → E → W smallest), staggered
    // hex grid (offset rows, not columns or random; user 2026-12-07) with a fixed clear gap, so smaller holes = more holes. user 2026-12-07: Ø300 N … Ø100 W, 50 mm between circles
    const G = J.grad;
    holes = []; area = {};
    for (const piece of layout.pieces) {
      piece.holes = [];
      const face = piece.column.face, col = piece.column;
      area[face] ??= [0, 0];
      area[face][0] += polyArea(piece.outline);
      if (!s.showHoles) continue;
      const F = FACADE_OF[face] ?? 'N', [y0, y1] = layout.rows[piece.row], b = J.border, d = G.d[F], r = d / 2, P = d + G.gap;
      const U0 = col.u0 + b + r, U1 = col.u1 - b - r, Y0 = y0 + b + r, Y1 = y1 - b - r;
      if (U1 < U0 - 1e-9 || Y1 < Y0 - 1e-9) continue;
      // staggered (hex) grid centred on the panel: every other row shifted half a pitch (not columns, not random). user 2026-12-07
      const h = (P * Math.sqrt(3)) / 2, uc = (U0 + U1) / 2, nr = Math.floor((Y1 - Y0) / h + 1e-9), yb = (Y0 + Y1) / 2 - (nr * h) / 2;
      const nu = Math.ceil((U1 - U0) / P) + 1;
      for (let k = 0; k <= nr; k++) {
        const y = yb + k * h, off = k % 2 ? P / 2 : 0;
        for (let c = -nu; c <= nu; c++) {
          const u = uc + c * P + off;
          if (u < U0 - 1e-9 || u > U1 + 1e-9) continue;
          if (piece.trimmed && (!pointInPoly(u, y, piece.outline) || distToLoop(u, y, piece.outline) < r + b - 2e-3)) continue;
          const loop = circle(u, y, r, Math.max(16, Math.round(s.circleSegments * Math.sqrt(d / 0.3))));
          piece.holes.push(loop);
          const pp = at(u, y, col.seg);
          holes.push({ piece, u, y, d, violation: false, x: pp.x, z: pp.z, tone: d });
          area[face][1] += polyArea(loop);
        }
      }
    }
  } else if (J) {
    // solve the pitch for each facade's openness, then correct once for the borders / trimmed edges
    const target = (f: Facade, k = 1) => Math.min(0.95, (a.targetOpenness[f] / 100) * k);
    const pitch = {} as PerFacade<number>;
    // pattern size per facade (fixed or solved); the opening % is met with one knob q per facade:
    // q ≤ 1 scales each opening about its centre (rib = J.rib), q in 1..2 thins the rib from J.rib to 15 mm (openings at full size)
    const want = (f: Facade) => Math.min(0.95, (J.open?.[f] ?? a.targetOpenness[f]) / 100);
    const tMin = J.ribMin ?? Math.min(0.015, J.rib);   // New Design: ribMin = rib (50 mm floor, user 2026-12-07)
    const ribOf = (q: number) => (q <= 1 ? J.rib : J.rib - (Math.min(q, 2) - 1) * (J.rib - tMin));
    const field = (f: Facade, q: number) => jaaliOpenness(J.pattern, pitch[f], ribOf(q)) * Math.min(1, q) ** 2;
    const solveQ = (f: Facade, goal: number) => { let lo = 0.05, hi = 2; if (field(f, hi) <= goal) return hi; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (field(f, m) < goal) lo = m; else hi = m; } return hi; };
    const q = {} as PerFacade<number>, loss = {} as PerFacade<number>;     // loss: built / field openness (frames, trimmed edges)
    for (const f of FACADES) {
      pitch[f] = Math.min(J.pitchMax, J.pitch?.[f] ?? solveJaaliPitch(J.pattern, target(f), J.rib, J.pitchMin, J.pitchMax));
      loss[f] = 0.75; q[f] = solveQ(f, want(f) / loss[f]);
    }
    for (let pass = 0, passes = V ? 5 : 3; pass < passes; pass++) {
      const scale = {} as PerFacade<number>, rib = {} as PerFacade<number>;
      for (const f of FACADES) { scale[f] = Math.min(1, q[f]); rib[f] = ribOf(q[f]); }
      placeJaali(pitch, scale, rib);
      if (pass === passes - 1) break;
      const sums = facadeSums();
      let again = false;
      for (const f of FACADES) {
        const [pa, ha] = sums[f], now = pa > 0 ? ha / pa : 0;
        if (now > 0 && Math.abs(now - want(f)) > 0.005 && !(q[f] >= 2 && now < want(f))) {
          loss[f] = now / field(f, q[f]); q[f] = solveQ(f, want(f) / loss[f]); again = true;
        }
      }
      if (!again) break;
    }
  } else if (perFace) {
    const step = Math.max(0.001, a.dRound || 0.001);
    const fit = (f: Facade, d: number) => Math.max(step, Math.min(d, Math.floor(capOf[f] / step + 1e-9) * step));
    for (const f of FACADES) dFac[f] = fit(f, dFac[f]);
    if (a.autoSize && s.showHoles) {
      // solve d per facade for its required openness (open area ∝ d², trimmed edges drop holes → iterate)
      for (let it = 0; it < 5; it++) {
        place(dFac);
        const sums = facadeSums();
        for (const f of FACADES) {
          const [pa, ha] = sums[f];
          if (pa <= 0) continue;
          const now = (100 * ha) / pa;
          dFac[f] = Math.min(capOf[f], now > 0 ? dFac[f] * Math.sqrt(a.targetOpenness[f] / now) : dFac[f] * 1.5);
        }
      }
      for (const f of FACADES) dFac[f] = fit(f, Math.ceil(dFac[f] / step - 1e-6) * step);   // round up: meet the requirement
      place(dFac);
      const sums = facadeSums();                                                            // one more step where rounding fell short
      let bumped = false;
      for (const f of FACADES) {
        const [pa, ha] = sums[f];
        if (pa > 0 && (100 * ha) / pa < a.targetOpenness[f] && dFac[f] + step <= capOf[f] + 1e-9) { dFac[f] += step; bumped = true; }
      }
      if (bumped) place(dFac);
    } else place(dFac);
  } else place(dFac);

  // neighbour Δd via spatial hash in unrolled space
  const cell = 1.3;
  const grid = new Map<string, Hole[]>();
  const k = (u: number, y: number) => `${Math.floor(u / cell)}_${Math.floor(y / cell)}`;
  for (const h of holes) { const key = k(h.u, h.y); (grid.get(key) ?? grid.set(key, []).get(key)!).push(h); }
  let maxDelta = 0;
  for (const h of holes) {
    const ci = Math.floor(h.u / cell), cj = Math.floor(h.y / cell);
    let nearest: Hole | null = null, best = Infinity;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      for (const o of grid.get(`${ci + di}_${cj + dj}`) ?? []) {
        if (o === h || o.piece === h.piece) continue;            // neighbours across a panel joint
        const dd = Math.hypot(o.u - h.u, o.y - h.y);
        if (dd < best) { best = dd; nearest = o; }
      }
    }
    if (nearest && best < 1.5 * Math.max(h.d, nearest.d) + 0.3) {
      maxDelta = Math.max(maxDelta, Math.abs(h.tone - nearest.tone) / Math.max(h.tone, nearest.tone));
    }
  }

  const ds = holes.map((h) => h.d);
  const opennessPerFace: Record<string, number> = {};
  for (const [f, [pa, ha]] of Object.entries(area)) opennessPerFace[f] = +(100 * ha / (pa || 1)).toFixed(1);
  const sums = facadeSums();
  const facades = {} as PerFacade<FacadeStats>;
  for (const f of FACADES) {
    const fd = holes.filter((h) => FACADE_OF[h.piece.column.face] === f).map((h) => h.d);
    const lo = fd.length ? Math.min(...fd) : 0, hi = fd.length ? Math.max(...fd) : 0;
    const [pa, ha] = sums[f], openness = pa > 0 ? (100 * ha) / pa : 0;
    facades[f] = {
      d: hi - lo < 1e-6 ? +hi.toFixed(3) : [+lo.toFixed(3), +hi.toFixed(3)],
      holes: fd.length, panelArea: +pa.toFixed(1), openArea: +ha.toFixed(1), openness: +openness.toFixed(1),
      target: a.targetOpenness[f], ok: openness >= a.targetOpenness[f] - 0.5,
    };
  }
  return {
    holes,
    stats: {
      holes: holes.length,
      violations: holes.filter((h) => h.violation).length,
      maxNeighbourDelta: +maxDelta.toFixed(4),
      neighbourOk: maxDelta <= a.maxNeighbourDelta,
      opennessPerFace,
      dScale: +dScale.toFixed(3),
      dRange: ds.length ? [+Math.min(...ds).toFixed(3), +Math.max(...ds).toFixed(3)] : [0, 0],
      facades,
      constantPerFacade: FACADES.every((f) => typeof facades[f].d === 'number'),
    },
  };
}
