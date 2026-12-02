import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { BuildingConfig } from '../model/config';
import type { BuildResult } from '../geometry/buildBuilding';
import { H0, H1, buildHeatInputs, type HeatResult } from '../model/heatEngine';
import { DAYS, MONTHS, SITE, airTemp, dni, feelsLike, sunAt } from '../model/solar';

export interface SunSettings {
  on: boolean; month: number; day: number; hour: number;
  facade: boolean; heat: 'off' | 'now' | 'day'; level: number; cut: boolean;
  playing: boolean; speed: number;              // speed: clock hours per real second
}
export const defaultSun: SunSettings = { on: false, month: 4, day: 15, hour: 16, facade: false, heat: 'now', level: 1, cut: true, playing: false, speed: 1 };

export interface SunStats { nowOn: number; nowOff: number; dayOn: number | null; dayOff: number | null; vmax: number; unit: string; busy: string }

/* ------------------------------------------------------------------ store (outside React: the clock never re-renders the app) */
type L = () => void;
let S: SunSettings = defaultSun;
let ST: SunStats | null = null;
const subs = new Set<L>();
export const sunStore = {
  get: () => S,
  stats: () => ST,
  set(p: Partial<SunSettings>) { S = { ...S, ...p }; subs.forEach((l) => l()); },
  setStats(s: SunStats) { ST = s; subs.forEach((l) => l()); },
  subscribe(l: L) { subs.add(l); return () => { subs.delete(l); }; },
};
/** subscribe to one primitive field (re-renders only when it changes) */
export function useSun<K extends keyof SunSettings>(k: K): SunSettings[K] {
  return useSyncExternalStore(sunStore.subscribe, () => S[k]);
}
const useSunAll = () => useSyncExternalStore(sunStore.subscribe, () => S);
const useStats = () => useSyncExternalStore(sunStore.subscribe, () => ST);

const fmtH = (h: number) => { const t = Math.round(h * 60); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

/* ------------------------------------------------------------------ colour ramp */
const STOPS: [number, number, number][] = [[255, 238, 150], [255, 176, 60], [236, 86, 32], [168, 18, 38]];
const LUT = (() => { const t = new Uint8Array(256 * 3); for (let i = 0; i < 256; i++) {
  const x = i / 255 * (STOPS.length - 1), k = Math.min(STOPS.length - 2, Math.floor(x)), f = x - k, a = STOPS[k], b = STOPS[k + 1];
  for (let c = 0; c < 3; c++) t[i * 3 + c] = Math.round(a[c] + (b[c] - a[c]) * f); } return t; })();
const rampCSS = `linear-gradient(90deg, ${STOPS.map((c, i) => `rgb(${c.join(',')}) ${Math.round(i / (STOPS.length - 1) * 100)}%`).join(', ')})`;

/* ------------------------------------------------------------------ panel (HTML) */
export function SunPanel({ onOpen }: { onOpen: () => void }) {
  const s = useSunAll(), st = useStats();
  const set = sunStore.set;
  if (!s.on) return <button className="wt-toggle sun-toggle" onClick={onOpen}>☀ Sun study</button>;
  const sun = sunAt(s.month, s.day, s.hour), alt = sun.alt * 180 / Math.PI;
  const pct = (a: number, b: number) => (b > 0 ? Math.round((1 - a / b) * 100) : 0);
  return (
    <div className="wt sun">
      <div className="wt-row wt-head" style={{ justifyContent: 'space-between' }}>
        <b>☀ Sun study · {SITE.name} {SITE.lat}° N</b>
        <button onClick={() => set({ on: false, playing: false })} title="close">✕</button>
      </div>
      <div className="wt-row">
        <label>Date <select value={s.month} onChange={(e) => set({ month: +e.target.value, day: Math.min(s.day, DAYS[+e.target.value]) })}>
          {MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}</select></label>
        <input type="number" min={1} max={DAYS[s.month]} value={s.day} onChange={(e) => set({ day: Math.max(1, Math.min(DAYS[s.month], +e.target.value || 1)) })} />
        <span className="wt-dim">quick:</span>
        {([[2, 21, '21 Mar'], [4, 15, '15 May'], [5, 21, '21 Jun'], [11, 21, '21 Dec']] as const).map(([m, d, l]) =>
          <button key={l} className="link" onClick={() => set({ month: m, day: d })}>{l}</button>)}
      </div>
      <div className="wt-row">
        <button className="primary" onClick={() => set({ playing: !s.playing, hour: !s.playing && s.hour >= H1 - 0.01 ? H0 : s.hour })} style={{ minWidth: 70 }}>{s.playing ? '❚❚ Pause' : '▶ Play'}</button>
        <input type="range" min={H0} max={H1} step={1 / 12} value={s.hour} style={{ flex: 1, minWidth: 160 }}
          onChange={(e) => set({ hour: +e.target.value, playing: false })} />
        <b style={{ fontVariantNumeric: 'tabular-nums', fontSize: 15 }}>{fmtH(s.hour)}</b>
        <select value={s.speed} onChange={(e) => set({ speed: +e.target.value })} title="clock speed">
          <option value={0.5}>½ h/s</option><option value={1}>1 h/s</option><option value={2}>2 h/s</option></select>
      </div>
      <div className="wt-row">
        <span className="seg">
          <button className={!s.facade ? 'sel' : ''} onClick={() => set({ facade: false })}>Glass only (no jaali)</button>
          <button className={s.facade ? 'sel' : ''} onClick={() => set({ facade: true })}>With jaali facade</button>
        </span>
      </div>
      <div className="wt-row">
        <label>Heat print <select value={s.heat} onChange={(e) => set({ heat: e.target.value as SunSettings['heat'] })}>
          <option value="now">now (W/m²)</option><option value="day">since sunrise (kWh/m²)</option><option value="off">off</option></select></label>
        <label>Floor <select value={s.level} onChange={(e) => set({ level: +e.target.value })}>
          {[0, 1, 2, 3].map((k) => <option key={k} value={k}>L{k + 1}</option>)}</select></label>
        <label><input type="checkbox" checked={s.cut} onChange={(e) => set({ cut: e.target.checked })} /> section cut</label>
      </div>
      <div className="sun-read">
        <div><span>Sun</span><b>{alt > 0 ? `${alt.toFixed(0)}° high · ${(sun.az * 180 / Math.PI).toFixed(0)}°` : 'below horizon'}</b></div>
        <div><span>Air / feels like</span><b>{airTemp(s.month, s.hour).toFixed(0)} / {feelsLike(s.month, s.hour).toFixed(0)} °C</b></div>
        <div><span>Direct sun</span><b>{dni(s.month, sun).toFixed(0)} W/m²</b></div>
      </div>
      {st && (
        <>
          <table className="sun-tab">
            <thead><tr><th>Solar heat into L{s.level + 1}</th><th>no jaali</th><th>with jaali</th><th>cut</th></tr></thead>
            <tbody>
              <tr><td>now</td><td>{st.nowOff.toFixed(1)} kW</td><td>{st.nowOn.toFixed(1)} kW</td><td className="ok">{st.nowOff > 0.05 ? `−${pct(st.nowOn, st.nowOff)}%` : '–'}</td></tr>
              <tr><td>since sunrise</td><td>{st.dayOff == null ? '…' : `${st.dayOff.toFixed(0)} kWh`}</td><td>{st.dayOn == null ? '…' : `${st.dayOn.toFixed(0)} kWh`}</td>
                <td className="ok">{st.dayOn == null || st.dayOff == null ? '' : `−${pct(st.dayOn, st.dayOff)}%`}</td></tr>
            </tbody>
          </table>
          {s.heat !== 'off' && (
            <div className="wt-row sun-legend">
              <span className="wt-dim">0</span><i style={{ background: rampCSS }} /><span className="wt-dim">{st.vmax.toFixed(st.vmax < 10 ? 1 : 0)} {st.unit}</span>
              {st.busy && <span className="wt-dim">· {st.busy}</span>}
            </div>
          )}
        </>
      )}
      <div className="wt-dim" style={{ marginTop: 4 }}>Beam traced from every 12 cm of floor to the sun, through the real skin geometry. The heat print shares one scale with and without the jaali.</div>
    </div>
  );
}

/* ------------------------------------------------------------------ scene part */
export function SunScene({ built, cfg }: { built: BuildResult; cfg: BuildingConfig }) {
  const { gl, camera, controls } = useThree() as unknown as { gl: THREE.WebGLRenderer; camera: THREE.Camera; controls: { target: THREE.Vector3; update(): void } | null };
  const light = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const month = useSun('month'), day = useSun('day'), level = useSun('level'), facade = useSun('facade'), heat = useSun('heat'), cut = useSun('cut'), playing = useSun('playing');
  const o = cfg.skin.outline;
  const centre = useMemo(() => new THREE.Vector3((o.x0 + o.x1) / 2, 10, (o.z0 + o.z1) / 2), [o.x0, o.x1, o.z0, o.z1]);
  const floorY = cfg.floors.slabs[level][1];
  const reqId = useRef(0), lastKey = useRef('');

  /* ---- worker + inputs */
  const inputs = useMemo(() => buildHeatInputs(built.root, cfg), [built, cfg]);
  const worker = useMemo(() => new Worker(new URL('../model/heatWorker.ts', import.meta.url), { type: 'module' }), []);
  useEffect(() => () => worker.terminate(), [worker]);
  useEffect(() => {
    const cp = (s: typeof inputs.skin) => s && { pos: s.pos.slice(), idx: s.idx.slice() };
    const m = { type: 'init', grid: inputs.grid, floors: inputs.floors, skin: cp(inputs.skin), rest: cp(inputs.rest) };
    worker.postMessage(m, [m.skin?.pos.buffer, m.skin?.idx.buffer, m.rest?.pos.buffer, m.rest?.idx.buffer].filter(Boolean) as ArrayBuffer[]);
    lastKey.current = '';
  }, [worker, inputs]);

  /* ---- shadows: rendered only when the sun or the scene changes */
  const shadowDirty = useRef(true), lastShadow = useRef(0), lastDir = useRef(new THREE.Vector3());
  useEffect(() => {
    gl.shadowMap.autoUpdate = false; gl.shadowMap.needsUpdate = true;
    return () => { gl.shadowMap.autoUpdate = true; };
  }, [gl]);
  useEffect(() => { shadowDirty.current = true; }, [built, facade, cut, level]);
  // lighter shadow map while the clock runs, full detail when paused
  useEffect(() => {
    const l = light.current; if (!l) return;
    const n = playing ? 2048 : 4096;
    if (l.shadow.mapSize.x !== n) { l.shadow.map?.dispose(); (l.shadow as unknown as { map: null }).map = null; l.shadow.mapSize.set(n, n); shadowDirty.current = true; }
  }, [playing]);

  /* ---- section cut (local planes: the floors above still cast shadows) */
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, -1, 0), 0), []);
  useEffect(() => {
    plane.constant = floorY + 2.45;
    const planes = cut ? [plane] : null;
    gl.localClippingEnabled = true;
    const mats = new Set<THREE.Material>();
    built.root.traverse((x) => { const m = (x as THREE.Mesh).material; if (m) (Array.isArray(m) ? m : [m]).forEach((mm) => mats.add(mm)); });
    built.root.parent?.getObjectByName('__edges')?.traverse((x) => { const m = (x as THREE.Mesh).material; if (m) mats.add(m as THREE.Material); });
    mats.forEach((m) => { m.clippingPlanes = planes; m.clipShadows = false; m.needsUpdate = true; });
    return () => { mats.forEach((m) => { m.clippingPlanes = null; m.needsUpdate = true; }); };
  }, [cut, floorY, built, gl, plane]);

  /* ---- camera: look down into the cut floor, once on open */
  useEffect(() => {
    camera.position.set(centre.x - 30, floorY + 40, centre.z - 34);
    if (controls) { controls.target.set(centre.x, floorY, centre.z); controls.update(); } else camera.lookAt(centre.x, floorY, centre.z);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controls]);

  /* ---- heat texture */
  const { nx, nz, x0, z0, cell } = inputs.grid;
  const tex = useMemo(() => {
    const t = new THREE.DataTexture(new Uint8Array(nx * nz * 4), nz, nx, THREE.RGBAFormat);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
    return t;
  }, [nx, nz]);
  useEffect(() => () => tex.dispose(), [tex]);
  const quad = useMemo(() => {
    const x1 = x0 + nx * cell, z1 = z0 + nz * cell;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([x0, 0, z0, x0, 0, z1, x1, 0, z1, x1, 0, z0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    return g;
  }, [x0, z0, nx, nz, cell]);

  const res = useRef<{ now: HeatResult | null; acc: HeatResult | null; busy: string }>({ now: null, acc: null, busy: '' });
  const paint = () => {
    const r = res.current, s = sunStore.get(), cellA = cell * cell;
    const now = r.now; if (!now) return;
    let nOn = 0, nOff = 0; for (let i = 0; i < now.nowOn.length; i++) { nOn += now.nowOn[i]; nOff += now.nowOff[i]; }
    let dOn: number | null = null, dOff: number | null = null, dmax = 0;
    const acc = r.acc;
    if (acc?.accOn && acc.accOff) { dOn = 0; dOff = 0; for (let i = 0; i < acc.accOn.length; i++) { dOn += acc.accOn[i]; dOff += acc.accOff[i]; if (acc.accOff[i] > dmax) dmax = acc.accOff[i]; } dOn *= cellA; dOff *= cellA; }
    const data = tex.image.data as Uint8Array;
    const mode = s.heat;
    let vmax = 1, unit = 'W/m²';
    if (mode === 'now') vmax = Math.max(50, Math.ceil(now.qNow / 50) * 50);
    else if (mode === 'day') { vmax = Math.max(0.2, Math.ceil(dmax * 10) / 10); unit = 'kWh/m²'; }
    const src = mode === 'now' ? (s.facade ? now.nowOn : now.nowOff) : null;
    const accSrc = mode === 'day' && acc ? (s.facade ? acc.accOn : acc.accOff) : null;
    if (mode !== 'off' && (src || accSrc)) {
      const n = nx * nz;
      for (let i = 0; i < n; i++) {
        const v = src ? (src[i] ? now.qNow : 0) : accSrc![i];
        const o4 = i * 4;
        if (v <= 1e-6) { data[o4 + 3] = 0; continue; }
        const t = Math.min(1, v / vmax), li = Math.round(t * 255) * 3;
        data[o4] = LUT[li]; data[o4 + 1] = LUT[li + 1]; data[o4 + 2] = LUT[li + 2]; data[o4 + 3] = Math.round(255 * Math.min(0.95, 0.12 + 0.9 * t));
      }
      tex.needsUpdate = true;
    }
    sunStore.setStats({ nowOn: nOn * cellA * now.qNow / 1000, nowOff: nOff * cellA * now.qNow / 1000, dayOn: dOn, dayOff: dOff, vmax, unit, busy: r.busy });
  };
  useEffect(() => {
    worker.onmessage = (e: MessageEvent<HeatResult>) => {
      const m = e.data; if (m.id !== reqId.current) return;
      res.current.now = m; res.current.busy = m.progress;
      if (m.final) { res.current.acc = m; res.current.busy = ''; }
      paint();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [worker, tex]);
  useEffect(() => { paint(); }, [facade, heat]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { res.current.acc = null; }, [month, day, level, inputs]);

  /* ---- per frame: clock, light, shadow refresh, worker requests (no React renders) */
  const tmp = useMemo(() => new THREE.Vector3(), []);
  useFrame((state, dt) => {
    let s = sunStore.get();
    if (s.playing) {
      const h = s.hour + Math.min(dt, 0.1) * s.speed;
      sunStore.set(h >= H1 ? { hour: H1, playing: false } : { hour: h });
      s = sunStore.get();
    }
    const sun = sunAt(s.month, s.day, s.hour);
    const up = sun.alt > 0.005;
    const l = light.current;
    if (l) {
      tmp.set(...sun.dir);
      const now = state.clock.elapsedTime;
      const moved = tmp.angleTo(lastDir.current) > 0.0015;
      if ((moved || shadowDirty.current) && (!s.playing || now - lastShadow.current > 1 / 24)) {
        l.position.copy(centre).addScaledVector(tmp, 150);
        l.target.position.copy(centre); l.target.updateMatrixWorld();
        const q = dni(s.month, sun);
        l.intensity = up ? 0.6 + 3.2 * Math.min(1, q / 850) : 0;
        const warm = Math.max(0, Math.min(1, (sun.alt * 180 / Math.PI) / 25));
        l.color.setRGB(1, 0.78 + 0.2 * warm, 0.55 + 0.4 * warm);
        if (hemi.current) hemi.current.intensity = up ? 0.35 : 0.12;
        lastDir.current.copy(tmp); lastShadow.current = now; shadowDirty.current = false;
        gl.shadowMap.needsUpdate = true;
      }
    }
    // ask the worker when the 5-minute slot (or any input) changes
    const key = `${s.month}|${s.day}|${s.level}|${Math.round(s.hour * 12)}`;
    if (key !== lastKey.current) {
      lastKey.current = key;
      reqId.current++;
      worker.postMessage({ type: 'req', id: reqId.current, month: s.month, day: s.day, level: s.level, hour: Math.round(s.hour * 12) / 12 });
    }
  });

  const R = 30;
  return (
    <>
      <hemisphereLight ref={hemi} args={[0xdfe8f2, 0x6b6a5e, 0.35]} />
      <directionalLight ref={light} castShadow
        shadow-mapSize={[4096, 4096]} shadow-bias={-0.0003} shadow-normalBias={0.02}
        shadow-camera-left={-R} shadow-camera-right={R} shadow-camera-top={R} shadow-camera-bottom={-R} shadow-camera-near={50} shadow-camera-far={260} />
      {heat !== 'off' && (
        <mesh geometry={quad} position={[0, floorY + 0.02, 0]} renderOrder={5} name="__heat">
          <meshBasicMaterial map={tex} transparent depthWrite={false} toneMapped={false} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-2} />
        </mesh>
      )}
    </>
  );
}
