import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';

/** Dimension tool (user 2026-12-08): click two points on the model → distance in mm + ΔX/ΔY/ΔZ.
 *  Snaps to the nearest corner of the picked face (within 250 mm); hold Alt for a free point.
 *  Esc cancels the open dimension; dimensions stay until cleared. */
export type Dim = { a: THREE.Vector3; b: THREE.Vector3 };

const SNAP = 0.25;
const visible = (o: THREE.Object3D | null): boolean => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
const mm = (v: number) => Math.round(v * 1000).toLocaleString('en-IN');

/** ortho (user 2026-12-08): vertical only (Rhino Z = up). The 2nd point is the first surface met straight above/below
 *  the 1st point, on the side of the cursor pick: a plumb line to the perpendicular (horizontal) surface. */
type Grab = { i: number; end: 'a' | 'b'; dim: Dim };

export function MeasureTool({ root, dims, setDims, ortho, stretch }: { root: THREE.Object3D; dims: Dim[]; setDims: (f: (d: Dim[]) => Dim[]) => void; ortho?: 'x' | 'y' | 'z' | null; stretch?: boolean }) {
  const { camera, gl } = useThree();
  const [start, setStart] = useState<THREE.Vector3 | null>(null);
  const [grab, setGrab] = useState<Grab | null>(null);
  const [hover, setHover] = useState<THREE.Vector3 | null>(null);
  const ray = useMemo(() => new THREE.Raycaster(), []);
  const down = useRef<[number, number] | null>(null);

  useEffect(() => {
    const el = gl.domElement;
    const pick = (e: PointerEvent): THREE.Vector3 | null => {
      const r = el.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = ray.intersectObject(root, true).find((h) => (h.object as THREE.Mesh).isMesh && visible(h.object));
      if (!hit) return null;
      const p = hit.point.clone();
      if (e.altKey || !hit.face) return p;
      const m = hit.object as THREE.Mesh, pos = m.geometry.getAttribute('position');
      let best: THREE.Vector3 | null = null, bd = SNAP;
      for (const i of [hit.face.a, hit.face.b, hit.face.c]) {
        const v = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld), d = v.distanceTo(p);
        if (d < bd) { bd = d; best = v; }
      }
      return best ?? p;
    };
    /** Rhino X/Y/Z → three x / z / y */
    const plumb = (a: THREE.Vector3, p: THREE.Vector3, axis: 'x' | 'y' | 'z'): THREE.Vector3 => {
      const k = axis === 'x' ? 'x' : axis === 'y' ? 'z' : 'y';
      const dir = new THREE.Vector3(); dir[k] = p[k] >= a[k] ? 1 : -1;
      ray.set(a.clone().addScaledVector(dir, 0.002), dir);
      const hit = ray.intersectObject(root, true).find((h) => (h.object as THREE.Mesh).isMesh && visible(h.object));
      const out = a.clone(); out[k] = hit ? hit.point[k] : p[k];
      return out;
    };
    const second = (e: PointerEvent) => { const p = pick(e); return p && start && ortho ? plumb(start, p, ortho) : p; };
    /** stretch: the grabbed end slides along the dim's own line; a surface pick is projected onto it,
     *  else the point of the line closest to the cursor ray */
    const slide = (e: PointerEvent, g: Grab): THREE.Vector3 | null => {
      const fixed = g.end === 'a' ? g.dim.b : g.dim.a, dir = (g.end === 'a' ? g.dim.a : g.dim.b).clone().sub(fixed).normalize();
      const p = pick(e);   // also sets ray from the cursor
      if (p) return fixed.clone().addScaledVector(dir, p.clone().sub(fixed).dot(dir));
      const o = ray.ray.origin, r = ray.ray.direction, w = fixed.clone().sub(o), b = dir.dot(r), den = 1 - b * b;
      if (Math.abs(den) < 1e-6) return null;
      return fixed.clone().addScaledVector(dir, (b * r.dot(w) - dir.dot(w)) / den);
    };
    const nearEnd = (e: PointerEvent): Grab | null => {
      const r = el.getBoundingClientRect(), px = (v: THREE.Vector3) => { const s = v.clone().project(camera); return [(s.x + 1) / 2 * r.width + r.left, (1 - s.y) / 2 * r.height + r.top]; };
      let best: Grab | null = null, bd = 14;
      dims.forEach((dim, i) => (['a', 'b'] as const).forEach((end) => {
        const [x, y] = px(dim[end]), d = Math.hypot(e.clientX - x, e.clientY - y);
        if (d < bd) { bd = d; best = { i, end, dim }; }
      }));
      return best;
    };
    const onDown = (e: PointerEvent) => { down.current = [e.clientX, e.clientY]; };
    const onUp = (e: PointerEvent) => {
      const d0 = down.current; down.current = null;
      if (e.button !== 0 || !d0 || Math.hypot(e.clientX - d0[0], e.clientY - d0[1]) > 4) return;   // a drag = orbit, not a pick
      if (stretch) {
        if (!grab) { const g = nearEnd(e); if (g) setGrab(g); return; }
        const p = slide(e, grab);
        if (p) setDims((d) => d.map((x, i) => i === grab.i ? (grab.end === 'a' ? { a: p, b: x.b } : { a: x.a, b: p }) : x));
        setGrab(null); setHover(null);
        return;
      }
      const p = start ? second(e) : pick(e);
      if (!p) return;
      if (!start) setStart(p);
      else { setDims((d) => [...d, { a: start, b: p }]); setStart(null); }
    };
    const onMove = (e: PointerEvent) => { if (stretch ? grab : start) setHover(stretch && grab ? slide(e, grab) : second(e)); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setStart(null); setGrab(null); setHover(null); } };
    el.addEventListener('pointerdown', onDown); el.addEventListener('pointerup', onUp); el.addEventListener('pointermove', onMove);
    window.addEventListener('keydown', onKey);
    el.style.cursor = 'crosshair';
    return () => {
      el.removeEventListener('pointerdown', onDown); el.removeEventListener('pointerup', onUp); el.removeEventListener('pointermove', onMove);
      window.removeEventListener('keydown', onKey); el.style.cursor = '';
    };
  }, [gl, camera, root, ray, start, setDims, ortho, stretch, grab, dims]);

  useEffect(() => { if (!stretch) setGrab(null); else setStart(null); setHover(null); }, [stretch]);

  return (
    <group>
      {dims.map((d, i) => grab && grab.i === i
        ? <DimLine key={i} live a={grab.end === 'a' ? hover ?? d.a : d.a} b={grab.end === 'b' ? hover ?? d.b : d.b} />
        : <DimLine key={i} a={d.a} b={d.b} />)}
      {!stretch && start && <Dot p={start} />}
      {!stretch && start && hover && <DimLine a={start} b={hover} live />}
    </group>
  );
}

function Dot({ p }: { p: THREE.Vector3 }) {
  return <mesh position={p} renderOrder={999}><sphereGeometry args={[0.06, 12, 8]} /><meshBasicMaterial color="#e5352b" depthTest={false} /></mesh>;
}

function DimLine({ a, b, live }: { a: THREE.Vector3; b: THREE.Vector3; live?: boolean }) {
  const line = useMemo(() => {
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]),
      new THREE.LineBasicMaterial({ color: live ? '#ff8a3d' : '#e5352b', depthTest: false, transparent: true }));
    l.renderOrder = 999;
    return l;
  }, [a, b, live]);
  useEffect(() => () => { line.geometry.dispose(); (line.material as THREE.Material).dispose(); }, [line]);
  const d = b.clone().sub(a), mid = a.clone().add(b).multiplyScalar(0.5);
  return (
    <group>
      <primitive object={line} />
      <Dot p={a} /><Dot p={b} />
      <Html position={mid} center zIndexRange={[900, 0]} style={{ pointerEvents: 'none' }}>
        <div className="dim-label">
          <b>{mm(d.length())} mm</b>
          <span>ΔX {mm(Math.abs(d.x))} · ΔZ {mm(Math.abs(d.z))} · height {mm(Math.abs(d.y))}</span>
        </div>
      </Html>
    </group>
  );
}

/** the kept dimensions while the tool is off */
export function DimsView({ dims }: { dims: Dim[] }) {
  return <group>{dims.map((d, i) => <DimLine key={i} a={d.a} b={d.b} />)}</group>;
}
