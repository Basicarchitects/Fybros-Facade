import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, OrbitControls } from '@react-three/drei';
import { Leva } from 'leva';
import { buildBuilding, type BuildResult } from '../geometry/buildBuilding';
import { resolveConfig } from '../model/presets';
import { readState, writeState, type AppState } from '../model/urlState';
import type { BuildingConfig, ViewId } from '../model/config';
import { useGui } from './Gui';
import { CompareOverlay } from './CompareOverlay';

const widget = new URLSearchParams(location.search).get('widget') === '1';

declare global {
  interface Window { __ready?: boolean; __stats?: unknown; __scene?: THREE.Object3D }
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, cfg]);

  useLayoutEffect(() => {
    if (cam instanceof THREE.OrthographicCamera) {
      cam.left = -size.width / 2; cam.right = size.width / 2; cam.top = size.height / 2; cam.bottom = -size.height / 2;
    } else cam.aspect = size.width / size.height;
    cam.updateProjectionMatrix();
    set({ camera: cam });
  }, [cam, size, set]);

  if (view === 'master') return null;
  const target: [number, number, number] = view === 'orbit' ? cfg.camera.master.target : [c.x, c.y, c.z];
  return <OrbitControls makeDefault camera={cam} target={target} enableRotate={view === 'orbit'} />;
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
      const l = new THREE.LineSegments(mesh.userData.outline ?? new THREE.EdgesGeometry(mesh.geometry, 25), mat);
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
      <primitive object={markers} />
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
      <hemisphereLight args={[0xffffff, 0x8a8a8a, style === 'sketch' ? 1.6 : 0.15]} />
      <directionalLight
        position={[60, 80, 10]}
        intensity={style === 'sketch' ? 1.4 : 1.8}
        castShadow={style === 'realistic'}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-40} shadow-camera-right={40} shadow-camera-top={40} shadow-camera-bottom={-40}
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
  useGui(state, setState, built);

  // master view is letterboxed to the reference image aspect so the overlay registers 1:1
  const [win, setWin] = useState({ w: innerWidth, h: innerHeight });
  useEffect(() => {
    const f = () => setWin({ w: innerWidth, h: innerHeight });
    addEventListener('resize', f);
    return () => removeEventListener('resize', f);
  }, []);
  const lock = state.view === 'master';
  const a = cfg.camera.master.aspect;
  const box = lock
    ? win.w / win.h > a ? { w: win.h * a, h: win.h } : { w: win.w, h: win.w / a }
    : { w: win.w, h: win.h };

  return (
    <div className="stage">
      <Leva hidden={widget} collapsed={false} titleBar={{ title: 'Fybros facade' }} />
      <div className="viewport" style={{ width: box.w, height: box.h }}>
        <Canvas
          dpr={widget ? 1 : [1, 2]}
          shadows={state.style === 'realistic'}
          gl={{ antialias: true, preserveDrawingBuffer: true }}
          style={{ background: state.style === 'realistic' ? '#dfe3e6' : '#ffffff' }}
        >
          <CameraRig view={state.view} cfg={cfg} />
          <Lights style={state.style} />
          <Scene state={state} built={built} />
          {state.style === 'realistic' && <Environment files="env/sky_1k.hdr" environmentIntensity={0.45} />}
        </Canvas>
        {state.compare && lock && <CompareOverlay src={cfg.camera.master.refImage} opacity={state.refOpacity} />}
      </div>
    </div>
  );
}
