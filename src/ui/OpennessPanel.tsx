import { useMemo, useState, type ReactNode } from 'react';
import type { BuildResult } from '../geometry/buildBuilding';
import { FACES, OPT, faceStudy, passes, recommend, sweep, type Face, type FaceSweep, type Objective } from '../model/openness';
import { sunStore, useSun } from './SunStudy';

const NAME: Record<Face, string> = { N: 'North', S: 'South', E: 'East', W: 'West' };
const COL: Record<Face, string> = { N: '#4a9bf0', S: '#1fc39e', E: '#e0a21a', W: '#f07a3c' };
const DEFAULT_OBJ: Record<Face, Objective> = { N: 'daylight', S: 'energy', E: 'energy', W: 'energy' };
const pc = (v: number, d = 0) => `${(v * 100).toFixed(d)}%`;

/** required % to hand the aperture solver: it rounds hole sizes UP to the 25 mm tool step,
 *  so a target at the edge of the glare-free range is set back far enough that the built size stays inside */
function solverTarget(s: FaceSweep, rec: number) {
  const hi = (s.hi ?? 0) * 100;
  return Math.max(0, Math.floor((hi - rec < 1.5 ? Math.min(rec, hi) - 1.5 : rec - 0.5) * 2) / 2);
}

function Chart({ s, f, built, rec }: { s: FaceSweep; f: Face; built: number; rec: number }) {
  const [hov, setHov] = useState<number | null>(null);
  const W = 260, H = 96, l = 26, r = 6, t = 6, b = 16, x1 = 0.7, iw = W - l - r, ih = H - t - b;
  const X = (P: number) => l + P / x1 * iw, Y = (v: number) => t + ih - v * ih;
  const line = (k: 'sda' | 'ase' | 'over') => s.rows.map((q, i) => `${i ? 'L' : 'M'}${X(q.P).toFixed(1)},${Y(q[k]).toFixed(1)}`).join('');
  const q = hov == null ? null : s.rows.reduce((a, z) => (Math.abs(z.P - hov) < Math.abs(a.P - hov) ? z : a));
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}
        onPointerMove={(e) => { const rc = e.currentTarget.getBoundingClientRect(); setHov(Math.max(0.02, Math.min(x1, ((e.clientX - rc.left) * W / rc.width - l) / iw * x1))); }}
        onPointerLeave={() => setHov(null)}>
        {s.lo != null && s.hi != null && <rect x={X(s.lo)} y={t} width={X(s.hi) - X(s.lo)} height={ih} fill="rgba(255,255,255,0.09)" />}
        {[0, 0.5, 1].map((v) => <g key={v}><line x1={l} x2={W - r} y1={Y(v)} y2={Y(v)} stroke="#3a3a42" />
          <text x={l - 4} y={Y(v) + 3} fontSize={8} textAnchor="end" fill="#8d8d96">{v * 100}%</text></g>)}
        <line x1={l} x2={W - r} y1={Y(OPT.SDA_MIN)} y2={Y(OPT.SDA_MIN)} stroke="#9cc3ff" strokeDasharray="1 3" />
        <line x1={l} x2={W - r} y1={Y(OPT.ASE_MAX)} y2={Y(OPT.ASE_MAX)} stroke="#ff9f5a" strokeDasharray="1 3" />
        <path d={line('sda')} fill="none" stroke="#9cc3ff" strokeWidth={1.8} />
        <path d={line('ase')} fill="none" stroke="#ff9f5a" strokeWidth={1.6} strokeDasharray="5 3" />
        <path d={line('over')} fill="none" stroke="#d7c6ff" strokeWidth={1.6} strokeDasharray="2 2" />
        <line x1={X(rec / 100)} x2={X(rec / 100)} y1={t} y2={t + ih} stroke="#fff" strokeDasharray="3 2" opacity={0.7} />
        <line x1={X(built)} x2={X(built)} y1={t} y2={t + ih} stroke={COL[f]} strokeWidth={2} />
        {[0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7].map((v) => <text key={v} x={X(v)} y={H - 4} fontSize={8} textAnchor="middle" fill="#8d8d96">{Math.round(v * 100)}</text>)}
        {q && <line x1={X(q.P)} x2={X(q.P)} y1={t} y2={t + ih} stroke="#fff" opacity={0.35} />}
      </svg>
      <div className="wt-dim" style={{ fontSize: 10.5, minHeight: 14, fontVariantNumeric: 'tabular-nums' }}>
        {q ? `${pc(q.P, 1)} (Ø${Math.round(q.d * 1000)}) · sDA ${pc(q.sda)} · ASE ${pc(q.ase)} · over-lit ${pc(q.over)} · ${q.total.toFixed(1)} kWh/m²·yr ${passes(q) ? '✓' : '✗'}`
          : 'hover the chart to read values at any openness'}
      </div>
    </div>
  );
}

const KEY: { el: ReactNode; label: string }[] = [
  { el: <line x1={0} x2={22} y1={5} y2={5} stroke="#9cc3ff" strokeWidth={1.8} />, label: 'sDA – share of floor with enough daylight (higher = better)' },
  { el: <line x1={0} x2={22} y1={5} y2={5} stroke="#ff9f5a" strokeWidth={1.6} strokeDasharray="5 3" />, label: 'ASE – share of floor hit by too much direct sun / glare (lower = better)' },
  { el: <line x1={0} x2={22} y1={5} y2={5} stroke="#d7c6ff" strokeWidth={1.6} strokeDasharray="2 2" />, label: 'Over-lit – share of floor that is too bright (lower = better)' },
  { el: <><line x1={0} x2={22} y1={3} y2={3} stroke="#9cc3ff" strokeDasharray="1 3" /><line x1={0} x2={22} y1={8} y2={8} stroke="#ff9f5a" strokeDasharray="1 3" /></>, label: `Dotted limits – sDA must be above ${pc(OPT.SDA_MIN)} (blue), ASE below ${pc(OPT.ASE_MAX)} (orange)` },
  { el: <rect x={0} y={0} width={22} height={10} fill="rgba(255,255,255,0.18)" />, label: 'Shaded band – openness range that meets both limits (glare-free)' },
  { el: <line x1={11} x2={11} y1={0} y2={10} stroke="#fff" strokeDasharray="3 2" opacity={0.7} />, label: 'White dashed – recommended openness' },
];

function Legend() {
  const items = [...KEY, { el: <line x1={11} x2={11} y1={0} y2={10} stroke="#bbb" strokeWidth={2} />, label: 'Solid upright line (facade colour) – openness currently built' }];
  return (
    <div style={{ fontSize: 10, color: '#a5a5ae', margin: '2px 0 6px', lineHeight: 1.35 }}>
      <div style={{ marginBottom: 2 }}>X axis: facade openness % · Y axis: % of floor area</div>
      {items.map((k, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <svg width={22} height={10} style={{ flex: 'none' }}>{k.el}</svg><span>{k.label}</span>
        </div>
      ))}
    </div>
  );
}

const list = (a: string[]) => a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0];

export function OpennessPanel({ built, apply }: { built: BuildResult; apply: (v: Record<string, unknown>) => void }) {
  const [open, setOpen] = useState(false);
  const [obj, setObj] = useState<Record<Face, Objective>>(DEFAULT_OBJ);
  const sunOn = useSun('on');
  const sw = useMemo(() => Object.fromEntries(FACES.map((f) => [f, sweep(f)])) as Record<Face, FaceSweep>, []);
  if (!open || sunOn) return <button className="wt-toggle open-toggle" onClick={() => { sunStore.set({ on: false, playing: false }); setOpen(true); }}>◐ Openness study</button>;

  const fac = built.stats.apertures.facades;
  const rows = FACES.map((f) => {
    const x = fac[f], d = typeof x.d === 'number' ? x.d : (x.d[0] + x.d[1]) / 2;
    const P = x.openness / 100, now = faceStudy(f, P, d), s = sw[f], rec = recommend(s, obj[f]);
    return { f, x, d, P, now, s, rec, ok: passes(now) };
  });
  const allOk = rows.every((r) => r.ok);
  const doApply = () => apply({
    graded: true, sizing: 'perFace', autoSize: true,
    ...Object.fromEntries(rows.map((r) => [`req${r.f}`, solverTarget(r.s, r.rec)])),
  });

  return (
    <div className="wt openness">
      <div className="wt-row wt-head" style={{ justifyContent: 'space-between' }}>
        <b>◐ Openness study · Chennai typical year</b>
        <button onClick={() => setOpen(false)} title="close">✕</button>
      </div>
      <div className="wt-dim" style={{ fontSize: 11.5, lineHeight: 1.45 }}>
        4.5 m office zone behind each facade, office hours. <b style={{ color: '#ddd' }}>Glare-free</b> = daylight sDA 300 lux/50% ≥ 55% of the zone,
        direct sun ASE 1000 lux/250 h ≤ 10%, and over-lit (&gt;3000 lux for ≥10% of hours) ≤ 10%. Energy (lighting + cooling at COP 3.2) is
        information only: HVAC covers it.
      </div>
      <table className="sun-tab" style={{ margin: '8px 0' }}>
        <thead><tr><th>Facade</th><th>Glare-free</th><th>Built (live)</th><th>sDA</th><th>ASE</th><th>Over-lit</th><th>kWh/m²·yr</th><th /></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.f}>
            <td><span style={{ color: COL[r.f] }}>■</span> {NAME[r.f]}</td>
            <td>{r.s.lo != null && r.s.hi != null ? `${pc(r.s.lo, 1)}–${pc(r.s.hi, 1)}` : 'none'}</td>
            <td>{r.x.openness.toFixed(1)}% · Ø{Math.round(r.d * 1000)}</td>
            <td>{pc(r.now.sda)}</td><td>{pc(r.now.ase)}</td><td>{pc(r.now.over)}</td><td>{r.now.total.toFixed(1)}</td>
            <td className={r.ok ? 'ok' : 'bad'}>{r.ok ? '✓' : '✗'}</td>
          </tr>))}
        </tbody>
      </table>
      <Legend />
      <div className="open-grid">
        {rows.map((r) => (
          <div key={r.f} className="open-card">
            <div className="wt-row" style={{ justifyContent: 'space-between', margin: '0 0 4px' }}>
              <b style={{ color: COL[r.f] }}>{NAME[r.f]}</b>
              <span className="seg">
                <button className={obj[r.f] === 'daylight' ? 'sel' : ''} onClick={() => setObj({ ...obj, [r.f]: 'daylight' })} title="largest openness that stays glare-free">Max daylight</button>
                <button className={obj[r.f] === 'energy' ? 'sel' : ''} onClick={() => setObj({ ...obj, [r.f]: 'energy' })} title="lowest lighting + cooling energy inside the glare-free range">Min energy</button>
              </span>
            </div>
            <Chart s={r.s} f={r.f} built={r.P} rec={r.rec} />
            <div style={{ fontSize: 11 }}>
              Recommended <b>{r.rec}%</b> (Ø{Math.round(Math.sqrt(r.rec / 100 * OPT.CELL * 4 / Math.PI) * 1000)})
              <span className="wt-dim">{obj[r.f] === 'daylight' ? ` · limited by ${r.s.limit}` : ` · ${r.s.energyBest.total.toFixed(1)} kWh/m²·yr`}</span>
            </div>
          </div>))}
      </div>
      <div className="wt-row" style={{ justifyContent: 'space-between' }}>
        <span>{allOk ? <span className="ok-txt">✓ All four facades glare-free as built</span> : <>
          {rows.some((r) => r.ok) && <span className="ok-txt">✓ {list(rows.filter((r) => r.ok).map((r) => NAME[r.f]))} facades within the glare-free range</span>}
          {' '}<span className="bad-txt">✗ {list(rows.filter((r) => !r.ok).map((r) => NAME[r.f]))} outside</span></>}</span>
        <button className="primary" onClick={doApply} title="sets the per-facade required % (aperture solver rounds sizes up to 25 mm)">Apply recommended to model</button>
      </div>
    </div>
  );
}
