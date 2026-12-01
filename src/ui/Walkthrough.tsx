import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { CameraPath, NEAR, clipCheck, type ClipHit, type WalkSettings } from '../model/walkthrough';
import type { Vec3 } from '../model/config';

export type WalkMode = 'off' | 'scrub' | 'play' | 'webm' | 'record';

/** Imperative bridge between the DOM panel / headless driver and the R3F canvas. */
export interface WalkBridge {
  /** renders frame i of the current path (deterministic) and returns the canvas holding it */
  renderFrame?: (i: number) => Promise<HTMLCanvasElement>;
  /** resolves once the canvas is at the recording size and the scene is ready */
  ready?: () => Promise<void>;
  /** the viewer's current camera (orbit / master), for "add key from current view" */
  currentView?: () => { position: Vec3; target: Vec3; fov: number };
  clip?: (path: CameraPath) => ClipHit[];
  canvas?: () => HTMLCanvasElement;
}
export const walkBridge: WalkBridge = {};

const r3 = (v: THREE.Vector3): Vec3 => [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)];
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Always mounted: lets the panel read the current view and run the clip check. */
export function WalkProbe({ masterTarget }: { masterTarget: Vec3 }) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    walkBridge.currentView = () => {
      const { camera, controls } = get();
      const c = camera as THREE.PerspectiveCamera;
      const tgt = (controls as unknown as { target?: THREE.Vector3 } | null)?.target;
      const target = tgt ? r3(tgt) : (() => {
        // no orbit controls (master view): 30 m ahead along the view direction, or the master target
        const d = new THREE.Vector3();
        c.getWorldDirection(d);
        return masterTarget ?? r3(c.position.clone().addScaledVector(d, 30));
      })();
      return { position: r3(c.position), target, fov: +(c.fov ?? 45).toFixed(2) };
    };
    walkBridge.clip = (path) => clipCheck(path, get().scene);
    walkBridge.canvas = () => get().gl.domElement;
  }, [get, masterTarget]);
  return null;
}

interface RigProps {
  path: CameraPath;
  ws: WalkSettings;
  mode: WalkMode;
  time: number;
  onTime: (t: number) => void;
  onEnd: () => void;
}

/** Camera driven by the walkthrough path (replaces the orbit/master rig while active). */
export function WalkthroughRig({ path, ws, mode, time, onTime, onEnd }: RigProps) {
  const { set, size, gl, scene, setFrameloop, advance, get } = useThree();
  const cam = useMemo(() => new THREE.PerspectiveCamera(45, 16 / 9, NEAR, 3000), []);
  const tRef = useRef(time);
  const lastReport = useRef(0);

  useLayoutEffect(() => {
    cam.aspect = size.width / size.height;
    cam.updateProjectionMatrix();
    set({ camera: cam });
  }, [cam, size, set]);

  // scrub: follow the timeline cursor
  useEffect(() => {
    if (mode === 'scrub') { tRef.current = time; path.apply(time, cam); }
  }, [mode, time, path, cam]);

  // play / webm: real time
  useEffect(() => { if (mode === 'play' || mode === 'webm') { tRef.current = mode === 'webm' ? 0 : time >= path.duration ? 0 : time; } },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode]);
  useFrame((_, dt) => {
    if (mode !== 'play' && mode !== 'webm') return;
    tRef.current = Math.min(tRef.current + Math.min(dt, 0.1), path.duration);
    path.apply(tRef.current, cam);
    if (performance.now() - lastReport.current > 100 || tRef.current >= path.duration) { lastReport.current = performance.now(); onTime(tRef.current); }
    if (tRef.current >= path.duration) onEnd();
  });

  // record: the clock is paused; frames are stepped explicitly, time = frame / fps
  useEffect(() => {
    if (mode !== 'record') return;
    setFrameloop('never');
    let pt: import('three-gpu-pathtracer').WebGLPathTracer | null = null;
    let acc: Float32Array | null = null;
    const out = document.createElement('canvas');
    const ctx = out.getContext('2d', { willReadFrequently: true })!;
    let frameNo = 0;
    let restoreBg = false;

    const renderAt = (t: number) => {
      path.apply(Math.min(Math.max(t, 0), path.duration), cam);
      advance(++frameNo / ws.fps, true);                           // runs useFrame + the effect composer (seconds)
    };

    const renderHQ = async (t: number) => {
      if (!pt) {
        const { WebGLPathTracer } = await import('three-gpu-pathtracer');
        pt = new WebGLPathTracer(gl);
        pt.renderDelay = 0; pt.fadeDuration = 0; pt.minSamples = 1; pt.dynamicLowRes = false; pt.rasterizeScene = false;
        pt.tiles.set(1, 1);
        pt.bounces = 5;
        // the shader sky and edge overlays have no path-traced equivalent
        const hidden: THREE.Object3D[] = [];
        scene.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.Material | undefined;
          if (o.name.startsWith('__') || (m && (m as THREE.ShaderMaterial).isShaderMaterial) || (o as THREE.LineSegments).isLineSegments || (o as THREE.Points).isPoints) { if (o.visible) hidden.push(o); }
        });
        hidden.forEach((o) => (o.visible = false));
        // the sky is a shader dome (hidden above): show the HDR environment as the traced background instead
        if (!scene.background && scene.environment) { scene.background = scene.environment; restoreBg = true; }
        path.apply(t, cam);
        pt.setScene(scene, cam);                                   // sync BVH build (async needs a worker)
        hidden.forEach((o) => (o.visible = true));
      }
      path.apply(Math.min(Math.max(t, 0), path.duration), cam);
      pt.updateCamera();
      pt.reset();
      // the first sample triggers the (async) shader compile and is skipped; keep sampling until N have landed
      const compiling = () => (pt as unknown as { isCompiling: boolean }).isCompiling;
      for (let guard = 0; pt.samples < ws.hqSamples && guard < ws.hqSamples * 4 + 4000; guard++) {
        gl.setRenderTarget(null);                                   // the composer may leave its buffer bound
        pt.renderSample();
        if (compiling()) await new Promise((r) => setTimeout(r, 30));
      }
      if (pt.samples < ws.hqSamples) throw new Error(`path tracer reached ${pt.samples}/${ws.hqSamples} samples`);
    };

    walkBridge.ready = async () => {
      for (let k = 0; k < 600; k++) {
        const c = gl.domElement;
        if (c.width === ws.width && c.height === ws.height && window.__ready) { advance(0, true); return; }
        await nextFrame();
        advance(k / 60, true);                                      // let resize / suspense settle while paused
      }
      throw new Error(`canvas never reached ${ws.width}×${ws.height} (is ${gl.domElement.width}×${gl.domElement.height})`);
    };

    walkBridge.renderFrame = async (i: number) => {
      const t = i / ws.fps;
      if (ws.hq) { await renderHQ(t); return gl.domElement; }
      if (!ws.motionBlur || ws.subframes < 2) { renderAt(t); return gl.domElement; }
      // motion blur: average subframes spread over the shutter interval, centred on the frame time
      const W = gl.domElement.width, H = gl.domElement.height, S = ws.subframes;
      if (out.width !== W || out.height !== H) { out.width = W; out.height = H; acc = null; }
      acc = acc && acc.length === W * H * 4 ? acc : new Float32Array(W * H * 4);
      acc.fill(0);
      for (let k = 0; k < S; k++) {
        renderAt(t + ((k + 0.5) / S - 0.5) * (ws.shutter / ws.fps));
        ctx.drawImage(gl.domElement, 0, 0);
        const d = ctx.getImageData(0, 0, W, H).data;
        for (let j = 0; j < d.length; j++) acc[j] += d[j];
      }
      const img = ctx.createImageData(W, H);
      for (let j = 0; j < acc.length; j++) img.data[j] = Math.round(acc[j] / S);
      ctx.putImageData(img, 0, 0);
      return out;
    };

    return () => {
      walkBridge.renderFrame = undefined;
      walkBridge.ready = undefined;
      setFrameloop('always');
      if (restoreBg) scene.background = null;
      pt?.dispose?.();
    };
  }, [mode, path, ws, cam, gl, scene, setFrameloop, advance, get]);

  return null;
}

/** canvas → PNG blob */
export function canvasBlob(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'));
}
