import * as THREE from 'three';
import type { BuildingConfig } from './config';

/** glass solar transmittance applied to the beam that reaches the floor */
export const TAU_GLASS = 0.5;
export const CELL = 0.12;           // m — heat-print resolution
export const STEP_H = 0.25;         // h — integration step for "since sunrise"
export const H0 = 5.5, H1 = 19;     // clock range of the study

export interface Grid { x0: number; z0: number; nx: number; nz: number; cell: number; mask: Uint8Array }
export interface Soup { pos: Float32Array; idx: Uint32Array }
export interface HeatInputs { skin: Soup | null; rest: Soup | null; grid: Grid; floors: number[] }

/** worker protocol */
export type HeatRequest = { type: 'req'; id: number; month: number; day: number; level: number; hour: number };
export type HeatResult = {
  type: 'res'; id: number; final: boolean; progress: string;
  nowOn: Uint8Array; nowOff: Uint8Array; qNow: number;
  accOn: Float32Array | null; accOff: Float32Array | null;
};

/** merge meshes into one world-space indexed triangle soup (positions only) */
function mergeWorld(meshes: THREE.Mesh[]): Soup | null {
  let nv = 0, ni = 0;
  for (const m of meshes) { const g = m.geometry; nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  if (!nv) return null;
  const pos = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const m of meshes) {
    m.updateWorldMatrix(true, false);
    const e = m.matrixWorld.elements, g = m.geometry, p = g.attributes.position as THREE.BufferAttribute;
    const src = p.array as ArrayLike<number>, stride = (p as unknown as { data?: { stride: number } }).data?.stride ?? 3;
    const off = (p as unknown as { offset?: number }).offset ?? 0;
    for (let i = 0; i < p.count; i++) {
      const k = i * stride + off, x = src[k], y = src[k + 1], z = src[k + 2], o = (ov + i) * 3;
      pos[o] = e[0] * x + e[4] * y + e[8] * z + e[12];
      pos[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      pos[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    if (g.index) { const ia = g.index.array; for (let i = 0; i < ia.length; i++) idx[oi + i] = ia[i] + ov; oi += ia.length; }
    else { for (let i = 0; i < p.count; i++) idx[oi + i] = i + ov; oi += p.count; }
    ov += p.count;
  }
  return { pos, idx };
}

function insideRounded(x: number, z: number, o: { x0: number; x1: number; z0: number; z1: number; r: number | number[] }) {
  const r = typeof o.r === 'number' ? o.r : Math.min(...o.r);
  if (x < o.x0 || x > o.x1 || z < o.z0 || z > o.z1) return false;
  const cx = Math.min(Math.max(x, o.x0 + r), o.x1 - r), cz = Math.min(Math.max(z, o.z0 + r), o.z1 - r);
  return (x - cx) ** 2 + (z - cz) ** 2 <= r * r;
}

/** occluders split into skin (the jaali) and everything else; glass and site excluded */
export function buildHeatInputs(root: THREE.Object3D, cfg: BuildingConfig): HeatInputs {
  const skin: THREE.Mesh[] = [], rest: THREE.Mesh[] = [];
  const layer = (o: THREE.Object3D) => { let p: THREE.Object3D | null = o; while (p && p.parent && p.parent.name !== 'Fybros') p = p.parent; return p?.name ?? ''; };
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || m.name.startsWith('__')) return;
    const mat = m.material as THREE.Material;
    const L = layer(m);
    if (L === 'Site' || /glass/i.test(mat?.name ?? '') || (mat && mat.transparent && mat.opacity < 0.9)) return;
    (L === 'Skin' ? skin : rest).push(m);
  });
  const gl = cfg.floors.glassLine;
  const nx = Math.ceil((gl.x1 - gl.x0) / CELL), nz = Math.ceil((gl.z1 - gl.z0) / CELL);
  const mask = new Uint8Array(nx * nz);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++)
    mask[i * nz + j] = insideRounded(gl.x0 + (i + 0.5) * CELL, gl.z0 + (j + 0.5) * CELL, gl as never) ? 1 : 0;
  return { skin: mergeWorld(skin), rest: mergeWorld(rest), grid: { x0: gl.x0, z0: gl.z0, nx, nz, cell: CELL, mask }, floors: cfg.floors.slabs.map((s) => s[1]) };
}
