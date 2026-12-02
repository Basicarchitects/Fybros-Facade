/// <reference lib="webworker" />
/**
 * Heat-print ray tracer, off the main thread.
 * For each floor cell and sun position: is the sun visible through the glass,
 * without the skin (off) and with the skin (on)? Results are cached per step.
 */
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { dni, sunAt } from './solar';
import { H0, STEP_H, TAU_GLASS, type Grid, type HeatInputs, type HeatRequest, type HeatResult, type Soup } from './heatEngine';

let skin: MeshBVH | null = null, rest: MeshBVH | null = null, grid: Grid | null = null, floors: number[] = [];
const cache = new Map<string, { on: Uint8Array; off: Uint8Array; q: number }>();
let latest: HeatRequest | null = null, running = false;

const bvh = (s: Soup | null) => {
  if (!s) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(s.pos, 3));
  g.setIndex(new THREE.BufferAttribute(s.idx, 1));
  return new MeshBVH(g, { maxLeafTris: 8 });
};

const ray = new THREE.Ray(), dir = new THREE.Vector3();
function lit(month: number, day: number, level: number, hour: number) {
  const key = `${month}|${day}|${level}|${hour.toFixed(3)}`;
  const c = cache.get(key); if (c) return c;
  const g = grid!, n = g.nx * g.nz;
  const on = new Uint8Array(n), off = new Uint8Array(n);
  const s = sunAt(month, day, hour);
  const q = dni(month, s) * Math.sin(s.alt);
  if (q > 0) {
    const y = floors[level] + 0.03;
    dir.set(...s.dir); ray.direction.copy(dir);
    for (let i = 0; i < g.nx; i++) for (let j = 0; j < g.nz; j++) {
      const k = i * g.nz + j; if (!g.mask[k]) continue;
      ray.origin.set(g.x0 + (i + 0.5) * g.cell, y, g.z0 + (j + 0.5) * g.cell);
      if (rest && rest.raycastFirst(ray, THREE.DoubleSide, 0, 300)) continue;
      off[k] = 1;
      if (!skin || !skin.raycastFirst(ray, THREE.DoubleSide, 0, 300)) on[k] = 1;
    }
  }
  const r = { on, off, q };
  if (cache.size > 800) cache.clear();
  cache.set(key, r);
  return r;
}
const yieldNow = () => new Promise((r) => setTimeout(r, 0));

async function pump() {
  if (running) return; running = true;
  try {
    while (latest) {
      const req = latest; latest = null;
      const { month, day, level, hour, id } = req;
      const hNow = Math.round(hour * 12) / 12;
      const now = lit(month, day, level, hNow);
      const post = (final: boolean, progress: string, accOn: Float32Array | null, accOff: Float32Array | null) => {
        const msg: HeatResult = { type: 'res', id, final, progress, nowOn: now.on.slice(), nowOff: now.off.slice(), qNow: now.q * TAU_GLASS, accOn, accOff };
        (self as unknown as Worker).postMessage(msg, [msg.nowOn.buffer, msg.nowOff.buffer, ...(accOn ? [accOn.buffer, accOff!.buffer] : [])]);
      };
      post(false, '', null, null);                                     // "now" answers first
      const steps: number[] = [];
      for (let h = H0; h <= hour + 1e-6; h += STEP_H) steps.push(+h.toFixed(3));
      const n = grid!.nx * grid!.nz, accOn = new Float32Array(n), accOff = new Float32Array(n);
      let superseded = false, k = 0;
      for (const h of steps) {
        const fresh = !cache.has(`${month}|${day}|${level}|${h.toFixed(3)}`);
        const p = lit(month, day, level, h);
        if (p.q > 0) { const e = p.q * TAU_GLASS * STEP_H / 1000; for (let i = 0; i < n; i++) { if (p.off[i]) accOff[i] += e; if (p.on[i]) accOn[i] += e; } }
        k++;
        if (fresh) { await yieldNow(); if (latest) { superseded = true; break; } if (k % 4 === 0) post(false, `tracing ${k}/${steps.length}`, null, null); }
      }
      if (!superseded) post(true, '', accOn, accOff);
    }
  } finally { running = false; }
}

self.onmessage = (e: MessageEvent) => {
  const m = e.data as ({ type: 'init' } & HeatInputs) | HeatRequest;
  if (m.type === 'init') { skin = bvh(m.skin); rest = bvh(m.rest); grid = m.grid; floors = m.floors; cache.clear(); return; }
  latest = m; pump();
};
