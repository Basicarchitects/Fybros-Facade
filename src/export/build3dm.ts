import * as THREE from 'three';

/* eslint-disable @typescript-eslint/no-explicit-any */
type R = any;
type V3 = [number, number, number];

/**
 * Native Rhino .3dm writer (user 2026-12-08: "no weird triangle mesh, a better editable model").
 * Every mesh is welded and split into closed shells. A shell whose faces are two parallel caps plus
 * walls square to them (box, strip, plan prism, jaali panel with holes, rod) is rebuilt as a Rhino
 * Extrusion: a polyline/circle profile with inner holes plus a height, which is editable in Rhino.
 * Anything else is kept as a welded mesh. Layers = <group> / <element>, coloured from the material.
 * Axes: three y-up → Rhino z-up (x, -z, y), metres.
 */
const Q = 1e-5, PT = 2e-4;
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const area2 = (p: number[][]) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };

export type Stats = { extrusions: number; meshes: number; layers: number; meshBy: Record<string, number> };

export function build3dm(r: R, root: THREE.Object3D): { bytes: Uint8Array; stats: Stats } {
  const file = new r.File3dm();
  file.settings().modelUnitSystem = r.UnitSystem.Meters;
  file.settings().modelAbsoluteTolerance = 0.001;
  const stats: Stats = { extrusions: 0, meshes: 0, layers: 0, meshBy: {} };

  // ---- layers / materials ----
  const layerIdx = new Map<string, number>(), matIdx = new Map<THREE.Material, number>();
  const rgb = (m: THREE.Material) => {
    const c = ((m as THREE.MeshStandardMaterial).color ?? new THREE.Color(0.8, 0.8, 0.8)).clone().convertLinearToSRGB();
    return { r: Math.round(c.r * 255), g: Math.round(c.g * 255), b: Math.round(c.b * 255), a: 255 };
  };
  const material = (m: THREE.Material) => {
    if (matIdx.has(m)) return matIdx.get(m)!;
    const rm = new r.Material(), c = rgb(m);
    rm.name = m.name || 'material';
    rm.diffuseColor = c;
    if (m.transparent) rm.transparency = 1 - m.opacity;
    file.materials().add(rm); rm.delete();
    const i = file.materials().count - 1;
    matIdx.set(m, i);
    return i;
  };
  const layer = (name: string, parent?: number, m?: THREE.Material) => {
    const key = `${parent ?? ''}/${name}`;
    if (layerIdx.has(key)) return layerIdx.get(key)!;
    const L = new r.Layer();
    L.name = name.replace(/[\\/:;"'<>|*?]/g, '_') || 'Layer';
    if (parent !== undefined) L.parentLayerId = file.layers().get(parent).id;
    if (m) { L.color = rgb(m); L.renderMaterialIndex = material(m); } else L.color = { r: 120, g: 120, b: 120, a: 255 };
    const i = file.layers().add(L); L.delete();
    layerIdx.set(key, i); stats.layers++;
    return i;
  };

  // ---- one closed shell → extrusion, or null ----
  const extrude = (P: V3[], sv: number[], regions: { n: V3; d: number; area: number; loops: number[][] }[]): any => {
    const cand = [...regions].sort((a, b) => b.area - a.area).slice(0, 16);
    for (const top of cand) {
      const n = top.n;
      let bottom: (typeof regions)[0] | null = null, ok = true, caps = 0;
      for (const g of regions) {
        const c = dot(g.n, n);
        if (c > 1 - 1e-5) { caps++; if (g !== top) ok = false; }
        else if (c < -1 + 1e-5) { caps++; if (bottom) ok = false; bottom = g; }
        else if (Math.abs(c) > 1e-3) ok = false;
        if (!ok) break;
      }
      if (!ok || !bottom || caps !== 2) continue;
      const d0 = -bottom.d, d1 = top.d, h = d1 - d0;              // bottom stores (−n)·p = −(n·p)
      if (h < 1e-5) continue;
      if (sv.some((i) => { const s = dot(n, P[i]); return Math.abs(s - d0) > PT && Math.abs(s - d1) > PT; })) continue;
      const up: V3 = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
      const Y = unit(sub(up, [n[0] * dot(up, n), n[1] * dot(up, n), n[2] * dot(up, n)])), X = cross(Y, n);
      const o = bottom.loops[0].map((i) => P[i])[0], O: V3 = [o[0] - n[0] * (dot(n, o) - d0), o[1] - n[1] * (dot(n, o) - d0), o[2] - n[2] * (dot(n, o) - d0)];
      const loops = bottom.loops.map((L) => simplify(L.map((i) => { const q = sub(P[i], O); return [dot(q, X), dot(q, Y)]; })));
      if (loops.some((l) => l.length < 3)) return null;
      loops.sort((a, b) => Math.abs(area2(b)) - Math.abs(area2(a)));
      const e = new r.Extrusion();
      const end: V3 = [O[0] + n[0] * h, O[1] + n[1] * h, O[2] + n[2] * h];
      let good = e.setPathAndUp(O, end, Y);
      loops.forEach((l, k) => {
        if (!good) return;
        if ((area2(l) > 0) !== (k === 0)) l.reverse();                 // outer CCW, holes CW
        const c = profile(r, l);
        good = k === 0 ? e.setOuterProfile(c, true) : e.addInnerProfile(c);
        c.delete();
      });
      if (good && e.isValid) return e;
      e.delete();
      return null;
    }
    return null;
  };

  // ---- per mesh ----
  const rootInv = new THREE.Matrix4();
  root.updateMatrixWorld(true);
  rootInv.copy(root.matrixWorld).invert();
  const visible = (o: THREE.Object3D) => { for (let p: THREE.Object3D | null = o; p && p !== root.parent; p = p.parent) if (!p.visible) return false; return true; };
  const topName = (o: THREE.Object3D) => { let p = o; while (p.parent && p.parent !== root) p = p.parent; return p === o ? 'Model' : p.name || 'Model'; };

  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh && visible(o)) meshes.push(o as THREE.Mesh); });
  const v = new THREE.Vector3(), M = new THREE.Matrix4(), IM = new THREE.Matrix4();
  for (const mesh of meshes) {
    const g = mesh.geometry as THREE.BufferGeometry, pos = g.attributes.position;
    if (!pos) continue;
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material;
    const li = layer(mesh.name || 'mesh', layer(topName(mesh)), mat);
    const attrs = new r.ObjectAttributes();
    attrs.layerIndex = li; attrs.name = mesh.name || '';
    const base = new THREE.Matrix4().multiplyMatrices(rootInv, mesh.matrixWorld);
    const inst = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh).count : 1;
    const idx = g.index, nT = (idx ? idx.count : pos.count) / 3;
    for (let k = 0; k < inst; k++) {
      if (inst > 1 || (mesh as THREE.InstancedMesh).isInstancedMesh) { (mesh as THREE.InstancedMesh).getMatrixAt(k, IM); M.multiplyMatrices(base, IM); } else M.copy(base);
      // weld
      const P: V3[] = [], key = new Map<string, number>(), T: number[][] = [];
      const vid = (i: number) => {
        v.fromBufferAttribute(pos, i).applyMatrix4(M);
        const p: V3 = [v.x, -v.z, v.y];
        const s = `${Math.round(p[0] / Q)},${Math.round(p[1] / Q)},${Math.round(p[2] / Q)}`;
        let j = key.get(s);
        if (j === undefined) { j = P.length; P.push(p); key.set(s, j); }
        return j;
      };
      for (let t = 0; t < nT; t++) {
        const a = vid(idx ? idx.getX(3 * t) : 3 * t), b = vid(idx ? idx.getX(3 * t + 1) : 3 * t + 1), c = vid(idx ? idx.getX(3 * t + 2) : 3 * t + 2);
        if (a !== b && b !== c && a !== c && Math.hypot(...cross(sub(P[b], P[a]), sub(P[c], P[a]))) > 1e-12) T.push([a, b, c]);
      }
      writeShells(P, T, attrs);
    }
    attrs.delete();
  }

  function writeShells(P: V3[], T: number[][], attrs: any) {
    const NV = P.length + 1, ek = (a: number, b: number) => (a < b ? a * NV + b : b * NV + a);
    const edge = new Map<number, number[]>();
    T.forEach((t, i) => { for (let j = 0; j < 3; j++) { const k = ek(t[j], t[(j + 1) % 3]); const l = edge.get(k); if (l) l.push(i); else edge.set(k, [i]); } });
    // shells: pair the faces meeting at each edge. Two faces → paired if wound oppositely. More (members touching
    // face to face) → sort around the edge and pair each a←b face with the next a→b face counter-clockwise, which
    // keeps every solid on its own; coincident faces sort a→b first.
    const par = T.map((_, i) => i), find = (i: number): number => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
    const open = new Uint8Array(T.length);
    const join = (x: number, y: number) => { const a = find(x), b = find(y); if (a !== b) par[a] = b; };
    for (const [k, l] of edge) {
      const a = Math.floor(k / NV), b = k - a * NV;
      const sg = (t: number) => { const q = T[t]; for (let j = 0; j < 3; j++) if (q[j] === a && q[(j + 1) % 3] === b) return 1; return -1; };
      if (l.length === 2) { if (sg(l[0]) !== sg(l[1])) join(l[0], l[1]); else open[l[0]] = open[l[1]] = 1; continue; }
      if (l.length === 1) { open[l[0]] = 1; continue; }
      const e = unit(sub(P[b], P[a])), third = (t: number) => sub(P[T[t].find((i) => i !== a && i !== b)!], P[a]);
      const w0 = third(l[0]), u = unit(sub(w0, [e[0] * dot(w0, e), e[1] * dot(w0, e), e[2] * dot(w0, e)])), v = cross(e, u);
      const f = l.map((t) => { const w = third(t); return { t, s: sg(t), g: Math.round((Math.atan2(dot(w, v), dot(w, u)) + 2 * Math.PI) % (2 * Math.PI) * 1e4) }; });
      f.sort((x, y) => x.g - y.g || y.s - x.s);
      const used = new Set<number>();
      f.forEach((x, i) => { if (x.s < 0) { const y = f[(i + 1) % f.length]; if (y.s > 0 && !used.has(y.t)) { join(x.t, y.t); used.add(x.t); used.add(y.t); } } });
      for (const x of f) if (!used.has(x.t)) open[x.t] = 1;
    }
    const shells = new Map<number, number[]>();
    T.forEach((_, i) => { const s = find(i); const l = shells.get(s); if (l) l.push(i); else shells.set(s, [i]); });
    const N = T.map((t) => unit(cross(sub(P[t[1]], P[t[0]]), sub(P[t[2]], P[t[0]]))));
    const A = T.map((t) => Math.hypot(...cross(sub(P[t[1]], P[t[0]]), sub(P[t[2]], P[t[0]]))) / 2);
    const reg = new Int32Array(T.length).fill(-1);
    for (const ts of shells.values()) {
      // planar regions
      const regions: { n: V3; d: number; area: number; loops: number[][] }[] = [];
      let bad = false;
      for (const t0 of ts) {
        if (reg[t0] >= 0) continue;
        const ri = regions.length, n = N[t0], d = dot(n, P[T[t0][0]]), mem: number[] = [], st = [t0];
        reg[t0] = ri;
        while (st.length) {
          const t = st.pop()!; mem.push(t);
          for (let j = 0; j < 3; j++) for (const u of edge.get(ek(T[t][j], T[t][(j + 1) % 3]))!) {
            if (reg[u] >= 0 || find(u) !== find(t0) || dot(N[u], n) < 1 - 1e-5 || Math.abs(dot(n, P[T[u][0]]) - d) > PT) continue;
            reg[u] = ri; st.push(u);
          }
        }
        // boundary loops (directed edges whose reverse is not in the region)
        const de = new Set<number>(), nxt = new Map<number, number>();
        for (const t of mem) for (let j = 0; j < 3; j++) de.add(T[t][j] * NV + T[t][(j + 1) % 3]);
        for (const t of mem) for (let j = 0; j < 3; j++) {
          const a = T[t][j], b = T[t][(j + 1) % 3];
          if (!de.has(b * NV + a)) { if (nxt.has(a)) bad = true; nxt.set(a, b); }
        }
        const loops: number[][] = [];
        while (nxt.size && !bad) {
          const s = nxt.keys().next().value as number, L = [s];
          for (let c = nxt.get(s)!; c !== s; c = nxt.get(c)!) { if (c === undefined || L.length > nxt.size + 1) { bad = true; break; } L.push(c); }
          L.forEach((i) => nxt.delete(i));
          loops.push(L);
        }
        regions.push({ n, d, area: mem.reduce((s, t) => s + A[t], 0), loops });
      }
      const sv = [...new Set(ts.flatMap((t) => T[t]))];
      const closed = ts.every((t) => !open[t]);
      const e = !bad && closed ? extrude(P, sv, regions) : null;
      if (e) { file.objects().addExtrusion(e, attrs); e.delete(); stats.extrusions++; continue; }
      // fallback: welded mesh of this shell
      const m = new r.Mesh(), map = new Map<number, number>();
      for (const i of sv) map.set(i, m.vertices().add(P[i][0], P[i][1], P[i][2]));
      for (const t of ts) m.faces().addTriFace(map.get(T[t][0])!, map.get(T[t][1])!, map.get(T[t][2])!);
      m.normals().computeNormals(); m.compact();
      file.objects().addMesh(m, attrs); m.delete(); stats.meshes++; stats.meshBy[attrs.name] = (stats.meshBy[attrs.name] ?? 0) + 1;
    }
  }

  const opts = new r.File3dmWriteOptions();
  opts.version = 7;
  const bytes = file.toByteArrayOptions(opts);
  opts.delete(); file.delete();
  return { bytes, stats };
}

/** drop collinear / duplicate points of a closed 2d loop */
function simplify(p: number[][]): number[][] {
  let q = p;
  for (let pass = 0; pass < 2; pass++) {
    const out: number[][] = [];
    for (let i = 0; i < q.length; i++) {
      const a = q[(i + q.length - 1) % q.length], b = q[i], c = q[(i + 1) % q.length];
      const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(cr) > 1e-9 * Math.max(1, Math.hypot(c[0] - a[0], c[1] - a[1]))) out.push(b);
    }
    q = out;
  }
  return q;
}

/** closed 2d profile: a true circle when the loop is a regular polygon of ≥ 8 sides, else a polyline */
function profile(r: R, l: number[][]): any {
  if (l.length >= 8) {
    const cx = l.reduce((s, p) => s + p[0], 0) / l.length, cy = l.reduce((s, p) => s + p[1], 0) / l.length;
    const rs = l.map((p) => Math.hypot(p[0] - cx, p[1] - cy)), rm = rs.reduce((s, x) => s + x, 0) / rs.length;
    if (rs.every((x) => Math.abs(x - rm) < 0.01 * rm)) {
      const c = new r.Circle(rm);
      c.center = [cx, cy, 0];
      const nc = c.toNurbsCurve();
      if (nc) return nc;
    }
  }
  return new r.PolylineCurve([...l.map((p) => [p[0], p[1], 0]), [l[0][0], l[0][1], 0]]);
}
