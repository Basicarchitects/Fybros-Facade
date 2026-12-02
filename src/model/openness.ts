// Per-facade openness study (Chennai typical year). Same physics as docs/analysis/model.js (tab 03):
// one 4.5 m perimeter zone behind each facade, swept over skin openness P.
//   daylight  sDA 300 lux / 50 %      ≥ 55 % of the zone            (LEED v4 / IGBC)
//   sun glare ASE 1000 lux / 250 h    ≤ 10 % of the zone            (direct sun on desks)
//   over-lit  > 3000 lux for ≥ 10 % of office hours  ≤ 10 % of zone (diffuse glare, UDI-exceeded)
//   energy    lighting (dimmed to 500 lux) + (solar + lighting heat) / COP   — information when HVAC covers it
// Indicative design-stage model; confirm in Ladybug/Honeybee with the Chennai EPW before design freeze.
export type Face = 'N' | 'S' | 'E' | 'W';
export const FACES: Face[] = ['N', 'S', 'E', 'W'];

const LAT = 13.08, LON = 80.27, D2R = Math.PI / 180;
// plate (glass line) local: X south→north 0..PX, Z west→east 0..PZ
const PX = 9.435, PZ = 25.915, H = 3.35, CAV = 0.6, PANEL_T = 0.05, SHGC = 0.5;
const CLIM = [[0.68, 110], [0.80, 105], [0.80, 110], [0.78, 120], [0.72, 135], [0.60, 150], [0.57, 155], [0.59, 150], [0.62, 145], [0.52, 140], [0.45, 130], [0.50, 115]];
const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const NORMAL: Record<Face, [number, number]> = { N: [1, 0], S: [-1, 0], E: [0, 1], W: [0, -1] };
const FLEN: Record<Face, number> = { N: PZ, S: PZ, E: PX, W: PX };

export const OPT = {
  TAU: 0.62, ZD: 4.5, WP: 0.75, LPD: 7.5, COP: 3.2, TARGET: 500, RHO: 0.5, MF: 0.85, KB: 95, KD: 120, GROUND: 0.2,
  CELL: 1.19 * 1.22, OCC: [8, 18] as const,
  SDA_LUX: 300, SDA_MIN: 0.55, ASE_LUX: 1000, ASE_H: 250, ASE_MAX: 0.10, OVER_LUX: 3000, OVER_T: 0.10, OVER_MAX: 0.10,
};

function sun(month: number, day: number, hour: number) {
  const n = DAYS.slice(0, month).reduce((a, b) => a + b, 0) + day;
  const B = 2 * Math.PI * (n - 81) / 364;
  const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const dec = 23.45 * Math.sin(2 * Math.PI * (284 + n) / 365) * D2R;
  const w = 15 * (hour + (4 * (LON - 82.5) + eot) / 60 - 12) * D2R, p = LAT * D2R;
  const alt = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(w));
  const az = Math.atan2(Math.sin(w), Math.cos(w) * Math.sin(p) - Math.tan(dec) * Math.cos(p)) + Math.PI;
  return { x: Math.cos(alt) * Math.cos(az), z: Math.cos(alt) * Math.sin(az), y: Math.sin(alt) };
}
function irr(month: number, y: number) {
  if (y <= 0.02) return { dni: 0, dhi: 0 };
  const k = CLIM[month][0];
  return { dni: 1080 * Math.exp(-0.19 / y) * k, dhi: CLIM[month][1] * Math.sqrt(y) * (1.25 - k) * 1.6 };
}
const angleFactor = (cosInc: number, d: number) => {
  const tan = Math.sqrt(Math.max(0, 1 - cosInc * cosInc)) / Math.max(cosInc, 1e-3);
  return Math.max(0, 1 - PANEL_T * tan / d);
};
/** circular hole on the 1.19 × 1.22 m grid that gives openness P */
export const holeD = (P: number) => Math.sqrt(P * OPT.CELL * 4 / Math.PI);

export interface FaceResult { P: number; d: number; sda: number; ase: number; over: number; light: number; cool: number; total: number; peak: number }

export function faceStudy(face: Face, P: number, dHole = holeD(P)): FaceResult {
  const n = NORMAL[face], len = FLEN[face], Aw = len * H, Az = len * OPT.ZD;
  const pts: number[] = []; for (let x = 0.125; x < OPT.ZD; x += 0.25) pts.push(x);
  const okH = new Float32Array(pts.length), sunH = new Float32Array(pts.length), hiH = new Float32Array(pts.length);
  const top = H - OPT.WP, Atot = 2 * Az + 2 * OPT.ZD * H + len * H;
  let occ = 0, light = 0, solar = 0, peak = 0;
  for (let m = 0; m < 12; m++) for (const day of [8, 22]) for (let h = 5.5; h < 19; h += 0.5) {
    const s = sun(m, day, h + 0.25); if (s.y <= 0.02) continue;
    const sc = DAYS[m] / 2 * 0.5, r = irr(m, s.y), ghi = r.dni * s.y + r.dhi;
    const cn = s.x * n[0] + s.z * n[1];
    const EvD = r.dhi * 0.5 + ghi * OPT.GROUND * 0.5;
    let beamW = 0, reach = 0, af = 0;
    if (cn > 1e-3) { const tp = s.y / cn; af = angleFactor(cn, dHole); beamW = r.dni * cn * P * af * Math.max(0, 1 - CAV * tp / H); reach = Math.max(0, H / tp - CAV); }
    const qs = (beamW + EvD * P) * SHGC * Aw / 1000;
    solar += qs * sc; peak = Math.max(peak, qs * 1000 / Az);
    if (h + 0.25 < OPT.OCC[0] || h + 0.25 >= OPT.OCC[1]) continue;
    occ += sc;
    const exitL = EvD * OPT.KD * P * OPT.TAU + beamW * OPT.KB * OPT.TAU * 0.15;
    const irc = exitL * Aw * OPT.RHO / (Atot * (1 - OPT.RHO));
    const sunLux = r.dni * cn * OPT.KB * OPT.TAU;
    let def = 0;
    pts.forEach((x, i) => {
      const E = (exitL * 0.5 * (1 - x / Math.sqrt(x * x + top * top)) + irc) * OPT.MF;
      if (E >= OPT.SDA_LUX) okH[i] += sc;
      if (E > OPT.OVER_LUX) hiH[i] += sc;
      if (beamW > 0 && x <= reach && sunLux >= OPT.ASE_LUX) sunH[i] += sc * P * af;
      def += Math.max(0, 1 - E / OPT.TARGET);
    });
    light += OPT.LPD * Az * (def / pts.length) * sc / 1000;
  }
  let sda = 0, ase = 0, over = 0;
  pts.forEach((_, i) => { if (okH[i] >= 0.5 * occ) sda++; if (sunH[i] >= OPT.ASE_H) ase++; if (hiH[i] >= OPT.OVER_T * occ) over++; });
  const k = pts.length, lightA = light / Az, coolA = (solar + light) / OPT.COP / Az;
  return { P, d: dHole, sda: sda / k, ase: ase / k, over: over / k, light: lightA, cool: coolA, total: lightA + coolA, peak };
}

export const passes = (r: FaceResult) => r.sda >= OPT.SDA_MIN && r.ase <= OPT.ASE_MAX && r.over <= OPT.OVER_MAX;

export type Objective = 'daylight' | 'energy';
export interface FaceSweep {
  face: Face; rows: FaceResult[];
  lo: number | null; hi: number | null;          // glare-free range (passes all three daylight tests)
  energyBest: FaceResult; maxDaylight: FaceResult;
  limit: string;                                   // what stops the facade opening further
}
const cache = new Map<Face, FaceSweep>();
export function sweep(face: Face): FaceSweep {
  const hit = cache.get(face); if (hit) return hit;
  const rows: FaceResult[] = []; for (let P = 0.02; P <= 0.70001; P += 0.005) rows.push(faceStudy(face, P));
  const ok = rows.filter(passes);
  const lo = ok.length ? ok[0].P : null, hi = ok.length ? ok[ok.length - 1].P : null;
  const energyBest = (ok.length ? ok : rows).reduce((a, b) => (b.total < a.total ? b : a));
  const maxDaylight = ok.length ? ok[ok.length - 1] : rows[0];
  const next = rows.find((r) => r.P > maxDaylight.P + 1e-9);
  const limit = !next ? 'grid limit' : next.ase > OPT.ASE_MAX ? 'direct sun (ASE)' : next.over > OPT.OVER_MAX ? 'over-lit glare (>3000 lux)' : 'daylight';
  const res = { face, rows, lo, hi, energyBest, maxDaylight, limit };
  cache.set(face, res);
  return res;
}
/** recommended openness (%) for an objective, rounded to 0.5 */
export const recommend = (s: FaceSweep, o: Objective) => Math.round((o === 'daylight' ? s.maxDaylight.P : s.energyBest.P) * 200) / 2;
