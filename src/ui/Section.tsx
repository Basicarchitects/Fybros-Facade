import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';

/** Section cut (user 2026-12-10): one clipping plane through the building only (site/trees stay whole).
 *  fill: closed solids show a slightly translucent poché on the cut (back-face twin, 70 % opaque; user 2026-12-10).
 *  profile: the cut outline (plane ∩ every mesh) drawn as thick lines on the plane.
 *  Glass/transparent and already double-sided sheets are cut but not filled; they still get a profile line. */
export type SectionAxis = 'x' | 'y' | 'z';
export type SectionState = { axis: SectionAxis; t: number; flip: boolean; fill: boolean; profile: boolean };

const FILL = '#3a3a3a', FILL_OPACITY = 0.7, LINE = '#000000', LINE_PX = 2.2;
const visible = (o: THREE.Object3D | null): boolean => { for (; o; o = o.parent) if (!o.visible) return false; return true; };

/** plane ∩ triangles of every visible mesh under root → flat xyz segment list (world) */
function cutSegments(root: THREE.Object3D, plane: THREE.Plane): number[] {
  const out: number[] = [], lp = new THREE.Plane(), inv = new THREE.Matrix4(), mw = new THREE.Matrix4(), im = new THREE.Matrix4();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3(), bb = new THREE.Box3();
  root.updateMatrixWorld();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.name === 'SectionCap' || !visible(m)) return;
    const g = m.geometry, pos = g.getAttribute('position') as THREE.BufferAttribute, idx = g.index;
    if (!pos) return;
    if (!g.boundingBox) g.computeBoundingBox();
    const inst = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh) : null;
    const n = inst ? inst.count : 1, tri = idx ? idx.count : pos.count;
    for (let k = 0; k < n; k++) {
      mw.copy(m.matrixWorld);
      if (inst) { inst.getMatrixAt(k, im); mw.multiply(im); }
      inv.copy(mw).invert();
      lp.copy(plane).applyMatrix4(inv);
      if (!bb.copy(g.boundingBox!).intersectsPlane(lp)) continue;
      for (let i = 0; i + 2 < tri; i += 3) {
        const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
        a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
        const da = lp.distanceToPoint(a), db = lp.distanceToPoint(b), dc = lp.distanceToPoint(c);
        if ((da > 0 && db > 0 && dc > 0) || (da < 0 && db < 0 && dc < 0)) continue;
        let hits = 0;
        for (const [u, v, du, dv] of [[a, b, da, db], [b, c, db, dc], [c, a, dc, da]] as const) {
          if ((du > 0) === (dv > 0) || du === dv) continue;
          p.copy(u).lerp(v, du / (du - dv)).applyMatrix4(mw);
          out.push(p.x, p.y, p.z); hits++;
          if (hits === 2) break;
        }
        if (hits === 1) out.length -= 3;
      }
    }
  });
  return out;
}

export function SectionCut({ root, s }: { root: THREE.Object3D; s: SectionState }) {
  const { gl, scene, size, invalidate } = useThree();
  const plane = useMemo(() => new THREE.Plane(), []);
  const bbox = useMemo(() => new THREE.Box3().setFromObject(root), [root]);
  const capsRef = useRef<{ c: THREE.Mesh; bb: THREE.Box3 }[]>([]);
  const lineMat = useMemo(() => new LineMaterial({ color: LINE, linewidth: LINE_PX, worldUnits: false }), []);
  useEffect(() => { lineMat.resolution.set(size.width, size.height); invalidate(); }, [size, lineMat, invalidate]);

  // plane position: t (0..1) across the building's bounding box; keeps the low side (plan = below the cut), flip = other side
  useEffect(() => {
    const i = { x: 0, y: 1, z: 2 }[s.axis];
    const lo = bbox.min.getComponent(i), hi = bbox.max.getComponent(i), p = lo + (hi - lo) * s.t;
    plane.set(new THREE.Vector3().setComponent(i, s.flip ? 1 : -1), s.flip ? -p : p);
    for (const { c, bb } of capsRef.current) c.visible = bb.intersectsPlane(plane);
    invalidate();
  }, [s.axis, s.t, s.flip, bbox, plane, invalidate]);

  // profile lines: recomputed when the cut moves (debounced so slider drags stay smooth)
  useEffect(() => {
    if (!s.profile) return;
    let line: LineSegments2 | null = null;
    const id = setTimeout(() => {
      const seg = cutSegments(root, plane);
      if (!seg.length) return;
      const g = new LineSegmentsGeometry().setPositions(seg);
      line = new LineSegments2(g, lineMat);
      line.name = 'SectionProfile'; line.renderOrder = 10;
      scene.add(line); invalidate();
    }, 60);
    return () => { clearTimeout(id); if (line) { scene.remove(line); line.geometry.dispose(); invalidate(); } };
  }, [s.profile, s.axis, s.t, s.flip, root, plane, lineMat, scene, invalidate]);

  useEffect(() => {
    gl.localClippingEnabled = true;
    const saved = new Map<THREE.Material, { clip: THREE.Plane[] | null; cs: boolean; side: THREE.Side }>();
    // fill: a translucent back-face twin of each closed solid; back faces only show through the cut
    const capMat = new THREE.MeshBasicMaterial({ color: FILL, side: THREE.BackSide, transparent: true, opacity: FILL_OPACITY,
      depthWrite: false, clippingPlanes: [plane], polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
    const caps: THREE.Mesh[] = [], hosts: THREE.Mesh[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh && !(o as THREE.Line).isLine && !(o as THREE.Points).isPoints) return;
      const mats = ([] as THREE.Material[]).concat(m.material as THREE.Material | THREE.Material[]);
      for (const mat of mats) {
        if (!mat || saved.has(mat)) continue;
        saved.set(mat, { clip: mat.clippingPlanes, cs: mat.clipShadows, side: mat.side });
        mat.clippingPlanes = [plane]; mat.clipShadows = true; mat.needsUpdate = true;
      }
      if (!s.fill || !m.isMesh || m.name === 'SectionCap') return;
      // app materials are all DoubleSide: fill every opaque mesh
      const solid = mats.every((mat) => mat && !mat.transparent && !((mat as THREE.MeshPhysicalMaterial).transmission > 0));
      // host shows front faces only, so its own back faces don't hide the cap; the cap sits a hair behind, so faces
      // touching a neighbour (flooring on slab) stay clean
      if (solid) { hosts.push(m); for (const mat of mats) mat.side = THREE.FrontSide; }
    });
    for (const m of hosts) {
      const inst = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh) : null;
      let cap: THREE.Mesh;
      if (inst) { const ic = new THREE.InstancedMesh(inst.geometry, capMat, inst.count); ic.instanceMatrix = inst.instanceMatrix; cap = ic; }
      else cap = new THREE.Mesh(m.geometry, capMat);
      cap.name = 'SectionCap'; cap.raycast = () => {}; cap.renderOrder = 5; cap.castShadow = cap.receiveShadow = false;
      m.add(cap); caps.push(cap);
    }
    // only meshes the plane actually cuts show a cap
    capsRef.current = caps.map((c) => ({ c, bb: new THREE.Box3().setFromObject(c.parent!) }));
    for (const { c, bb } of capsRef.current) c.visible = bb.intersectsPlane(plane);
    invalidate();
    return () => {
      capsRef.current = [];
      for (const c of caps) c.removeFromParent();
      capMat.dispose();
      for (const [mat, v] of saved) { mat.clippingPlanes = v.clip; mat.clipShadows = v.cs; mat.side = v.side; mat.needsUpdate = true; }
      invalidate();
    };
  }, [root, gl, plane, s.fill, invalidate]);

  return null;
}
