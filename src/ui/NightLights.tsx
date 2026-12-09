import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingConfig } from '../model/config';
import type { BuildResult } from '../geometry/buildBuilding';

RectAreaLightUniformsLib.init();

/** Night view (user 2026-12-07): office lit from inside, some bays on and some off; 
 *  wall canopy lit per shade (louvres: LED lines in the gaps between blades; GRC: wash from the foot of the boundary wall);
 *  no light on the facade itself (user 2026-12-07); Fybros wordmark lit. Viewer-only: never part of buildBuilding(), so exports stay unchanged. */

const OFFICE = '#ffe2bd', PARKING = '#e6eeff', WASH = '#ffc98f', LED = '#ffd6a0';

function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
};
const glow = (hex: string, k: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k) });

function spot(g: THREE.Group, hex: string, I: number, at: THREE.Vector3, to: THREE.Vector3, angle: number, pen = 0.7, range = 0) {
  const s = new THREE.SpotLight(hex, I, range, angle, pen, 2);
  // shadows: the GRC shade and glass stop the wash, so it never travels on up the facade skin
  s.castShadow = true; s.shadow.mapSize.set(512, 512); s.shadow.bias = -0.0005; s.shadow.camera.near = 0.2; s.shadow.camera.far = range || 20;
  s.position.copy(at);
  s.target.position.copy(to);
  g.add(s, s.target);
}

function build(cfg: BuildingConfig, built: BuildResult): THREE.Group {
  const g = new THREE.Group();
  g.name = '__night';
  const r = rng(20261207);
  const gl = cfg.floors.glassLine, slabs = cfg.floors.slabs, ground = cfg.site.wallY[0];

  // ── interiors: 2 × 3 zones per floor (east/west half × three bays along the long side), each on or off
  const panels: Record<string, THREE.BufferGeometry[]> = { [OFFICE]: [], [PARKING]: [] };
  const floors: { y0: number; y1: number; p: number; hex: string; I: number }[] = [
    { y0: cfg.site.plinth.y1, y1: slabs[0][0], p: 0.6, hex: PARKING, I: 10 },                        // stilt parking
    ...[1, 2, 3, 4].map((k) => ({ y0: slabs[k - 1][1], y1: slabs[k][0], p: [0, 0.85, 0.6, 0.55, 0.4][k], hex: OFFICE, I: 22 })),
  ];
  const xs = [gl.x0 + 0.6, (gl.x0 + gl.x1) / 2, gl.x1 - 0.6], nz = 3, dz = (gl.z1 - gl.z0 - 1.2) / nz;
  floors.forEach((f, fi) => {
    for (let ix = 0; ix < 2; ix++) for (let iz = 0; iz < nz; iz++) {
      const lit = r() < f.p || (fi === 1 && iz === 2);                  // L01 front bay (reception) always on
      if (!lit) continue;
      const x0 = xs[ix], x1 = xs[ix + 1], z0 = gl.z0 + 0.6 + iz * dz, z1 = z0 + dz, yc = f.y1 - 0.02;
      // recessed 600 × 600 panels at 1800 c/c (parking: 1200 battens)
      for (let x = x0 + 0.9; x < x1 - 0.3; x += 1.8) for (let z = z0 + 0.9; z < z1 - 0.3; z += 1.8)
        panels[f.hex].push(f.hex === PARKING ? box(x - 0.04, x + 0.04, yc - 0.03, yc, z - 0.6, z + 0.6) : box(x - 0.3, x + 0.3, yc - 0.015, yc, z - 0.3, z + 0.3));
      const l = new THREE.PointLight(f.hex, f.I * (0.8 + 0.4 * r()), 0, 2);
      l.position.set((x0 + x1) / 2, f.y1 - 0.5, (z0 + z1) / 2);
      g.add(l);
    }
  });
  for (const [hex, gs] of Object.entries(panels)) if (gs.length) g.add(new THREE.Mesh(mergeGeometries(gs)!, glow(hex, 4)));

  // no facade lighting: the GRC skin is read only against the lit interiors (user 2026-12-07)
  const c = cfg.canopy;

  // ── wall canopy
  const find = (name: string) => built.root.getObjectByName(name);
  const lou = find('Canopy_Terracotta_Louvres'), shade = find('Canopy_GRC_Shade'), wall = find('Canopy_Wall_Raise');
  const led: THREE.BufferGeometry[] = [];
  if (lou) {
    // LED line hidden at the top of every gap between blades, light falling through the louvres
    const b = new THREE.Box3().setFromObject(lou), L = c.z1 - c.z0, zc = (c.z0 + c.z1) / 2, pitch = 0.2;
    const n = Math.floor((L - 0.1) / pitch), z00 = zc - ((n - 1) * pitch) / 2;
    for (let k = 0; k < n - 1; k++) {
      const z = z00 + (k + 0.5) * pitch;
      led.push(box(b.min.x + 0.05, b.max.x - 0.05, b.max.y - 0.035, b.max.y - 0.02, z - 0.012, z + 0.012));
    }
    const ra = new THREE.RectAreaLight(LED, 7, b.max.x - b.min.x - 0.1, L - 0.2);
    ra.position.set((b.min.x + b.max.x) / 2, b.max.y - 0.04, zc);
    ra.lookAt(ra.position.x, 0, zc);
    g.add(ra);
  }
  if (shade && wall) {
    // linear in-ground LED at the foot of the boundary wall + narrow uplights washing the wall and the GRC soffit
    const b = new THREE.Box3().setFromObject(shade), wx = new THREE.Box3().setFromObject(wall).min.x;
    led.push(box(wx - 0.16, wx - 0.06, ground, ground + 0.025, b.min.z + 0.1, b.max.z - 0.1));
    const n = Math.max(3, Math.round((b.max.z - b.min.z) / 1.3));
    for (let i = 0; i < n; i++) {
      const z = b.min.z + ((i + 0.5) / n) * (b.max.z - b.min.z);
      spot(g, WASH, 220, new THREE.Vector3(wx - 0.2, ground + 0.05, z), new THREE.Vector3(wx - 0.8, b.min.y, z), 0.45, 0.8, b.min.y - ground + 0.6);
    }
  }
  // LED strips under the canopy beams (user 2026-12-08): glowing diffusers + one soft area light per beam, washing the passage below
  const strips = find('Canopy_LED_Strip') as THREE.Mesh | undefined;
  if (strips) {
    strips.updateWorldMatrix(true, false);
    const sg = strips.geometry.clone().applyMatrix4(strips.matrixWorld).translate(0, -0.001, 0);
    g.add(new THREE.Mesh(sg, glow(LED, 8)));
    const pos = sg.getAttribute('position'), seen = new Map<number, THREE.Box3>();
    for (let i = 0; i < pos.count; i++) {                                             // group vertices per beam (by z)
      const k = Math.round(pos.getZ(i) * 10);
      const bb = seen.get(k) ?? new THREE.Box3(); bb.expandByPoint(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i))); seen.set(k, bb);
    }
    for (const bb of seen.values()) {
      const ctr = bb.getCenter(new THREE.Vector3()), w = bb.max.x - bb.min.x;
      const ra = new THREE.RectAreaLight(LED, 6, w, 0.06);
      ra.position.set(ctr.x, bb.min.y - 0.002, ctr.z);
      ra.lookAt(ctr.x, 0, ctr.z);
      g.add(ra);
    }
  }
  if (led.length) g.add(new THREE.Mesh(mergeGeometries(led)!, glow(LED, 6)));

  return g;
}

export function NightLights({ cfg, built }: { cfg: BuildingConfig; built: BuildResult }) {
  const group = useMemo(() => build(cfg, built), [cfg, built]);
  // lit letters: the wordmark material glows while night is on
  useEffect(() => {
    const m = (built.root.getObjectByName('Signage_Wordmark') as THREE.Mesh | undefined)?.material as THREE.MeshStandardMaterial | undefined;
    if (!m || !('emissive' in m)) return;
    const e = m.emissive.clone(), k = m.emissiveIntensity;
    m.emissive.set('#ff2414'); m.emissiveIntensity = 5;
    return () => { m.emissive.copy(e); m.emissiveIntensity = k; };
  }, [built]);
  useEffect(() => () => group.traverse((o) => { (o as THREE.Mesh).geometry?.dispose(); }), [group]);
  return (
    <>
      <hemisphereLight args={['#33466b', '#0c0c10', 0.18]} />
      <directionalLight position={[60, 90, -30]} intensity={0.08} color="#a9bde0" />
      <primitive object={group} />
    </>
  );
}
