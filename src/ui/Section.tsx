import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';

/** Section cut (user 2026-12-10): one clipping plane through the building only (site/trees stay whole).
 *  Closed solids show a flat poché on the cut: back faces seen through the cut are drawn in the darkened
 *  material colour, so RCC slabs, beams, columns, core walls read as solid cut faces. Glass/transparent and
 *  already double-sided sheets are cut but not filled. */
export type SectionAxis = 'x' | 'y' | 'z';
export type SectionState = { axis: SectionAxis; t: number; flip: boolean };

type Saved = { side: THREE.Side; obc: THREE.Material['onBeforeCompile']; key: THREE.Material['customProgramCacheKey']; clip: THREE.Plane[] | null; cs: boolean };

export function SectionCut({ root, s }: { root: THREE.Object3D; s: SectionState }) {
  const { gl, invalidate } = useThree();
  const plane = useMemo(() => new THREE.Plane(), []);
  const bbox = useMemo(() => new THREE.Box3().setFromObject(root), [root]);

  // plane position: t (0..1) across the building's bounding box; keeps the low side (plan = below the cut), flip = other side
  useEffect(() => {
    const i = { x: 0, y: 1, z: 2 }[s.axis];
    const lo = bbox.min.getComponent(i), hi = bbox.max.getComponent(i), p = lo + (hi - lo) * s.t;
    const n = new THREE.Vector3().setComponent(i, s.flip ? 1 : -1);
    plane.set(n, s.flip ? -p : p);
    invalidate();
  }, [s.axis, s.t, s.flip, bbox, plane, invalidate]);

  useEffect(() => {
    gl.localClippingEnabled = true;
    const saved = new Map<THREE.Material, Saved>();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh && !(o as THREE.Line).isLine && !(o as THREE.Points).isPoints) return;
      for (const mat of ([] as THREE.Material[]).concat(m.material as THREE.Material | THREE.Material[])) {
        if (!mat || saved.has(mat)) continue;
        saved.set(mat, { side: mat.side, obc: mat.onBeforeCompile, key: mat.customProgramCacheKey, clip: mat.clippingPlanes, cs: mat.clipShadows });
        mat.clippingPlanes = [plane]; mat.clipShadows = true;
        const phys = mat as THREE.MeshPhysicalMaterial;
        const fill = m.isMesh && mat.side === THREE.FrontSide && !mat.transparent && !(phys.transmission > 0);
        if (fill) {
          const c = ((mat as THREE.MeshStandardMaterial).color?.clone() ?? new THREE.Color('#888')).multiplyScalar(0.55);
          const cap = `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
          const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey.bind(mat);
          mat.side = THREE.DoubleSide;
          mat.onBeforeCompile = (sh, r) => {
            prev.call(mat, sh, r);
            sh.fragmentShader = sh.fragmentShader.replace(/}\s*$/, `  if (!gl_FrontFacing) gl_FragColor = vec4(${cap}, 1.0);\n}`);
          };
          mat.customProgramCacheKey = () => prevKey() + '|secCap' + cap;
        }
        mat.needsUpdate = true;
      }
    });
    invalidate();
    return () => {
      for (const [mat, v] of saved) {
        mat.side = v.side; mat.onBeforeCompile = v.obc; mat.customProgramCacheKey = v.key; mat.clippingPlanes = v.clip; mat.clipShadows = v.cs; mat.needsUpdate = true;
      }
      invalidate();
    };
  }, [root, gl, plane, invalidate]);

  return null;
}
