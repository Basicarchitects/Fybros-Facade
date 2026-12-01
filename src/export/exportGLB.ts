import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

/**
 * Export the built scene (visible layers only) as binary glTF.
 * Node hierarchy = layers (Site / Massing / Glazing / Skin / CurveEdges / Canopy / Signage),
 * material names preserved. The asset block is cleaned: no generator / tool metadata.
 */
export async function exportGLB(root: THREE.Object3D): Promise<ArrayBuffer> {
  const clone = root.clone(true);
  clone.traverse((o) => { o.userData = {}; });
  const out = (await new GLTFExporter().parseAsync(clone, { binary: true, onlyVisible: true })) as ArrayBuffer;
  return cleanGlb(out);
}

/** Rewrites the GLB JSON chunk with asset = { version: "2.0" } only. */
export function cleanGlb(buf: ArrayBuffer): ArrayBuffer {
  const dv = new DataView(buf);
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  json.asset = { version: '2.0' };
  delete json.extras;
  let text = JSON.stringify(json);
  while (text.length % 4) text += ' ';
  const jsonBytes = new TextEncoder().encode(text);
  const rest = new Uint8Array(buf, 20 + jsonLen);                  // BIN chunk (header included)
  const total = 12 + 8 + jsonBytes.length + rest.length;
  const out = new ArrayBuffer(total);
  const o = new DataView(out);
  o.setUint32(0, 0x46546c67, true);                                 // 'glTF'
  o.setUint32(4, 2, true);
  o.setUint32(8, total, true);
  o.setUint32(12, jsonBytes.length, true);
  o.setUint32(16, 0x4e4f534a, true);                                // 'JSON'
  new Uint8Array(out, 20, jsonBytes.length).set(jsonBytes);
  new Uint8Array(out, 20 + jsonBytes.length).set(rest);
  return out;
}
