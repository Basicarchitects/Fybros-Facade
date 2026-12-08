import type * as THREE from 'three';
import { build3dm } from './build3dm';
import wasmUrl from 'rhino3dm/rhino3dm.wasm?url';

let rh: Promise<unknown> | null = null;
/** .3dm with editable extrusions (rhino3dm wasm is loaded on first use only) */
export async function export3dm(root: THREE.Object3D) {
  rh ??= import('rhino3dm/rhino3dm.module.js').then((m) => m.default({ locateFile: () => wasmUrl }));
  return build3dm(await rh, root);
}
