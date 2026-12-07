import * as THREE from 'three';
import type { BuildingConfig } from '../model/config';
import { evalPerimeter } from './perimeter';
import { FLAP_SEGS } from './jaali';
import type { SkinLayout } from './skin';

/**
 * Punched-disc facade: every round punch keeps its disc, hinged on the top edge and tilted out.
 * The tilt follows a field of big soft circles over each face, so the discs catch the sky / sun
 * differently and the circles read as a picture in light (like kinetic "pixel" metal screens).
 */
const hash = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const smooth = (e0: number, e1: number, x: number) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/** 0..1: inside one of the big circles (jittered grid, 7 m cells, radius 1.6–3.2 m, soft 0.8 m edge) */
export function flapField(u: number, y: number): number {
  const C = 7, i0 = Math.floor(u / C), j0 = Math.floor(y / C);
  let v = 0;
  for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) {
    const cx = (i + 0.2 + 0.6 * hash(i, j)) * C, cy = (j + 0.2 + 0.6 * hash(j + 17, i)) * C, r = 1.6 + 1.6 * hash(i + 5, j + 9);
    const d = Math.hypot(u - cx, y - cy);
    v = Math.max(v, 1 - smooth(r - 0.8, r, d), 0.55 * (1 - smooth(0.12, 0.35, Math.abs(d - r - 0.9))));   // disc + a thin halo ring
  }
  return v;
}

export function buildFlaps(cfg: BuildingConfig, layout: SkinLayout, mat: THREE.Material): THREE.Object3D | null {
  const J = cfg.skin.apertures.jaali;
  if (!J?.enabled || J.pattern !== 'flap' || !cfg.skin.showHoles) return null;
  const items: { m: THREE.Matrix4 }[] = [];
  const up = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), P = new THREE.Vector3(), N = new THREE.Vector3();
  for (const piece of layout.pieces) for (const h of piece.holes) {
    if (h.length !== FLAP_SEGS) continue;                                  // clipped at the frame: no disc
    let cu = 0, cy = 0;
    for (const [u, y] of h) { cu += u; cy += y; }
    cu /= h.length; cy /= h.length;
    const r = Math.hypot(h[0][0] - cu, h[0][1] - cy) * 0.97;
    const seg = piece.column.seg, p0 = evalPerimeter(layout.perimeter, cu, seg), p1 = evalPerimeter(layout.perimeter, cu + 0.01, seg);
    N.set(p0.nx, 0, p0.nz).normalize();
    X.set(p1.x - p0.x, 0, p1.z - p0.z).normalize();
    const th = THREE.MathUtils.degToRad(6 + 74 * flapField(cu, cy));       // 6° (nearly shut, dark) … 80° (open, catches the sky)
    const D = new THREE.Vector3().copy(up).multiplyScalar(-Math.cos(th)).addScaledVector(N, Math.sin(th));   // hinge → disc centre
    P.set(p0.x, cy + r, p0.z).addScaledVector(D, r).addScaledVector(N, 0.004);
    Y.copy(D).negate(); Z.crossVectors(X, Y).normalize();
    items.push({ m: new THREE.Matrix4().makeBasis(X.clone().multiplyScalar(r), Y.clone().multiplyScalar(r), Z.clone().multiplyScalar(r)).setPosition(P) });
  }
  if (!items.length) return null;
  const g = new THREE.CircleGeometry(1, 18);
  // discs: the same bronze, polished on the punched face so the tilt shows as light and dark
  let dm = mat;
  if (mat instanceof THREE.MeshStandardMaterial) { const m = mat.clone(); m.roughness = 0.16; m.metalness = 0.95; m.color.multiplyScalar(1.6); m.envMapIntensity = 1.6; dm = m; }
  const mesh = new THREE.InstancedMesh(g, dm, items.length);
  items.forEach((it, i) => mesh.setMatrixAt(i, it.m));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.name = 'SkinFlaps';
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}
