import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { BuildingConfig } from '../model/config';

/** Stations around the building (north = +x, east = +z). */
export type HumanStation = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';
export interface HumanSettings {
  station: HumanStation;
  /** eye height above ground (m) */
  eye: number;
  /** vertical field of view (deg) */
  fov: number;
  /** distance from the skin face (m) */
  dist: number;
  /** level horizon: no tilt (vertical lines stay vertical), view shifted up instead */
  level: boolean;
}
export const defaultHuman: HumanSettings = { station: 'E', eye: 1.6, fov: 60, dist: 30, level: true };

const DIRS: Record<HumanStation, [number, number]> = {
  N: [1, 0], NE: [1, 1], E: [0, 1], SE: [-1, 1], S: [-1, 0], SW: [-1, -1], W: [0, -1], NW: [1, -1],
};

/**
 * Eye-level camera. Drag = look around, WASD / arrows = walk (Shift = run), Q/E = lower/raise,
 * wheel = zoom (FOV). Station / settings changes reset the position.
 */
export function HumanRig({ cfg, hs }: { cfg: BuildingConfig; hs: HumanSettings }) {
  const set = useThree((s) => s.set);
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);
  const o = cfg.skin.outline;
  const key = JSON.stringify([hs, o]);

  const st = useRef({ yaw: 0, pitch: 0, keys: new Set<string>(), fov: hs.fov });

  const cam = useMemo(() => {
    const c = new THREE.PerspectiveCamera(hs.fov, size.width / size.height, 0.1, 3000);
    const cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2;
    const hx = (o.x1 - o.x0) / 2, hz = (o.z1 - o.z0) / 2;
    const [dx, dz] = DIRS[hs.station];
    const n = Math.hypot(dx, dz);
    // distance from the centre to the skin along the station direction, plus the requested gap
    const toFace = Math.min(dx ? hx / Math.abs(dx / n) : Infinity, dz ? hz / Math.abs(dz / n) : Infinity);
    const r = toFace + hs.dist;
    c.position.set(cx + (dx / n) * r, hs.eye, cz + (dz / n) * r);
    // face the building centre; tilt up to its mid-height unless the horizon is held level
    const look = new THREE.Vector3(cx - c.position.x, 0, cz - c.position.z);
    st.current.yaw = Math.atan2(-look.x, -look.z);
    st.current.pitch = hs.level ? 0 : Math.atan2(10 - hs.eye, look.length());
    st.current.fov = hs.fov;
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const apply = () => {
    cam.rotation.set(st.current.pitch, st.current.yaw, 0, 'YXZ');
    cam.fov = st.current.fov;
    cam.aspect = size.width / size.height;
    // level horizon: shift the frame up (architectural lens shift) so the horizon sits at the lower third
    if (hs.level) cam.setViewOffset(size.width, size.height, 0, -size.height / 6, size.width, size.height);
    else cam.clearViewOffset();
    cam.updateProjectionMatrix();
  };

  useLayoutEffect(() => {
    apply();
    set({ camera: cam, controls: null as never });
    (window as unknown as { __cam?: THREE.Camera }).__cam = cam;
    return () => { cam.clearViewOffset(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cam, size, set]);

  useEffect(() => {
    const el = gl.domElement;
    let drag: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      const k = (st.current.fov / 60) * 0.004;
      st.current.yaw += (e.clientX - drag.x) * k;
      st.current.pitch = THREE.MathUtils.clamp(st.current.pitch + (e.clientY - drag.y) * k, -1.2, 1.2);
      drag = { x: e.clientX, y: e.clientY };
    };
    const up = () => { drag = null; };
    const wheel = (e: WheelEvent) => { e.preventDefault(); st.current.fov = THREE.MathUtils.clamp(st.current.fov * (1 + e.deltaY * 0.001), 15, 100); };
    const isField = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
    const kd = (e: KeyboardEvent) => { if (!isField(e.target)) st.current.keys.add(e.code); };
    const ku = (e: KeyboardEvent) => st.current.keys.delete(e.code);
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
    el.addEventListener('wheel', wheel, { passive: false });
    addEventListener('keydown', kd); addEventListener('keyup', ku);
    return () => {
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up);
      el.removeEventListener('wheel', wheel); removeEventListener('keydown', kd); removeEventListener('keyup', ku);
      st.current.keys.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl]);

  useFrame((_, dt) => {
    const k = st.current.keys, has = (...c: string[]) => c.some((x) => k.has(x));
    const v = (has('ShiftLeft', 'ShiftRight') ? 6 : 1.4) * dt;          // walk 1.4 m/s, run 6 m/s
    const f = (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0);
    const s = (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0);
    const h = (has('KeyE') ? 1 : 0) - (has('KeyQ') ? 1 : 0);
    if (f || s) {
      const y = st.current.yaw;
      cam.position.x += (-Math.sin(y) * f + Math.cos(y) * s) * v;
      cam.position.z += (-Math.cos(y) * f - Math.sin(y) * s) * v;
    }
    if (h) cam.position.y = Math.max(0.3, cam.position.y + h * v);
    apply();
  });

  return null;
}
