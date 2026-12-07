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
  m.name = spec.name;
  if (transparent) (m as THREE.MeshBasicMaterial).depthWrite = false;
  return m;
}

export function createMaterials(cfg: BuildingConfig, style: StyleId): Materials {
  const out = {} as Materials;
  for (const k of Object.keys(cfg.materials) as MaterialKey[]) out[k] = make(cfg.materials[k], style, k);
  return out;
}
