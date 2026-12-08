import * as THREE from 'three';
import type { RoundedRect, Vec2 } from '../model/config';
import { roundedRectPoints, cornerRadii } from './perimeter';

/** Accumulates triangles into one indexed BufferGeometry. */
export class MeshBuilder {
  pos: number[] = [];
  nrm: number[] = [];
  idx: number[] = [];
  uv: number[] = [];

  /** uv in metres (texture scale); default = planar (x + z, y) */
  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = x + z, v = y): number {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.uv.push(u, v);
    return this.pos.length / 3 - 1;
  }

  tri(a: number, b: number, c: number) { this.idx.push(a, b, c); }

  /** Flat quad a-b-c-d (counter-clockwise seen from the side the normal points to). */
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize();
    const i0 = this.vertex(a.x, a.y, a.z, n.x, n.y, n.z);
    const i1 = this.vertex(b.x, b.y, b.z, n.x, n.y, n.z);
    const i2 = this.vertex(c.x, c.y, c.z, n.x, n.y, n.z);
    const i3 = this.vertex(d.x, d.y, d.z, n.x, n.y, n.z);
    this.tri(i0, i1, i2); this.tri(i0, i2, i3);
  }

  get empty() { return this.idx.length === 0; }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** Plan polygon (x,z) extruded from y0 to y1. Optional holes. */
export function extrudePlan(outer: Vec2[], y0: number, y1: number, holes: Vec2[][] = []): THREE.BufferGeometry {
  const toShapePts = (pts: Vec2[]) => pts.map(([x, z]) => new THREE.Vector2(x, -z));
  const shape = new THREE.Shape(toShapePts(outer));
  for (const h of holes) shape.holes.push(new THREE.Path(toShapePts(h)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 });
  g.rotateX(-Math.PI / 2);          // (sx, sy, sz) → (sx, sz, -sy) = (x, h, z)
  g.translate(0, y0, 0);
  g.computeVertexNormals();
  return g;
}

export function insetRect(o: RoundedRect, t: number): RoundedRect {
  const r = cornerRadii(o.r).map((v) => Math.max(0, v - t)) as [number, number, number, number];
  return { x0: o.x0 + t, x1: o.x1 - t, z0: o.z0 + t, z1: o.z1 - t, r };
}

/** plan rect → polygon points (x, z) */
export const rectPts = (r: { x0: number; x1: number; z0: number; z1: number }): Vec2[] => [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]];

/** Solid rounded-rect plate. */
export function plate(o: RoundedRect, y0: number, y1: number): THREE.BufferGeometry {
  return extrudePlan(roundedRectPoints(o), y0, y1);
}

/** Ring wall: outline minus an inset outline. */
export function ring(o: RoundedRect, thickness: number, y0: number, y1: number): THREE.BufferGeometry {
  return extrudePlan(roundedRectPoints(o), y0, y1, [roundedRectPoints(insetRect(o, thickness))]);
}

export function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}

export function mesh(name: string, geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.name = name;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function group(name: string, children: THREE.Object3D[]): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  for (const c of children) g.add(c);
  return g;
}

/** Viewer-only outline geometry per mesh (kept out of userData so exports never carry it). */
const outlines = new WeakMap<THREE.Object3D, THREE.BufferGeometry>();
export const setOutline = (o: THREE.Object3D, g: THREE.BufferGeometry) => { outlines.set(o, g); };
export const getOutline = (o: THREE.Object3D) => outlines.get(o);
