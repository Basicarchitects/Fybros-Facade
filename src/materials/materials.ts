import * as THREE from 'three';
import type { BuildingConfig, MaterialSpec, StyleId } from '../model/config';

export type MaterialKey = keyof BuildingConfig['materials'];
export type Materials = Record<MaterialKey, THREE.Material>;

/**
 * GRC (glass-fibre reinforced concrete) surface: fine cement grain + sparse pinholes + faint trowel
 * variation, as a tileable bump map (uv in metres, 1 tile = 0.5 m). Colour is untouched.
 */
let grcTex: THREE.Texture | null = null;
function grcBump(): THREE.Texture | null {
  if (grcTex) return grcTex;
  if (typeof document === 'undefined') return null;
  const N = 512, c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // low-frequency trowel variation (tileable: sum of periodic sines)
  const lf = (x: number, y: number) => 0.5 + 0.18 * Math.sin((2 * Math.PI * x) / N + 1.3) * Math.cos((4 * Math.PI * y) / N) + 0.12 * Math.sin((6 * Math.PI * (x + y)) / N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = Math.max(0, Math.min(1, lf(x, y) * 0.5 + 0.25 + (rnd() - 0.5) * 0.35));
    const i = (y * N + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';                       // pinholes (air voids)
  for (let k = 0; k < 900; k++) { ctx.beginPath(); ctx.arc(rnd() * N, rnd() * N, 0.6 + rnd() * 1.4, 0, Math.PI * 2); ctx.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);                                       // uv in metres → 0.5 m tile
  t.colorSpace = THREE.NoColorSpace;
  grcTex = t;
  return t;
}

/** Cast-in-situ concrete: warm grey mottling + fine grain + tie-holes on a 1.2 × 0.6 m formwork grid (uv in metres, tile 2.4 m). */
let concTex: THREE.Texture | null = null;
function concreteMap(): THREE.Texture | null {
  if (concTex) return concTex;
  if (typeof document === 'undefined') return null;
  const N = 1024, c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const P = (2 * Math.PI) / N;
  const lf = (x: number, y: number) => 0.55 * Math.sin(P * x + 0.7) * Math.cos(2 * P * y + 1.9) + 0.3 * Math.sin(3 * P * (x - y) + 0.4) + 0.25 * Math.cos(5 * P * x + 2 * P * y);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = 0.86 + 0.06 * lf(x, y) + (rnd() - 0.5) * 0.07;
    const i = (y * N + x) * 4;
    img.data[i] = Math.min(255, v * 255); img.data[i + 1] = Math.min(255, v * 251); img.data[i + 2] = Math.min(255, v * 243); img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  ctx.strokeStyle = 'rgba(70,66,60,0.18)'; ctx.lineWidth = 2;       // formwork panel joints
  for (let k = 0; k <= 2; k++) { ctx.beginPath(); ctx.moveTo(k * N / 2, 0); ctx.lineTo(k * N / 2, N); ctx.stroke(); }
  for (let k = 0; k <= 4; k++) { ctx.beginPath(); ctx.moveTo(0, k * N / 4); ctx.lineTo(N, k * N / 4); ctx.stroke(); }
  ctx.fillStyle = 'rgba(60,56,50,0.45)';                             // tie-holes
  for (let a = 0; a < 2; a++) for (let b = 0; b < 4; b++) for (const [dx, dy] of [[0.25, 0.5], [0.75, 0.5]]) {
    ctx.beginPath(); ctx.arc((a + dx) * N / 2, (b + dy) * N / 4, 5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = 'rgba(0,0,0,0.25)';                                // pinholes
  for (let k = 0; k < 2500; k++) { ctx.beginPath(); ctx.arc(rnd() * N, rnd() * N, 0.5 + rnd() * 1.2, 0, Math.PI * 2); ctx.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / 2.4, 1 / 2.4);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  concTex = t;
  return t;
}

function make(spec: MaterialSpec, style: StyleId, key: MaterialKey): THREE.Material {
  const color = new THREE.Color(spec.color);
  const transparent = spec.opacity !== undefined && spec.opacity < 1;
  const common = { color, transparent, opacity: spec.opacity ?? 1, side: THREE.DoubleSide };
  let m: THREE.Material;
  if (style === 'diagram') {
    m = new THREE.MeshBasicMaterial({ ...common, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  } else if (style === 'sketch') {
    // SketchUp-like: lambert shading, flat colours, edges drawn by the viewer
    m = new THREE.MeshLambertMaterial({ ...common, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  } else {
    // realistic context: corten boundary walls and a paved forecourt (as in the client render)
    if (key === 'wall') { common.color = new THREE.Color('#7e3f22'); spec = { ...spec, roughness: 0.85, metalness: 0.25 }; }
    if (key === 'ground') common.color = new THREE.Color('#a39f97');
    if (key === 'skin') { if (spec.color.toLowerCase() === '#ffa16f') common.color = new THREE.Color('#b35a2c');   // orange GRC as rendered; other colours (white GRC) kept
      spec = { ...spec, roughness: 0.9, metalness: 0 }; }          // GRC: same colour, matte mineral finish
    if (key === 'concrete' || key === 'volume' || key === 'slab') { common.color = new THREE.Color('#c9c5bc'); spec = { ...spec, roughness: 0.88, metalness: 0 }; }
    if (key === 'slabEdge') { common.color = new THREE.Color('#c9c5bc'); spec = { ...spec, roughness: 0.88, metalness: 0 }; }   // cast concrete, not white (user 2026-12-07)
    if (key === 'glass') { common.color = new THREE.Color('#4f5a63'); spec = { ...spec, roughness: 0.03, metalness: 0.25 }; }   // dark reflective
    m = new THREE.MeshPhysicalMaterial({
      ...common,
      roughness: spec.roughness,
      metalness: spec.metalness,
      clearcoat: key === 'signage' ? 0.8 : 0,
      envMapIntensity: 1,
    });
  }
  if (key === 'skin' && style !== 'diagram') {                // GRC grain on the facade
    const b = grcBump();
    if (b) { (m as THREE.MeshLambertMaterial).bumpMap = b; (m as THREE.MeshLambertMaterial).bumpScale = style === 'sketch' ? 0.6 : 1.2; }
  }
  if ((key === 'slabEdge' || key === 'concrete' || key === 'volume' || key === 'slab') && style === 'realistic') {
    const t = concreteMap();
    const g = grcBump();
    if (t) (m as THREE.MeshPhysicalMaterial).map = t;
    if (g) { (m as THREE.MeshPhysicalMaterial).bumpMap = g; (m as THREE.MeshPhysicalMaterial).bumpScale = 0.8; }
  }
  if (key === 'catwalk' && style !== 'diagram') {           // perforated SS deck: holes cut by alpha test
    const a = perforationMap();
    if (a) { const mm = m as THREE.MeshPhysicalMaterial; mm.alphaMap = a; mm.alphaTest = 0.5; }
  }
  m.name = spec.name;
  if (transparent) (m as THREE.MeshBasicMaterial).depthWrite = false;
  return m;
}

/** Perforated plate: Ø15 holes @ 24 mm staggered 60° (open area 35 %), alpha map in metre UVs (white = metal). */
let perfTex: THREE.Texture | null = null;
export const PERF = { d: 0.015, pitch: 0.024 };
function perforationMap(): THREE.Texture | null {
  if (perfTex) return perfTex;
  if (typeof document === 'undefined') return null;
  const W = 128, H = Math.round(W * Math.sqrt(3)), c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d')!, r = (PERF.d / PERF.pitch) * W / 2;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#000';
  for (const [x, y] of [[0, 0], [W, 0], [0, H], [W, H], [W / 2, H / 2]]) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / PERF.pitch, 1 / (PERF.pitch * Math.sqrt(3)));
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;   // keep holes visible at distance (mipmaps averaged them shut)
  perfTex = t;
  return t;
}

export function createMaterials(cfg: BuildingConfig, style: StyleId): Materials {
  const out = {} as Materials;
  for (const k of Object.keys(cfg.materials) as MaterialKey[]) out[k] = make(cfg.materials[k], style, k);
  return out;
}
