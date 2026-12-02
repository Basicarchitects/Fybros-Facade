import type { ApertureField, ApertureShape, BuildingConfig, Vec2 } from '../model/config';
import { evalPerimeter } from './perimeter';
import { distToLoop, pointInPoly, type PanelPiece, type SkinLayout } from './skin';

export interface Hole { piece: PanelPiece; u: number; y: number; d: number; violation: boolean; x: number; z: number; /** d relative to its cell (halftone tone) */ tone: number }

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

function polyArea(p: Vec2[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const [a, b] = p[i], [c, d] = p[(i + 1) % p.length]; s += a * d - c * b; }
  return Math.abs(s) / 2;
}

/** Fills piece.holes for every panel piece; returns the hole list + acceptance stats. */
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
  // per-face grids: size each hole relative to its cell, so the open-area tone stays continuous
  // where the grid density changes (N/S coarse grid → corner/E/W fine grid): halftone, not a step
  const nsCol = layout.columns.find((c) => c.face === 'right');
  const refCell = nsAcross > 0 && nsCol ? (nsCol.u1 - nsCol.u0) / nsAcross : 0;
  const holes: Hole[] = [];
  const area: Record<string, [number, number]> = {};

  for (const piece of layout.pieces) {
    piece.holes = [];
    const col = piece.column;
    const [y0, y1] = layout.rows[piece.row];
    const W = col.u1 - col.u0, H = y1 - y0;
    const face = col.face;
    area[face] ??= [0, 0];
    area[face][0] += polyArea(piece.outline);
    if (!s.showHoles) continue;

    // grid: measured per-face types (baseline) or field-driven density (graded).
    // Grid is computed on the full panel so trimmed pieces stay aligned with their neighbours.
    let kc: number, kr: number, dFixed = 0, edgeKeep: number;
    if (!a.graded) {
      const ht = s.holes[s.faces[col.faceIndex].holeType];
      kc = ht.cols; kr = Math.max(1, Math.round(H / ht.pitch)); dFixed = ht.d;
      edgeKeep = Math.min(a.minLigament, (Math.min(W / kc, H / kr) - ht.d) / 2) - 1e-6;
    } else if (a.layout === 'uniform') {
      // same grid on every panel → continuous halftone; only the diameter follows the field
      kc = kcOf(face);
      kr = Math.max(1, Math.floor((H / (W / kc)) * (a.rowDensity ?? 1) + 0.15));
      edgeKeep = a.minLigament;
    } else {
      // pitch from the largest hole the field asks for anywhere on this panel
      const dPanel = Math.max(...[[col.u0, y0], [col.u1, y0], [col.u0, y1], [col.u1, y1], [(col.u0 + col.u1) / 2, (y0 + y1) / 2]]
        .map(([u, y]) => dOf(at(u, y, col.seg).t)));
      const pitch = Math.max(dPanel / a.fill, dPanel + 2 * a.minLigament);
      kc = Math.max(1, Math.floor(W / pitch)); kr = Math.max(1, Math.floor(H / pitch));   // floor: cells never smaller than the pitch
      edgeKeep = a.minLigament;
    }
    const cw = W / kc, ch = H / kr;
    for (let i = 0; i < kc; i++) {
      for (let j = 0; j < kr; j++) {
        const u = col.u0 + (i + 0.5) * cw, y = y0 + (j + 0.5) * ch;
        const p = at(u, y, col.seg);
        let d = a.graded ? dOf(p.t) * (refCell > 0 ? Math.min(cw, ch) / refCell : 1) : dFixed;
        let violation = false;
        if (a.graded) {
          const dAllowed = Math.min(cw, ch) - 2 * a.minLigament;     // ligament to cell edge on both sides
          // per-face grids: a hole larger than its cell is capped (ligament kept) – intended, not a violation
          if (d > dAllowed) { violation = nsAcross <= 0; d = Math.max(0.01, dAllowed); }
        }
        const r = d / 2;
        // trimmed pieces: drop holes that would cut the trim edge or leave a sliver < ligament
        if (piece.trimmed && (!pointInPoly(u, y, piece.outline) || distToLoop(u, y, piece.outline) < r + edgeKeep)) continue;
        const loop = aperture(a.graded ? a.shape : undefined, u, y, d, s.circleSegments, layout.columns.indexOf(col) * kc + i + j + piece.row * kr);
        piece.holes.push(loop);
        holes.push({ piece, u, y, d, violation, x: p.x, z: p.z, tone: refCell > 0 ? d / Math.min(cw, ch) : d });
        area[face][1] += polyArea(loop);
      }
    }
  }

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
    },
  };
}
