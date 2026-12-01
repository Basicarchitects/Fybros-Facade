import { useEffect, useRef, useState } from 'react';
import type { CameraPath, ClipHit, Keyframe, SegEase, WalkPresetId, WalkSettings } from '../model/walkthrough';
import { summariseHits, walkPresetLabels } from '../model/walkthrough';
import { canvasBlob, walkBridge, type WalkMode } from './Walkthrough';

/* File System Access API (Chrome) — not in the TS DOM lib yet */
interface DirHandle { getFileHandle(n: string, o: { create: boolean }): Promise<{ createWritable(): Promise<{ write(b: Blob): Promise<void>; close(): Promise<void> }> }>; name: string }
declare global { interface Window { showDirectoryPicker?: (o?: { mode?: string; id?: string }) => Promise<DirHandle> } }

const RES: Record<string, [number, number]> = { '1280×720': [1280, 720], '1920×1080': [1920, 1080], '2560×1440': [2560, 1440], '3840×2160': [3840, 2160] };
const pad = (i: number) => String(i).padStart(5, '0');

interface Props {
  ws: WalkSettings;
  setWs: (w: WalkSettings) => void;
  /** the keys currently played (preset or custom), already retimed */
  keys: Keyframe[];
  path: CameraPath;
  mode: WalkMode;
  setMode: (m: WalkMode) => void;
  time: number;
  setTime: (t: number) => void;
}

/** Bottom-left dock: preset, keyframe editor, timeline, recording. */
export function WalkthroughPanel({ ws, setWs, keys, path, mode, setMode, time, setTime }: Props) {
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<ClipHit[] | null>(null);
  const [rec, setRec] = useState<{ i: number; n: number; dir: string; t0: number } | null>(null);
  const [msg, setMsg] = useState('');
  const cancel = useRef(false);
  const frames = Math.round(path.duration * ws.fps);

  // clip check whenever the path changes (debounced; it walks the scene)
  useEffect(() => {
    if (!open) return;
    setHits(null);
    const h = setTimeout(() => { try { setHits(walkBridge.clip?.(path) ?? []); } catch (e) { console.warn(e); setHits([]); } }, 400);
    return () => clearTimeout(h);
  }, [path, open]);

  /** any edit turns the preset into custom keys (in the URL hash) */
  const editKeys = (f: (k: Keyframe[]) => Keyframe[]) => setWs({ ...ws, preset: 'custom', duration: 0, keys: f(keys.map((k) => ({ ...k }))) });

  const addKey = () => {
    const v = walkBridge.currentView?.();
    if (!v) return;
    let t = mode === 'off' ? (keys.length ? keys[keys.length - 1].t + 3 : 0) : time;
    if (keys.some((k) => Math.abs(k.t - t) < 0.25)) t = (keys.length ? keys[keys.length - 1].t : 0) + 3;
    editKeys((k) => [...k, { t: +t.toFixed(2), ...v }].sort((a, b) => a.t - b.t));
  };
  const move = (i: number, d: -1 | 1) => editKeys((k) => {
    const j = i + d;
    if (j < 0 || j >= k.length) return k;
    // reorder = swap the poses, keep the times in place
    const a = { ...k[i] }, b = { ...k[j] };
    k[i] = { ...b, t: a.t }; k[j] = { ...a, t: b.t };
    return k;
  });

  const recordPNG = async () => {
    if (!window.showDirectoryPicker) { setMsg('Folder recording needs Chrome/Edge (File System Access API). Use tools/record.py instead.'); return; }
    let dir: DirHandle;
    try { dir = await window.showDirectoryPicker({ mode: 'readwrite', id: 'fybros-frames' }); } catch { return; }
    cancel.current = false;
    setMsg('');
    setMode('record');
    setRec({ i: 0, n: frames, dir: dir.name, t0: performance.now() });
    try {
      for (let k = 0; k < 300 && !walkBridge.ready; k++) await new Promise((r) => setTimeout(r, 20));
      await walkBridge.ready!();
      for (let i = 0; i < frames; i++) {
        if (cancel.current) { setMsg(`Cancelled after ${i} frames.`); break; }
        const blob = await canvasBlob(await walkBridge.renderFrame!(i));
        const fh = await dir.getFileHandle(`frame_${pad(i + 1)}.png`, { create: true });
        const w = await fh.createWritable(); await w.write(blob); await w.close();
        setRec((r) => r && { ...r, i: i + 1 });
      }
      if (!cancel.current) setMsg(`${frames} frames written to “${dir.name}”. Encode: tools/encode.ps1 -Frames <folder>`);
    } catch (e) { setMsg(`Recording failed: ${(e as Error).message}`); }
    setRec(null);
    setMode('scrub');
  };

  const recordWebM = () => {
    setMode('webm');
    setTimeout(() => {
      const c = walkBridge.canvas?.();
      if (!c) return;
      const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) ?? 'video/webm';
      const mr = new MediaRecorder(c.captureStream(ws.fps), { mimeType: mime, videoBitsPerSecond: 16e6 });
      const parts: Blob[] = [];
      mr.ondataavailable = (e) => e.data.size && parts.push(e.data);
      mr.onstop = () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob(parts, { type: 'video/webm' }));
        a.download = `walkthrough_${ws.preset}_preview.webm`;
        a.click();
        setMsg('WebM preview saved (real time, may drop frames).');
      };
      mr.start(250);
      webm.current = mr;
    }, 300);
  };
  const webm = useRef<MediaRecorder | null>(null);
  useEffect(() => { if (mode !== 'webm' && webm.current) { webm.current.stop(); webm.current = null; } }, [mode]);

  const st = path.stats;
  const resKey = Object.keys(RES).find((k) => RES[k][0] === ws.width && RES[k][1] === ws.height) ?? '1920×1080';
  const yawWarn = st.maxYawRate > ws.maxYawRate;

  if (!open) return <button className="wt-toggle" onClick={() => setOpen(true)}>▶ Walkthrough</button>;
  return (
    <div className="wt">
      <div className="wt-row wt-head">
        <b>Walkthrough</b>
        <select value={ws.preset} onChange={(e) => { setWs({ ...ws, preset: e.target.value as WalkPresetId }); setTime(0); }}>
          {(Object.keys(walkPresetLabels) as WalkPresetId[]).filter((p) => p !== 'custom' || ws.keys.length).map((p) => <option key={p} value={p}>{walkPresetLabels[p]}</option>)}
        </select>
        <span className="wt-dim">{path.duration.toFixed(1)} s · {keys.length} keys</span>
        <span style={{ flex: 1 }} />
        <button onClick={() => { setMode('off'); setOpen(false); }} title="close (back to the normal view)">✕</button>
      </div>

      <div className="wt-row">
        <button onClick={() => setMode(mode === 'play' ? 'scrub' : 'play')} disabled={!!rec}>{mode === 'play' ? '❚❚' : '▶'}</button>
        <input type="range" min={0} max={path.duration || 1} step={0.01} value={Math.min(time, path.duration)} style={{ flex: 1 }}
          onChange={(e) => { setTime(+e.target.value); if (mode !== 'scrub') setMode('scrub'); }} disabled={!!rec} />
        <span className="wt-dim" style={{ width: 70, textAlign: 'right' }}>{time.toFixed(2)} s</span>
        {mode !== 'off' && !rec && <button onClick={() => setMode('off')} title="back to orbit / master view to frame a new key">free cam</button>}
      </div>

      <div className="wt-keys">
        <table>
          <thead><tr><th>#</th><th>t (s)</th><th>ease →</th><th>fov</th><th /></tr></thead>
          <tbody>
            {keys.map((k, i) => (
              <tr key={i} className={Math.abs(k.t - time) < 0.05 ? 'on' : ''}>
                <td><button className="link" onClick={() => { setTime(k.t); setMode('scrub'); }}>{i + 1}</button></td>
                <td><input type="number" step={0.1} value={k.t} onChange={(e) => editKeys((kk) => { kk[i].t = +e.target.value; return kk; })} /></td>
                <td>
                  <select value={k.ease ?? 'smooth'} disabled={i === keys.length - 1} onChange={(e) => editKeys((kk) => { kk[i].ease = e.target.value as SegEase; return kk; })}>
                    <option value="smooth">smooth</option><option value="easeInOut">ease in-out</option><option value="linear">linear</option>
                  </select>
                </td>
                <td><input type="number" step={1} value={k.fov} onChange={(e) => editKeys((kk) => { kk[i].fov = +e.target.value; return kk; })} /></td>
                <td className="wt-btns">
                  <button onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
                  <button onClick={() => move(i, 1)} disabled={i === keys.length - 1}>↓</button>
                  <button onClick={() => editKeys((kk) => kk.filter((_, j) => j !== i))} disabled={keys.length <= 2}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="wt-row">
        <button onClick={addKey} title="frame the view in free cam (orbit), then add it at the timeline cursor">+ Add key from current view</button>
      </div>

      <div className="wt-row wt-grid">
        <label>fps <input type="number" min={12} max={60} value={ws.fps} onChange={(e) => setWs({ ...ws, fps: Math.max(1, +e.target.value) })} /></label>
        <label>duration <input type="number" min={0} step={1} value={ws.duration || +path.duration.toFixed(1)} onChange={(e) => setWs({ ...ws, duration: +e.target.value })} /> s</label>
        <label>size <select value={resKey} onChange={(e) => { const [w, h] = RES[e.target.value]; setWs({ ...ws, width: w, height: h }); }}>
          {Object.keys(RES).map((k) => <option key={k}>{k}</option>)}</select></label>
        <label>max yaw <input type="number" min={0} step={5} value={ws.maxYawRate} onChange={(e) => setWs({ ...ws, maxYawRate: +e.target.value })} /> °/s</label>
        <label><input type="checkbox" checked={ws.motionBlur} onChange={(e) => setWs({ ...ws, motionBlur: e.target.checked })} /> motion blur
          {ws.motionBlur && <> × <input type="number" min={2} max={32} value={ws.subframes} onChange={(e) => setWs({ ...ws, subframes: +e.target.value })} /></>}</label>
        <label><input type="checkbox" checked={ws.hq} onChange={(e) => setWs({ ...ws, hq: e.target.checked })} /> path traced
          {ws.hq && <> <input type="number" min={1} max={4096} value={ws.hqSamples} onChange={(e) => setWs({ ...ws, hqSamples: +e.target.value })} /> spp</>}</label>
      </div>

      <div className="wt-checks">
        <div className={yawWarn ? 'warn' : 'ok'}>yaw peak {st.maxYawRate.toFixed(1)} °/s{yawWarn ? ` > ${ws.maxYawRate} → limited over ${(st.yawLimited * 100).toFixed(0)} % of the clip` : ' ✓'} · top speed {st.maxSpeed.toFixed(1)} m/s</div>
        {hits === null ? <div className="wt-dim">clip check…</div>
          : hits.length ? summariseHits(hits).map((s) => <div key={s} className="warn">⚠ closer than 0.5 m: {s}</div>)
          : <div className="ok">clearance ≥ 0.5 m along the whole path ✓</div>}
      </div>

      <div className="wt-row">
        {!rec ? <>
          <button className="primary" onClick={recordPNG}>● Record walkthrough ({frames} PNG)</button>
          <button onClick={recordWebM} disabled={mode === 'webm'}>Quick WebM preview</button>
          {mode === 'webm' && <button onClick={() => setMode('scrub')}>stop</button>}
        </> : <>
          <progress max={rec.n} value={rec.i} style={{ flex: 1 }} />
          <span className="wt-dim">{rec.i}/{rec.n} · {rec.i ? (((performance.now() - rec.t0) / rec.i / 1000) * (rec.n - rec.i)).toFixed(0) : '…'} s left</span>
          <button onClick={() => (cancel.current = true)}>cancel</button>
        </>}
      </div>
      {msg && <div className="wt-dim wt-msg">{msg}</div>}
    </div>
  );
}
