import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, OrbitControls } from '@react-three/drei';
import { Leva } from 'leva';
import { buildBuilding, type BuildResult } from '../geometry/buildBuilding';
import { getOutline } from '../geometry/util';
import { exportGLB } from '../export/exportGLB';
import { exportOBJ } from '../export/exportOBJ';
import { export3dm } from '../export/exportRhino';
import { download, exportPNG } from '../export/exportPNG';
import { resolveConfig } from '../model/presets';
import { HomeButton } from './Welcome';
import { readState, writeState, type AppState } from '../model/urlState';

/** leva bug: an open folder keeps a stale fixed px height when its transitionend never fires (e.g. rows shown/hidden
 *  via `render`), so the next folder draws over it. Clear any non-zero inline height once the animation has had time. */
if (typeof window !== 'undefined') {
  let t = 0;
  const unstick = () => document.querySelectorAll<HTMLElement>('[style*="height"]').forEach((el) => {
    if (!el.closest('#leva__root')) return;
    const h = el.style.height;
    if (h && h !== '0px' && h.endsWith('px')) { el.style.removeProperty('height'); el.style.removeProperty('overflow'); }
  });
  new MutationObserver(() => { clearTimeout(t); t = window.setTimeout(unstick, 400); })
    .observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
}
import type { BuildingConfig, ViewId } from '../model/config';
import { useGui } from './Gui';
import { CompareOverlay } from './CompareOverlay';
import { Surroundings } from './Surroundings';
import { Bloom, EffectComposer, N8AO, SMAA, SelectiveBloom, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { CameraPath, resolveKeys, summariseHits, type WalkSettings } from '../model/walkthrough';
import { WalkProbe, WalkthroughRig, walkBridge, type WalkMode } from './Walkthrough';
import { WalkthroughPanel } from './WalkthroughPanel';
import { SunPanel, SunScene, sunStore, useSun } from './SunStudy';
import { OpennessPanel } from './OpennessPanel';
import { HumanRig } from './HumanView';
import { NightLights } from './NightLights';
import { Entourage } from './Entourage';
import { DimsView, MeasureTool, type Dim } from './Measure';
import { SectionCut, type SectionState } from './Section';

const query = new URLSearchParams(location.search);
const recordMode = query.get('record') === '1';
const widget = query.get('widget') === '1' || recordMode;

type ExportKind = 'glb' | 'obj' | 'png' | '3dm';
declare global {
  interface Window {
    __ready?: boolean; __stats?: unknown; __scene?: THREE.Object3D;
    /** exports the current model; returns data for headless checks (tools/check_export.py) */
    __fybrosExport?: (kind: ExportKind, save?: boolean) => Promise<string | { obj: string; mtl: string }>;
    /** ?record=1: frame count / size, and frame i as a PNG data URL (tools/record.py) */
    __walkInfo?: { frames: number; fps: number; duration: number; width: number; height: number; preset: string; keys: number; maxYawRate: number; yawLimited: number; clipHits: number };
    __renderFrame?: (i: number) => Promise<string>;
    /** camera position per frame (for the smoothness check) */
    __walkSamples?: () => number[][];
  }
}

/** Glass-only bloom: the glazing meshes are the selection; lights are collected from the scene. */
function GlassBloom({ built }: { built: BuildResult }) {
  const scene = useThree((s) => s.scene);
  const [lights, setLights] = useState<THREE.Object3D[]>([]);
  const glass = useMemo(() => {
    const out: THREE.Object3D[] = [];
    built.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if ((o as THREE.Mesh).isMesh && m && /glass/i.test(m.name)) out.push(o);
    });
    return out;
  }, [built]);
  useEffect(() => {
    const l: THREE.Object3D[] = [];
    scene.traverse((o) => { if ((o as THREE.Light).isLight) l.push(o); });
    setLights(l);
  }, [scene, built]);
  return <SelectiveBloom selection={glass} lights={lights} intensity={0.35} luminanceThreshold={0.55} luminanceSmoothing={0.25} mipmapBlur radius={0.6} />;
}

/** Registers the export entry point; it reads the same buildBuilding() output as the viewer. */
function ExportBridge({ built }: { built: BuildResult }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    window.__fybrosExport = async (kind, save = true) => {
      if (kind === 'glb') {
        const buf = await exportGLB(built.root);
        if (save) download('fybros.glb', buf, 'model/gltf-binary');
        let bin = '';
        const u8 = new Uint8Array(buf);
        for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
        return btoa(bin);
      }
      if (kind === '3dm') {
        const { bytes, stats } = await export3dm(built.root);
        if (save) download('fybros.3dm', bytes, 'application/octet-stream');
        return JSON.stringify(stats);
      }
      if (kind === 'obj') {
        const r = exportOBJ(built.root, 'fybros');
        if (save) { download('fybros.obj', r.obj, 'text/plain'); download('fybros.mtl', r.mtl, 'text/plain'); }
        return r;
      }
      const url = exportPNG(gl, scene, camera);
      if (save) download('fybros.png', url, 'image/png');
      return url;
    };
  }, [built, gl, scene, camera]);
  return null;
}

function skinCenter(cfg: BuildingConfig): THREE.Vector3 {
  const o = cfg.skin.outline;
  return new THREE.Vector3((o.x0 + o.x1) / 2, 12, (o.z0 + o.z1) / 2);
}

/** Installs the camera for the chosen view as R3F's default camera. */
function CameraRig({ view, cfg }: { view: ViewId; cfg: BuildingConfig }) {
  const set = useThree((s) => s.set);
  const size = useThree((s) => s.size);
  const c = skinCenter(cfg);
  const ortho = view.startsWith('elev') || view === 'plan';
  const camKey = JSON.stringify([cfg.camera.master, cfg.skin.outline]);

  const cam = useMemo(() => {
    const m = cfg.camera.master;
    if (!ortho) {
      const p = new THREE.PerspectiveCamera(m.fov, size.width / size.height, 0.5, 3000);
      p.position.set(...m.position);
      p.lookAt(new THREE.Vector3(...m.target));
      return p;
    }
    const o = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 3000);
    const d = 150;
    const dirs: Record<string, [number, number, number]> = {
      elevFront: [0, 0, 1], elevBack: [0, 0, -1], elevRight: [1, 0, 0], elevLeft: [-1, 0, 0], plan: [0, 1, 0],
    };
    const [dx, dy, dz] = dirs[view];
    o.position.set(c.x + dx * d, c.y + dy * d, c.z + dz * d);
    if (view === 'plan') o.up.set(0, 0, -1);
    o.lookAt(c);
    o.zoom = view === 'plan' ? size.height / 36 : size.height / 30;
    return o;
    // only a view switch (or a different master camera / skin outline) resets the camera —
    // editing any other parameter keeps wherever the user has orbited to
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, camKey]);

  useLayoutEffect(() => {
    if (cam instanceof THREE.OrthographicCamera) {
      cam.left = -size.width / 2; cam.right = size.width / 2; cam.top = size.height / 2; cam.bottom = -size.height / 2;
    } else cam.aspect = size.width / size.height;
    cam.updateProjectionMatrix();
    set({ camera: cam });
    (window as unknown as { __cam?: THREE.Camera }).__cam = cam;   // scripted views (tools/shot.py)
  }, [cam, size, set]);

  // orbit pivots on the building centre (the master target lies ~20 m off the building)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const target = useMemo<[number, number, number]>(() => [c.x, c.y * 0.75, c.z], [camKey]);
  if (view === 'master') return null;
  return (
    <OrbitControls
      makeDefault camera={cam} target={target}
      enableRotate={view === 'orbit'}
      enableDamping dampingFactor={0.08}
      rotateSpeed={0.35} zoomSpeed={0.6} panSpeed={0.6}
      zoomToCursor screenSpacePanning
      minDistance={8} maxDistance={250}
      maxPolarAngle={Math.PI}                  // free to orbit below ground level
    />
  );
}

function ReadyFlag({ stats }: { stats: unknown }) {
  const n = useRef(0);
  const scene = useThree((s) => s.scene);
  useEffect(() => { window.__ready = false; n.current = 0; }, [stats]);
  useFrame(() => {
    if (++n.current === 4) { window.__ready = true; window.__stats = stats; window.__scene = scene; }
  });
  return null;
}

function Scene({ state, built }: { state: AppState; built: BuildResult }) {
  // ligament violations: red markers (overlay only, never exported)
  const markers = useMemo(() => {
    const v = built.holes.filter((h) => h.violation);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v.flatMap((h) => [h.x, h.y, h.z]), 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xff0000, size: 7, sizeAttenuation: false, depthTest: false }));
    p.name = '__violations';
    p.renderOrder = 10;
    return p;
  }, [built]);

  // sketch/diagram outlines: overlay only, never exported
  const edges = useMemo(() => {
    const g = new THREE.Group();
    g.name = '__edges';
    const mat = new THREE.LineBasicMaterial({ color: 0x2a2a2a, transparent: true, opacity: 0.45 });
    built.root.updateMatrixWorld(true);
    built.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const l = new THREE.LineSegments(getOutline(mesh) ?? new THREE.EdgesGeometry(mesh.geometry, 25), mat);
      l.applyMatrix4(mesh.matrixWorld);
      l.userData.layer = layerOf(mesh);
      g.add(l);
    });
    return g;
  }, [built]);

  useEffect(() => {
    for (const child of built.root.children) child.visible = layerVisible(state, child.name);
    for (const l of edges.children) l.visible = layerVisible(state, l.userData.layer);
  }, [state, built, edges]);

  const showEdges = state.edges && state.style !== 'realistic';
  return (
    <>
      <primitive object={built.root} />
      {showEdges && <primitive object={edges} />}
      {state.violations && <primitive object={markers} />}
      {built.overlays.comb && <primitive object={built.overlays.comb} />}
      <ReadyFlag stats={built.stats} />
    </>
  );
}

function layerOf(o: THREE.Object3D): string {
  let p: THREE.Object3D | null = o;
  while (p && p.parent && p.parent.name !== 'Fybros') p = p.parent;
  return p?.name ?? '';
}

function layerVisible(state: AppState, name: string): boolean {
  const key = name.toLowerCase() as keyof AppState['layers'];
  return key in state.layers ? state.layers[key] : true;
}

function Lights({ style }: { style: AppState['style'] }) {
  if (style === 'diagram') return null;
  return (
    <>
      <hemisphereLight args={[style === 'realistic' ? 0xcfe3ff : 0xffffff, style === 'realistic' ? 0x8a7a5e : 0x8a8a8a, style === 'sketch' ? 1.6 : 0.45]} />
      {/* realistic: hard tropical sun (Chennai, high from the south-east), warm, crisp shadows; wide shadow frustum so trees and the street get shadows too */}
      <directionalLight
        position={style === 'realistic' ? [-18, 110, 22] : [60, 80, 10]}
        intensity={style === 'sketch' ? 1.4 : style === 'realistic' ? 3.2 : 1.25}
        color={style === 'realistic' ? '#fff1dc' : '#ffffff'}
        castShadow={style === 'realistic'}
        shadow-mapSize={[4096, 4096]} shadow-bias={-0.0004} shadow-normalBias={0.04} shadow-radius={style === 'realistic' ? 1.5 : 4}
        shadow-camera-left={-110} shadow-camera-right={110} shadow-camera-top={110} shadow-camera-bottom={-110}
        shadow-camera-far={400}
        ref={(l: THREE.DirectionalLight | null) => { if (l) { l.target.position.set(22, 0, -42); l.target.updateMatrixWorld(); } }}
      />
    </>
  );
}

export function App() {
  const [state, setState] = useState<AppState>(() => readState());
  useEffect(() => writeState(state), [state]);
  // geometry rebuild is debounced so slider drags stay responsive
  const key = JSON.stringify([state.preset, state.overrides]);
  const [cfgKey, setCfgKey] = useState(key);
  useEffect(() => { const t = setTimeout(() => setCfgKey(key), 250); return () => clearTimeout(t); }, [key]);
  const cfg = useMemo(() => { const [p, o] = JSON.parse(cfgKey); return resolveConfig(p, o); }, [cfgKey]);
  const built = useMemo(() => buildBuilding(cfg, state.style), [cfg, state.style]);
  const guiSet = useGui(state, setState, built);
  // sun study: real Chennai sun, shadows through the skin, ray-traced heat print on a floor
  // (clock + settings live in sunStore, so playing the day never re-renders the app)
  const sunOn = useSun('on'), sunFacade = useSun('facade');
  const openSun = () => {
    const p: Record<string, unknown> = { view: 'orbit', style: 'realistic' };
    if (state.preset === 'baseline') p.Preset = 'curvesWave';     // F4 wave, circular apertures
    guiSet(p);
    sunStore.set({ on: true });
  };
  const night = !!state.night && state.style === 'realistic' && !sunOn;
  const [measure, setMeasure] = useState(false);
  const [section, setSection] = useState<SectionState | null>(null);
  const [ortho, setOrtho] = useState<'x' | 'y' | 'z' | null>(null);
  const [stretch, setStretch] = useState(false);
  const [dims, setDims] = useState<Dim[]>([]);
  const toggleNight = () => {
    if (!state.night && state.style !== 'realistic') guiSet({ style: 'realistic' });
    setState((s) => ({ ...s, night: !s.night }));
  };
  const sceneState = sunOn && !sunFacade ? { ...state, layers: { ...state.layers, skin: false } } : state;
  // side panel width: drag its left edge; remembered per browser
  const [panelW, setPanelW] = useState(() => { try { return +(localStorage.getItem('panelW') ?? 0) || 340; } catch { return 340; } });
  useEffect(() => { try { localStorage.setItem('panelW', String(Math.round(panelW))); } catch { /* ignore */ } }, [panelW]);

  // master view is letterboxed to the reference image aspect so the overlay registers 1:1
  const [win, setWin] = useState({ w: innerWidth, h: innerHeight });
  useEffect(() => {
    const f = () => setWin({ w: innerWidth, h: innerHeight });
    addEventListener('resize', f);
    return () => removeEventListener('resize', f);
  }, []);
  // F7 walkthrough
  const [wMode, setWMode] = useState<WalkMode>(recordMode ? 'scrub' : 'off');
  const [wTime, setWTime] = useState(0);
  const setWalk = (w: WalkSettings) => setState((s) => ({ ...s, walk: w }));
  const wKeys = useMemo(() => resolveKeys(state.walk, cfg), [state.walk, cfg]);
  const wPath = useMemo(() => new CameraPath(wKeys, state.walk.maxYawRate), [wKeys, state.walk.maxYawRate]);
  const sized = wMode === 'record' || wMode === 'webm';     // canvas at the recording resolution, independent of the window

  // headless recording entry points (tools/record.py)
  useEffect(() => {
    if (!recordMode) return;
    const frames = Math.round(wPath.duration * state.walk.fps);
    let clipHits = -1;
    (window as unknown as { __walkClip?: () => string[] }).__walkClip = () => summariseHits(walkBridge.clip?.(wPath) ?? []);
    try { clipHits = walkBridge.clip?.(wPath).length ?? -1; } catch { /* scene not ready */ }
    window.__walkInfo = { frames, fps: state.walk.fps, duration: wPath.duration, width: state.walk.width, height: state.walk.height,
      preset: state.walk.preset, keys: wKeys.length, maxYawRate: wPath.stats.maxYawRate, yawLimited: wPath.stats.yawLimited, clipHits };
    window.__walkSamples = () => {
      const p = new THREE.Vector3(), q = new THREE.Vector3();
      return Array.from({ length: frames }, (_, i) => { const fov = wPath.sample(i / state.walk.fps, p, q); return [p.x, p.y, p.z, q.x, q.y, q.z, fov]; });
    };
    window.__renderFrame = async (i: number) => {
      if (wMode !== 'record') setWMode('record');
      for (let k = 0; k < 500 && !walkBridge.renderFrame; k++) await new Promise((r) => setTimeout(r, 20));
      if (!(window as unknown as { __walkReady?: boolean }).__walkReady) { await walkBridge.ready!(); (window as unknown as { __walkReady?: boolean }).__walkReady = true; }
      return (await walkBridge.renderFrame!(i)).toDataURL('image/png');
    };
  }, [wPath, wKeys, state.walk, wMode]);

  const lock = state.view === 'master' && wMode === 'off';
  const a = cfg.camera.master.aspect;
  const box = sized ? { w: state.walk.width, h: state.walk.height }
    : lock
      ? win.w / win.h > a ? { w: win.h * a, h: win.h } : { w: win.w, h: win.w / a }
      : { w: win.w, h: win.h };
  // phones: panel starts collapsed and never wider than the screen
  const mobile = win.w < 700, pw = mobile ? Math.min(panelW, win.w - 96) : panelW;   // leaves room for the Home button
  const recScale = sized ? Math.min(win.w / box.w, win.h / box.h) : 1;

  return (
    <div className="stage">
      <Leva hidden={widget} collapsed={mobile} titleBar={{ title: 'Fybros facade' }}
        theme={{ sizes: { rootWidth: `${pw}px`, controlWidth: `${Math.round(pw * 0.5)}px` } }} />
      {!widget && !recordMode && <HomeButton />}
      {!widget && (
        <div
          title="drag to resize panel"
          onPointerDown={(e) => {
            e.preventDefault();
            const move = (ev: PointerEvent) => setPanelW(Math.min(Math.max(innerWidth - ev.clientX - 10, 240), innerWidth * 0.8));
            const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
            addEventListener('pointermove', move); addEventListener('pointerup', up);
          }}
          style={{ position: 'fixed', top: 10, right: panelW + 6, width: 8, height: 'calc(100vh - 20px)', cursor: 'ew-resize',
            zIndex: 1001, background: 'linear-gradient(90deg, transparent 3px, rgba(0,0,0,0.25) 3px, rgba(0,0,0,0.25) 5px, transparent 5px)' }}
        />
      )}
      <div className={sized ? 'viewport rec' : 'viewport'} style={{ width: box.w, height: box.h, transform: sized ? `scale(${recScale})` : undefined }}>
        <Canvas
          resize={{ offsetSize: true }}
          dpr={widget || sized ? 1 : sunOn ? [1, 1.5] : [1, 2]}
          shadows={state.style === 'realistic' || sunOn}
          gl={{ antialias: true, preserveDrawingBuffer: true }}
          style={{ background: night ? 'linear-gradient(#03060d, #0d1526 55%, #1a2234)' : state.style === 'realistic' && state.environment ? '#9cc4e8' : '#ffffff' }}
        >
          {wMode === 'off'
            ? state.view === 'human' ? <HumanRig cfg={cfg} hs={state.human} /> : <CameraRig view={state.view} cfg={cfg} />
            : <WalkthroughRig path={wPath} ws={state.walk} mode={wMode} time={wTime} onTime={setWTime} onEnd={() => setWMode('scrub')} />}
          <WalkProbe masterTarget={cfg.camera.master.target} />
          {sunOn
            ? <SunScene built={built} cfg={cfg} />
            : night ? <NightLights cfg={cfg} built={built} /> : <Lights style={state.style} />}
          <Scene state={sceneState} built={built} />
          <ExportBridge built={built} />
          {section && <SectionCut root={built.root} s={section} />}
          {(measure || dims.length > 0) && (measure
            ? <MeasureTool root={built.root} dims={dims} setDims={setDims} ortho={ortho} stretch={stretch} />
            : <DimsView dims={dims} />)}
          {state.style === 'realistic' && (
            <>
              <Environment files="env/sky_1k.hdr" environmentIntensity={night ? 0.04 : sunOn ? 0.3 : 0.55} />
              {state.environment && <fog attach="fog" args={night ? ['#0b1220', 90, 420] : ['#d3e2ec', 140, 600]} />}
              {state.environment && <Surroundings cfg={cfg} night={night} trees={state.trees !== false} />}
              {state.environment && <Entourage cfg={cfg} />}
              {/* ambient occlusion grounds the building, trees and walls; ACES + light vignette = photographic */}
              <EffectComposer multisampling={0}>
                {sunOn ? <></> : <N8AO aoRadius={1.6} distanceFalloff={0.6} intensity={2.2} halfRes />}
                <SMAA />
                {night
                  ? <Bloom intensity={0.85} luminanceThreshold={0.85} luminanceSmoothing={0.3} mipmapBlur radius={0.7} />
                  : <GlassBloom built={built} />}
                <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
                <Vignette offset={0.3} darkness={0.45} />
              </EffectComposer>
            </>
          )}
        </Canvas>
        {state.compare && lock && <CompareOverlay src={cfg.camera.master.refImage} opacity={state.refOpacity} />}
      </div>
      {!widget && state.view === 'human' && wMode === 'off' && (
        <div style={{ position: 'fixed', left: 12, top: 48, padding: '6px 10px', font: '12px system-ui', color: '#fff',
          background: 'rgba(0,0,0,0.55)', borderRadius: 6, pointerEvents: 'none', zIndex: 1000 }}>
          Human view · drag = look · WASD/arrows = walk (Shift run) · Q/E = down/up · wheel = zoom
        </div>
      )}
      {!widget && (
        <button className="wt-toggle night-toggle" onClick={toggleNight} title="Night view: interiors, facade and canopy lighting"
          style={state.night ? { background: '#f2c26b', color: '#1d1d1b' } : undefined}>
          {state.night ? '☀ Day view' : '☾ Night view'}
        </button>
      )}
      {!widget && (
        <div className="measure-bar">
          <button className="wt-toggle measure-toggle" onClick={() => setMeasure((m) => !m)}
            title="Dimension tool: click two points (snaps to corners, Alt = free point, Esc = cancel)"
            style={measure ? { background: '#e5352b' } : undefined}>📏 {measure ? 'Measuring' : 'Measure'}</button>
          <button className="wt-toggle" style={{ background: '#2d6a4f' }} title="Save the current view as PNG to Downloads"
            onClick={() => {
              const c = document.querySelector<HTMLCanvasElement>('.viewport canvas');
              const t = new Date(), p = (n: number) => String(n).padStart(2, '0');
              const name = `fybros_view_${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}_${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}.png`;
              c?.toBlob((b) => b && download(name, b, 'image/png'), 'image/png');
            }}>📷 Capture</button>
          {measure && (['x', 'y', 'z'] as const).map((ax) => (
            <button key={ax} className="wt-toggle measure-clear" onClick={() => setOrtho((o) => o === ax ? null : ax)}
              title={`Ortho ${ax.toUpperCase()}: measures along ${ax.toUpperCase()} only, snaps to the surface met along that axis from the first point`}
              style={ortho === ax ? { background: '#e5352b' } : undefined}>Ortho {ax.toUpperCase()} {ortho === ax ? 'on' : 'off'}</button>))}
          {measure && dims.length > 0 && <button className="wt-toggle measure-clear" onClick={() => setStretch((s) => !s)}
            title="Stretch: click an end of a dimension, move along its line, click to set"
            style={stretch ? { background: '#e5352b' } : undefined}>Stretch {stretch ? 'on' : 'off'}</button>}
          {dims.length > 0 && <button className="wt-toggle measure-clear" onClick={() => setDims([])}>Clear ({dims.length})</button>}
          <button className="wt-toggle" onClick={() => setSection((s) => s ? null : { axis: 'y', t: 0.3, flip: false, fill: true, profile: true })}
            title="Section cut: slice the building with a plane; cut solids show a dark poche"
            style={section ? { background: '#e5352b' } : { background: '#5a4a8a' }}>✂ {section ? 'Section on' : 'Section'}</button>
          {section && (['y', 'x', 'z'] as const).map((ax) => (
            <button key={ax} className="wt-toggle measure-clear" onClick={() => setSection((s) => s && { ...s, axis: ax })}
              title={ax === 'y' ? 'Horizontal cut (plan)' : ax === 'x' ? 'Vertical cut parallel to the long N face' : 'Vertical cut across the building'}
              style={section.axis === ax ? { background: '#e5352b' } : undefined}>{ax === 'y' ? 'Plan' : ax === 'x' ? 'Sect X' : 'Sect Z'}</button>))}
          {section && <input type="range" min={0} max={1} step={0.002} value={section.t} style={{ width: 180, verticalAlign: 'middle' }}
            title="Cut position" onChange={(e) => { const t = +e.target.value; setSection((s) => s && { ...s, t }); }} />}
          {section && <button className="wt-toggle measure-clear" onClick={() => setSection((s) => s && { ...s, flip: !s.flip })}
            title="Keep the other side of the cut">Flip</button>}
          {section && <button className="wt-toggle measure-clear" onClick={() => setSection((s) => s && { ...s, fill: !s.fill })}
            title="Solid poche on the cut faces" style={section.fill ? { background: '#e5352b' } : undefined}>Fill {section.fill ? 'on' : 'off'}</button>}
          {section && <button className="wt-toggle measure-clear" onClick={() => setSection((s) => s && { ...s, profile: !s.profile })}
            title="Cut profile lines" style={section.profile ? { background: '#e5352b' } : undefined}>Profile {section.profile ? 'on' : 'off'}</button>}
        </div>
      )}
      {!widget && <SunPanel onOpen={openSun} />}
      {!widget && <OpennessPanel built={built} apply={guiSet} />}
      {!widget && (
        <WalkthroughPanel ws={state.walk} setWs={setWalk} keys={wKeys} path={wPath}
          mode={wMode} setMode={setWMode} time={wTime} setTime={setWTime} />
      )}
    </div>
  );
}
