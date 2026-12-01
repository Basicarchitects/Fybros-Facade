import * as THREE from 'three';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';

/**
 * OBJ + MTL. Each mesh is written as `g <Layer>` + `o <Layer>__<Mesh>` so Rhino's
 * "import OBJ groups as layers" yields one layer per element. Materials go to a companion .mtl.
 */
export function exportOBJ(root: THREE.Object3D, baseName = 'fybros'): { obj: string; mtl: string } {
  const clone = root.clone(true);
  const mats = new Map<string, THREE.Material>();
  const top = (o: THREE.Object3D) => { let p = o; while (p.parent && p.parent !== clone) p = p.parent; return p.name || 'Model'; };
  clone.traverse((o) => {
    o.userData = {};
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.name = `${top(m)}__${m.name || 'mesh'}`;
      const mat = m.material as THREE.Material;
      mats.set(mat.name, mat);
    }
  });
  clone.traverse((o) => { if (!o.visible) o.parent?.remove(o); });
  let obj = new OBJExporter().parse(clone);
  obj = obj.replace(/^o (.+?)__(.*)$/gm, 'g $1\no $1__$2');
  obj = `mtllib ${baseName}.mtl\n` + obj;
  let mtl = '';
  for (const [name, mat] of mats) {
    const c = ((mat as THREE.MeshStandardMaterial).color ?? new THREE.Color(1, 1, 1)).clone().convertLinearToSRGB();
    mtl += `newmtl ${name}\nKd ${c.r.toFixed(6)} ${c.g.toFixed(6)} ${c.b.toFixed(6)}\n`;
    if (mat.transparent) mtl += `d ${mat.opacity.toFixed(3)}\n`;
    mtl += '\n';
  }
  return { obj, mtl };
}
