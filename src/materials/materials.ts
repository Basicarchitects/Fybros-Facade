import * as THREE from 'three';
import type { BuildingConfig, MaterialSpec, StyleId } from '../model/config';

export type MaterialKey = keyof BuildingConfig['materials'];
export type Materials = Record<MaterialKey, THREE.Material>;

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
    if (key === 'skin') { common.color = new THREE.Color('#b35a2c'); spec = { ...spec, roughness: 0.72, metalness: 0.3 }; }       // weathered corten
    if (key === 'glass') { common.color = new THREE.Color('#4f5a63'); spec = { ...spec, roughness: 0.03, metalness: 0.25 }; }   // dark reflective
    m = new THREE.MeshPhysicalMaterial({
      ...common,
      roughness: spec.roughness,
      metalness: spec.metalness,
      clearcoat: key === 'signage' ? 0.8 : 0,
      envMapIntensity: 1,
    });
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
