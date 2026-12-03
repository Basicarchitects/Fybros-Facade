import type { FaceId, FaceSpec, Profile, RoundedRect, Vec2 } from '../model/config';

/**
 * Unrolled facade coordinates.
 * u = arc length along the skin outline, starting at the front-left tangent point and running
 *     front → front-right corner → right → back → left → front-left corner.
 * Outward normal angle θ (plan, x/z): n = (cosθ, sinθ). Travel direction t = (sinθ, -cosθ).
 */

export interface PerimSeg {
  face: FaceId;
  kind: 'line' | 'arc';
  u0: number;
  len: number;
  // line
  p0?: Vec2; dir?: Vec2; normal?: Vec2;
  // arc
  center?: Vec2; theta0?: number; radius?: number;
}

export interface Perimeter {
  segs: PerimSeg[];
  length: number;
}

export interface PerimPoint { x: number; z: number; nx: number; nz: number; seg: PerimSeg }

const H = Math.PI / 2;

export function cornerRadii(r: RoundedRect['r']): [number, number, number, number] {
  return typeof r === 'number' ? [r, r, r, r] : r;
}

/** Perimeter of a rounded rectangle in the convention above. Corner order FL, FR, BR, BL. */
export function buildPerimeter(o: RoundedRect, faceIds?: FaceId[]): Perimeter {
  const [rFL, rFR, rBR, rBL] = cornerRadii(o.r);
  const ids: FaceId[] = faceIds ?? ['front', 'cornerFR', 'right', 'cornerBR', 'back', 'cornerBL', 'left', 'cornerFL'];
  const segs: PerimSeg[] = [];
  let u = 0;
  const line = (face: FaceId, p0: Vec2, p1: Vec2, normal: Vec2) => {
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    segs.push({ face, kind: 'line', u0: u, len, p0, dir: [(p1[0] - p0[0]) / (len || 1), (p1[1] - p0[1]) / (len || 1)], normal });
    u += len;
  };
  const arc = (face: FaceId, center: Vec2, theta0: number, radius: number) => {
    const len = radius * H;
    if (len > 0) segs.push({ face, kind: 'arc', u0: u, len, center, theta0, radius });
    u += len;
  };
  line(ids[0], [o.x0 + rFL, o.z1], [o.x1 - rFR, o.z1], [0, 1]);
  arc(ids[1], [o.x1 - rFR, o.z1 - rFR], H, rFR);
  line(ids[2], [o.x1, o.z1 - rFR], [o.x1, o.z0 + rBR], [1, 0]);
  arc(ids[3], [o.x1 - rBR, o.z0 + rBR], 0, rBR);
  line(ids[4], [o.x1 - rBR, o.z0], [o.x0 + rBL, o.z0], [0, -1]);
  arc(ids[5], [o.x0 + rBL, o.z0 + rBL], -H, rBL);
  line(ids[6], [o.x0, o.z0 + rBL], [o.x0, o.z1 - rFL], [-1, 0]);
  arc(ids[7], [o.x0 + rFL, o.z1 - rFL], Math.PI, rFL);
  return { segs, length: u };
}

export function segAt(per: Perimeter, u: number): PerimSeg {
  const L = per.length;
  const uu = ((u % L) + L) % L;
  for (const s of per.segs) if (uu <= s.u0 + s.len + 1e-9) return s;
  return per.segs[per.segs.length - 1];
}

/** Plan point + outward normal at u. `hint` pins evaluation to a segment (avoids ambiguity at joins). */
export function evalPerimeter(per: Perimeter, u: number, hint?: PerimSeg): PerimPoint {
  if (!hint) u = ((u % per.length) + per.length) % per.length;           // wrap (zones may start before u = 0)
  const s = hint ?? segAt(per, u);
  const t = u - s.u0;
  if (s.kind === 'line') {
    return { x: s.p0![0] + s.dir![0] * t, z: s.p0![1] + s.dir![1] * t, nx: s.normal![0], nz: s.normal![1], seg: s };
  }
  const th = s.theta0! - t / s.radius!;
  const nx = Math.cos(th), nz = Math.sin(th);
  return { x: s.center![0] + s.radius! * nx, z: s.center![1] + s.radius! * nz, nx, nz, seg: s };
}

/** Closed plan polyline of a rounded rect (for slabs, glass lines, extrusions). */
export function roundedRectPoints(o: RoundedRect, arcSteps = 12): Vec2[] {
  const per = buildPerimeter(o);
  const pts: Vec2[] = [];
  for (const s of per.segs) {
    const n = s.kind === 'arc' ? arcSteps : 1;
    for (let i = 0; i < n; i++) {
      const p = evalPerimeter(per, s.u0 + (s.len * i) / n, s);
      pts.push([p.x, p.z]);
    }
  }
  return pts;
}

/* ---------------------------------- panels --------------------------------- */

export interface PanelColumn {
  face: FaceId;
  faceIndex: number;      // index into config faces
  col: number;            // column index on that face
  u0: number;
  u1: number;
  seg: PerimSeg;
}

/**
 * Panel columns. Flat faces: panels flush with both tangent points, joints between.
 * Corners: joints at both ends and between (the joint at a tangent point sits on the arc).
 */
export function panelColumns(per: Perimeter, faces: FaceSpec[], joint: number): PanelColumn[] {
  const out: PanelColumn[] = [];
  per.segs.forEach((s, fi) => {
    const f = faces[fi];
    const n = f.cols;
    if (s.kind === 'line') {
      const w = (s.len - (n - 1) * joint) / n;
      for (let i = 0; i < n; i++) {
        const a = s.u0 + i * (w + joint);
        out.push({ face: f.id, faceIndex: fi, col: i, u0: a, u1: a + w, seg: s });
      }
    } else {
      const w = (s.len - (n + 1) * joint) / n;
      for (let i = 0; i < n; i++) {
        const a = s.u0 + joint + i * (w + joint);
        out.push({ face: f.id, faceIndex: fi, col: i, u0: a, u1: a + w, seg: s });
      }
    }
  });
  return out;
}

/* --------------------------------- profiles -------------------------------- */

/** Make u strictly increasing (vertical steps become 0.1 mm ramps) so a profile is a function y(u). */
export function normaliseProfile(p: Profile): Profile {
  const out: Profile = [];
  for (const [u, y] of p) {
    const prev = out[out.length - 1];
    out.push(prev && u <= prev[0] ? [prev[0] + 1e-4, y] : [u, y]);
  }
  return out;
}

export function sampleProfile(p: Profile, u: number): number {
  if (u <= p[0][0]) return p[0][1];
  for (let i = 1; i < p.length; i++) {
    if (u <= p[i][0]) {
      const [u0, y0] = p[i - 1], [u1, y1] = p[i];
      return y0 + ((y1 - y0) * (u - u0)) / (u1 - u0);
    }
  }
  return p[p.length - 1][1];
}

/** Profile vertices strictly inside (a,b). */
export function profileBreaks(p: Profile, a: number, b: number): number[] {
  return p.filter(([u]) => u > a + 1e-9 && u < b - 1e-9).map(([u]) => u);
}

/**
 * Fillet every corner of a profile polyline (u, y) with radius r (limited per corner to half the
 * shorter adjacent edge). Vertical steps are allowed in the input; the arcs stay monotonic in u.
 */
export function filletProfile(p: Profile, r: number, step = 0.05): Profile {
  if (r <= 0 || p.length < 3) return p;
  const out: Profile = [p[0]];
  // shortened neighbour lengths so consecutive fillets never overlap
  for (let i = 1; i < p.length - 1; i++) {
    const P = p[i], A = p[i - 1], B = p[i + 1];
    const a: Vec2 = [A[0] - P[0], A[1] - P[1]], b: Vec2 = [B[0] - P[0], B[1] - P[1]];
    const la = Math.hypot(a[0], a[1]), lb = Math.hypot(b[0], b[1]);
    if (la < 1e-6 || lb < 1e-6) { out.push(P); continue; }
    const da: Vec2 = [a[0] / la, a[1] / la], db: Vec2 = [b[0] / lb, b[1] / lb];
    const cos = Math.max(-1, Math.min(1, da[0] * db[0] + da[1] * db[1]));
    const ang = Math.acos(cos);                          // interior angle between the two edges
    if (ang > Math.PI - 1e-3) { out.push(P); continue; } // collinear
    const half = ang / 2;
    let t = r / Math.tan(half);
    t = Math.min(t, la / 2, lb / 2);
    const rr = t * Math.tan(half);
    const T1: Vec2 = [P[0] + da[0] * t, P[1] + da[1] * t], T2: Vec2 = [P[0] + db[0] * t, P[1] + db[1] * t];
    const bis: Vec2 = [da[0] + db[0], da[1] + db[1]], lbis = Math.hypot(bis[0], bis[1]);
    const dc = rr / Math.sin(half);
    const C: Vec2 = [P[0] + (bis[0] / lbis) * dc, P[1] + (bis[1] / lbis) * dc];
    const a0 = Math.atan2(T1[1] - C[1], T1[0] - C[0]), a1 = Math.atan2(T2[1] - C[1], T2[0] - C[0]);
    let d = a1 - a0;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const n = Math.max(4, Math.ceil((Math.abs(d) * rr) / step));
    for (let k = 0; k <= n; k++) { const q = a0 + (d * k) / n; out.push([C[0] + rr * Math.cos(q), C[1] + rr * Math.sin(q)]); }
  }
  out.push(p[p.length - 1]);
  return out;
}
