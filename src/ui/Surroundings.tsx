import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { MeshReflectorMaterial } from '@react-three/drei';
import type { BuildingConfig } from '../model/config';

/**
 * Realistic-style context (viewer only, never exported): overcast sky, wet asphalt street with
 * kerbs and footpaths, lawn, leafy street trees + hedges, a neighbouring block with orange screens.
 * Everything is procedural (canvas textures, seeded random) so it needs no downloads.
 */

const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, repeat = 1, srgb = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const noise = (g: CanvasRenderingContext2D, s: number, base: string, n: number, hues: () => string, r: () => number, rad = 1.6) => {
  g.fillStyle = base; g.fillRect(0, 0, s, s);
  for (let i = 0; i < n; i++) { g.fillStyle = hues(); g.beginPath(); g.arc(r() * s, r() * s, r() * rad + 0.3, 0, 7); g.fill(); }
};

function useTextures() {
  return useMemo(() => {
    const r = rng(7);
    const asphalt = canvasTex(512, (g, s) => {
      noise(g, s, '#3b3d40', 26000, () => `hsl(210,4%,${18 + r() * 26}%)`, r, 1.2);
    }, 1);
    // wet patches: low roughness (dark) puddles in a rough (light) road
    const wet = canvasTex(512, (g, s) => {
      g.fillStyle = '#b8b8b8'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 70; i++) {
        const x = r() * s, y = r() * s, rad = 15 + r() * 70;
        const gr = g.createRadialGradient(x, y, 0, x, y, rad);
        gr.addColorStop(0, 'rgba(20,20,20,0.9)'); gr.addColorStop(1, 'rgba(20,20,20,0)');
        g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, rad * 1.8, rad, r() * 3, 0, 7); g.fill();
      }
    }, 1, false);
    const grass = canvasTex(512, (g, s) => {
      noise(g, s, '#4f5a37', 60000, () => `hsl(${68 + r() * 24},${18 + r() * 12}%,${19 + r() * 10}%)`, r, 0.9);
    }, 80);
    const paving = canvasTex(512, (g, s) => {
      noise(g, s, '#a19c94', 16000, () => `hsl(35,${4 + r() * 6}%,${50 + r() * 22}%)`, r, 1.1);
      g.strokeStyle = 'rgba(70,65,60,0.55)'; g.lineWidth = 2;
      for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(0, (i * s) / 8); g.lineTo(s, (i * s) / 8); g.stroke(); }
      for (let j = 0; j < 8; j++) for (let i = 0; i <= 4; i++) {
        const x = ((i + (j % 2) * 0.5) * s) / 4; g.beginPath(); g.moveTo(x, (j * s) / 8); g.lineTo(x, ((j + 1) * s) / 8); g.stroke();
      }
    }, 1);
    // corten: rust base with mottled streaks
    const corten = canvasTex(512, (g, s) => {
      noise(g, s, '#8a4524', 30000, () => `hsl(${14 + r() * 14},${45 + r() * 25}%,${20 + r() * 22}%)`, r, 2.2);
      for (let i = 0; i < 260; i++) {
        g.fillStyle = `rgba(${40 + r() * 40},${18 + r() * 15},10,${0.08 + r() * 0.12})`;
        g.fillRect(r() * s, r() * s, 1 + r() * 3, 20 + r() * 120);
      }
    }, 1);
    // leaf cluster card: many small leaves on a transparent background
    const leaves = canvasTex(256, (g, s) => {
      g.clearRect(0, 0, s, s);
      for (let i = 0; i < 230; i++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * s * 0.44;
        const x = s / 2 + Math.cos(a) * d, y = s / 2 + Math.sin(a) * d;
        g.fillStyle = `hsl(${78 + r() * 40},${32 + r() * 30}%,${16 + r() * 26}%)`;
        g.beginPath(); g.ellipse(x, y, 4 + r() * 5, 1.8 + r() * 2.2, r() * Math.PI, 0, 7); g.fill();
      }
    }, 1);
    leaves.wrapS = leaves.wrapT = THREE.ClampToEdgeWrapping;
    // perforated orange screen for the neighbour block
    const screen = canvasTex(256, (g, s) => {
      g.fillStyle = '#b4582e'; g.fillRect(0, 0, s, s);
      g.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { g.beginPath(); g.arc((i + 0.5) * s / 8, (j + 0.5) * s / 8, s / 22, 0, 7); g.fill(); }
    }, 1);
    return { asphalt, wet, grass, paving, corten, leaves, screen };
  }, []);
}

/* --------------------------- street lamps (night) --------------------------- */

/** 8 m poles on the far footpath, heads over the road; light cut off at 15 m so none reaches the facade skin */
function StreetLamps({ x, arm, y, zs }: { x: number; arm: number; y: number; zs: number[] }) {
  return (
    <group name="__lamps">
      {zs.map((z) => (
        <group key={z} position={[x, y, z]}>
          <mesh position={[0, 4, 0]}><cylinderGeometry args={[0.06, 0.09, 8, 8]} /><meshStandardMaterial color="#3a3d40" roughness={0.6} metalness={0.6} /></mesh>
          <mesh position={[arm / 2, 7.95, 0]}><boxGeometry args={[Math.abs(arm), 0.08, 0.08]} /><meshStandardMaterial color="#3a3d40" roughness={0.6} metalness={0.6} /></mesh>
          <mesh position={[arm, 7.88, 0]}><boxGeometry args={[0.6, 0.06, 0.25]} /><meshBasicMaterial color={new THREE.Color('#ffd7a3').multiplyScalar(6)} /></mesh>
          <pointLight position={[arm, 7.7, 0]} color="#ffcf96" intensity={260} distance={15} decay={2} />
        </group>
      ))}
    </group>
  );
}

/* ----------------------------------- sky ----------------------------------- */

function Sky({ night = false }: { night?: boolean }) {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: night
      ? { top: { value: new THREE.Color('#02040a') }, horizon: { value: new THREE.Color('#141c2c') }, ground: { value: new THREE.Color('#07080a') }, cloud: { value: 0.12 } }
      : { top: { value: new THREE.Color('#aeb8c1') }, horizon: { value: new THREE.Color('#e4e7e8') }, ground: { value: new THREE.Color('#c9ccc8') }, cloud: { value: 0.95 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform float cloud; uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; varying vec3 vP;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      void main(){ float y = vP.y;
        vec3 c = y > 0. ? mix(horizon, top, pow(smoothstep(0., .9, y), .7)) : ground;
        vec2 q = vP.xz / max(y, .08) * 1.6;                                   // soft overcast cloud mottling
        float cl = n(q) * .5 + n(q * 2.3) * .3 + n(q * 5.1) * .2;
        if (y > 0.) c = mix(c, vec3(cloud), smoothstep(.45, .85, cl) * .35 * smoothstep(0., .25, y));
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  }), [night]);
  return <mesh material={mat} renderOrder={-1}><sphereGeometry args={[1500, 32, 16]} /></mesh>;
}

/* ---------------------------------- trees ---------------------------------- */

type Tree = { x: number; z: number; h: number; r: number; bush?: boolean };

function Vegetation({ trees, leaves }: { trees: Tree[]; leaves: THREE.Texture }) {
  const cardRef = useRef<THREE.InstancedMesh>(null!);
  const trunkRef = useRef<THREE.InstancedMesh>(null!);
  const { cards, trunks } = useMemo(() => {
    const r = rng(42);
    const cards: { m: THREE.Matrix4; c: THREE.Color }[] = [];
    const trunks: THREE.Matrix4[] = [];
    const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
    for (const t of trees) {
      const crownY = t.bush ? t.r * 0.45 + 0.5 : t.h - t.r * 0.9;
      const ry = t.bush ? t.r * 0.55 : t.r * 0.85;
      const n = t.bush ? Math.round(26 * t.r) : t.r > 5.5 ? Math.round(3.5 * t.r * t.r) : Math.round(13 * t.r * t.r);
      const tint = new THREE.Color().setHSL(0.22 + r() * 0.07, 0.25 + r() * 0.2, 0.55 + r() * 0.25);
      if (!t.bush) {
        const th = crownY - 0.4;                                                     // trunk + 4 limbs into the crown
        trunks.push(new THREE.Matrix4().compose(v.set(t.x, 0.45 + th / 2, t.z), q.identity(), s.set(0.22 + t.r * 0.03, th, 0.22 + t.r * 0.03)));
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI * 2 + r(), tilt = 0.5 + r() * 0.35, len = t.r * 0.9;
          e.set(Math.sin(a) * tilt, 0, -Math.cos(a) * tilt, 'XYZ'); q.setFromEuler(e);
          const up = new THREE.Vector3(0, len / 2, 0).applyQuaternion(q);
          trunks.push(new THREE.Matrix4().compose(v.set(t.x + up.x, crownY - t.r * 0.45 + up.y, t.z + up.z), q.clone(), s.set(0.1, len, 0.1)));
        }
      }
      for (let i = 0; i < n; i++) {
        // points biased to the crown surface, lumpy rather than spherical
        const a = r() * Math.PI * 2, b = Math.acos(2 * r() - 1), d = 0.55 + 0.45 * Math.cbrt(r());
        const lump = 1 + 0.18 * Math.sin(a * 3 + t.x) * Math.sin(b * 2 + t.z);
        v.set(t.x + Math.sin(b) * Math.cos(a) * t.r * d * lump, crownY + Math.cos(b) * ry * d * lump, t.z + Math.sin(b) * Math.sin(a) * t.r * d * lump);
        e.set(r() * Math.PI, r() * Math.PI, r() * Math.PI); q.setFromEuler(e);
        const sz = (t.bush ? 0.7 : 1.7 * Math.max(1, t.r / 4)) * (0.75 + r() * 0.6);
        const shade = 0.55 + 0.45 * (Math.cos(b) * 0.5 + 0.5);                       // darker underside
        cards.push({ m: new THREE.Matrix4().compose(v, q, s.set(sz, sz, sz)), c: tint.clone().multiplyScalar(shade) });
      }
    }
    return { cards, trunks };
  }, [trees]);

  useLayoutEffect(() => {
    cards.forEach((c, i) => { cardRef.current.setMatrixAt(i, c.m); cardRef.current.setColorAt(i, c.c); });
    cardRef.current.instanceMatrix.needsUpdate = true;
    if (cardRef.current.instanceColor) cardRef.current.instanceColor.needsUpdate = true;
    trunks.forEach((m, i) => trunkRef.current.setMatrixAt(i, m));
    trunkRef.current.instanceMatrix.needsUpdate = true;
  }, [cards, trunks]);

  return (
    <>
      <instancedMesh ref={cardRef} args={[undefined, undefined, cards.length]} castShadow receiveShadow frustumCulled={false}>
        <planeGeometry />
        <meshStandardMaterial map={leaves} alphaTest={0.45} side={THREE.DoubleSide} roughness={0.75} />
      </instancedMesh>
      <instancedMesh ref={trunkRef} args={[undefined, undefined, trunks.length]} castShadow frustumCulled={false}>
        <cylinderGeometry args={[0.35, 0.5, 1, 7]} />
        <meshStandardMaterial color="#4b4239" roughness={0.95} />
      </instancedMesh>
    </>
  );
}

/* ------------------------------ neighbour block ----------------------------- */

function Neighbour({ screen }: { screen: THREE.Texture }) {
  const x0 = -62, x1 = -36, z0 = -100, z1 = -40, floors = 8, fh = 3.3;
  const items = useMemo(() => {
    const r = rng(11);
    const out: JSX.Element[] = [];
    for (let f = 0; f < floors; f++) {
      const y = 0.45 + f * fh;
      out.push(<mesh key={`s${f}`} position={[(x0 + x1) / 2 + 0.6, y + 0.15, (z0 + z1) / 2]} castShadow receiveShadow>
        <boxGeometry args={[x1 - x0 + 1.2, 0.3, z1 - z0 + 1.2]} /><meshStandardMaterial color="#8d9093" roughness={0.8} /></mesh>);
      // screens on the street (east, +x) face, a few bays open
      for (let b = 0; b < 15; b++) {
        if (r() < 0.3) continue;
        const z = z0 + 2 + b * 4;
        out.push(<mesh key={`p${f}_${b}`} position={[x1 + 1.15, y + 1.8, z]}>
          <planeGeometry args={[3.6, 2.9]} />
          <meshStandardMaterial map={screen} alphaTest={0.5} side={THREE.DoubleSide} roughness={0.7} />
        </mesh>);
      }
    }
    return out;
  }, [screen]);
  return (
    <group>
      <mesh position={[(x0 + x1) / 2, 0.45 + (floors * fh) / 2, (z0 + z1) / 2]} castShadow receiveShadow>
        <boxGeometry args={[x1 - x0, floors * fh, z1 - z0]} />
        <meshPhysicalMaterial color="#3e464d" roughness={0.08} metalness={0.3} envMapIntensity={1.3} />
      </mesh>
      {items}
      {Array.from({ length: 31 }, (_, i) => (
        <mesh key={`m${i}`} position={[x1 + 0.03, 0.45 + (floors * fh) / 2, z0 + i * 2]}>
          <boxGeometry args={[0.08, floors * fh, 0.08]} /><meshStandardMaterial color="#202326" roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

/* ------------------------------ context blocks ------------------------------ */
// generic mid-rise neighbours (plaster body, ribbon glazing per floor) round the plot. user 2026-12-07
type Block = { x0: number; x1: number; z0: number; z1: number; floors: number; body: string };
const BLOCKS: Block[] = [
  { x0: -12, x1: 12, z0: -6, z1: 16, floors: 5, body: '#d8d2c6' },
  { x0: -40, x1: -18, z0: -8, z1: 18, floors: 4, body: '#c9c2b4' },
  { x0: -92, x1: -68, z0: -42, z1: -12, floors: 7, body: '#e2ddd3' },
  { x0: -34, x1: -8, z0: -142, z1: -116, floors: 9, body: '#cfcac0' },
  { x0: -2, x1: 18, z0: -112, z1: -92, floors: 5, body: '#ddd6c8' },
  { x0: -100, x1: -72, z0: -120, z1: -80, floors: 10, body: '#bfc4c7' },
  { x0: -60, x1: -36, z0: 0, z1: 26, floors: 6, body: '#d4cbbb' },
];
function ContextBlocks() {
  const fh = 3.4, y0 = 0.45;
  return (
    <group>
      {BLOCKS.map((b, i) => {
        const w = b.x1 - b.x0, d = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, H = b.floors * fh;
        return (
          <group key={i}>
            <mesh position={[cx, y0 + H / 2, cz]} castShadow receiveShadow>
              <boxGeometry args={[w, H, d]} /><meshStandardMaterial color={b.body} roughness={0.9} />
            </mesh>
            {Array.from({ length: b.floors }, (_, f) => (
              <mesh key={f} position={[cx, y0 + f * fh + 1.75, cz]}>
                <boxGeometry args={[w + 0.06, 1.3, d + 0.06]} />
                <meshPhysicalMaterial color="#39434b" roughness={0.1} metalness={0.3} envMapIntensity={1.2} />
              </mesh>
            ))}
            <mesh position={[cx, y0 + H + 0.5, cz]} castShadow>
              <boxGeometry args={[w * 0.3, 1, d * 0.3]} /><meshStandardMaterial color={b.body} roughness={0.9} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/* --------------------------------- streets --------------------------------- */

export function Surroundings({ cfg, night = false }: { cfg: BuildingConfig; night?: boolean }) {
  const T = useTextures();
  const gnd = cfg.site.ground;
  // street sits right outside the boundary wall (no deep setback): footpath from the wall line, then the carriageway;
  // laid over the site slab so the plot's paving does not run under the road
  const wallPts = cfg.site.walls.flat();
  const wallX = Math.max(...wallPts.map((p) => p[0])), wallZ = Math.max(...wallPts.map((p) => p[1]));
  const yRoad = gnd.y1 + 0.01, yTop = gnd.y1 + 0.16;
  // street runs along the east (+x) edge of the plot, a cross street past the front (+z) edge
  const fp0 = wallX + 0.1, fp1 = fp0 + 3, rd0 = fp1, rd1 = rd0 + 10, fp2 = rd1 + 3;
  const cz0 = wallZ + 0.1, cz1 = cz0 + 3, cr1 = cz1 + 10;
  const zA = -200, zB = 200, xA = -200;

  const trees = useMemo<Tree[]>(() => {
    const r = rng(3);
    const out: Tree[] = [];
    // keep the master view's line of sight to the building clear (trees frame it, as in the render)
    // also the booklet's side (north) and back (west) viewpoints (tools/options_pdf.py); cone half-angles cover the building + skin corners
    const [cx, , cz] = cfg.camera.master.position;
    const bx = 22.5, bz = -42.5;
    const eyes: [number, number, number][] = [[cx, cz, 0.3], [82, -42.5, 0.42], [32, -112, 0.5], [54, -6, 0.4], [52, -44, 0.55], [46, -20, 0.55]];   // + eye-level views
    const inBlock = (x: number, z: number) => BLOCKS.some((b) => x > b.x0 - 3 && x < b.x1 + 3 && z > b.z0 - 3 && z < b.z1 + 3);
    const nearEye = (x: number, z: number) => eyes.some(([ex, ez]) => Math.hypot(x - ex, z - ez) < 14);
    const blocks = (x: number, z: number) => inBlock(x, z) || nearEye(x, z) || eyes.some(([ex, ez, half]) => {
      let da = Math.abs(Math.atan2(z - ez, x - ex) - Math.atan2(bz - ez, bx - ex)); if (da > Math.PI) da = 2 * Math.PI - da;
      return da < half && Math.hypot(x - ex, z - ez) < Math.hypot(bx - ex, bz - ez);
    // junction sight triangle: no trees within 10 m of the plot's street corner (also keeps the walkthrough corner orbit clear)
    }) || Math.hypot(x - wallX, z - wallZ) < 10;
    const add = (x: number, z: number, h = 10 + r() * 7) => { if (!blocks(x, z)) out.push({ x, z, h, r: 3 + r() * 2.2 }); };
    for (let z = -150; z < 60; z += 7 + r() * 4) { add(fp0 + 1.5, z); add(fp2 - 1.3, z + 4); }        // street trees both sides
    for (let x = -60; x < 140; x += 8 + r() * 4) { if (x < rd1 + 2 && x > rd0 - 2) continue; add(x, cz0 + 1.6); add(x + 6, cr1 + 1.5); }
    for (let i = 0; i < 160; i++) {                                                                     // park/backdrop clusters
      const x = fp2 + 4 + r() * 90, z = -180 + r() * 220;
      if (Math.abs(z - (cz1 + 5)) < 8) continue;
      add(x, z, 9 + r() * 9);
    }
    for (let i = 0; i < 45; i++) add(2 + r() * 10, -77 + r() * 18, 8 + r() * 6);
    for (let i = 0; i < 90; i++) add(-110 + r() * 105, -160 + r() * 200, 8 + r() * 8);                 // west: trees between the context blocks                       // behind the building
    for (let i = 0; i < 260; i++) {                                                                    // distant tree line hides the horizon
      const a = r() * Math.PI * 2, d = 170 + r() * 120;
      out.push({ x: 22 + Math.cos(a) * d, z: -42 + Math.sin(a) * d, h: 12 + r() * 10, r: 5 + r() * 4 });
    }
    for (let z = -150; z < 60; z += 1.6 + r()) if (r() < 0.6 && !nearEye(fp2 + 2, z)) out.push({ x: fp2 + 1 + r() * 3, z, h: 0, r: 0.8 + r() * 0.6, bush: true });
    for (let z = -150; z < 60; z += 1.8 + r()) if (r() < 0.5 && Math.hypot(fp0 + 2.5 - wallX, z - wallZ) > 10 && !nearEye(fp0 + 2.5, z)) out.push({ x: fp0 + 2.5, z, h: 0, r: 0.6 + r() * 0.5, bush: true });   // footpath planting
    return out;
  }, [fp0, fp2, rd0, rd1, cz0, cz1, cr1, gnd.z0, gnd.z1, cfg.camera.master, wallX, wallZ]);

  const dashes = useMemo(() => {
    const out: number[] = [];
    for (let z = zA; z < zB; z += 6) out.push(z);
    return out;
  }, []);

  const roadTex = useMemo(() => {
    const a = T.asphalt.clone(); a.repeat.set((rd1 - rd0) / 6, (zB - zA) / 6); a.needsUpdate = true;
    const w = T.wet.clone(); w.repeat.set((rd1 - rd0) / 22, (zB - zA) / 22); w.needsUpdate = true;
    return { a, w };
  }, [T, rd0, rd1]);
  const pav = (w: number, d: number) => { const p = T.paving.clone(); p.repeat.set(w / 2, d / 2); p.needsUpdate = true; return p; };

  const slab = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, mat: JSX.Element, key: string) => (
    <mesh key={key} position={[(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]} receiveShadow>
      <boxGeometry args={[x1 - x0, y1 - y0, z1 - z0]} />{mat}
    </mesh>
  );

  return (
    <group name="__surroundings">
      <Sky night={night} />
      {night && <StreetLamps x={fp2 - 0.4} arm={-2.2} y={yTop} zs={[-130, -100, -70, -40, -10, 20, 50]} />}
      {/* lawn everywhere else */}
      <mesh rotation-x={-Math.PI / 2} position={[0, gnd.y1 - 0.17, 0]} receiveShadow>
        <planeGeometry args={[2400, 2400]} />
        <meshStandardMaterial map={T.grass} roughness={1} />
      </mesh>
      {/* main street: wet asphalt with reflections */}
      <mesh rotation-x={-Math.PI / 2} position={[(rd0 + rd1) / 2, yRoad, (zA + zB) / 2]} receiveShadow>
        <planeGeometry args={[rd1 - rd0, zB - zA]} />
        <MeshReflectorMaterial
          map={roadTex.a} roughnessMap={roadTex.w} color="#9ea2a6"
          blur={[300, 80]} resolution={1024} mixBlur={1} mixStrength={3.2} mixContrast={1.1}
          roughness={1} metalness={0.15} depthScale={0} mirror={0.6}
        />
      </mesh>
      {dashes.map((z) => slab(((rd0 + rd1) / 2) - 0.07, ((rd0 + rd1) / 2) + 0.07, z, z + 3, yRoad, yRoad + 0.006,
        <meshStandardMaterial color="#e8e6df" roughness={0.6} />, `d${z}`))}
      {/* cross street (plain asphalt) */}
      {slab(xA, rd0, cz1, cr1, yRoad - 0.01, yRoad, <meshStandardMaterial map={T.asphalt} color="#8e9296" roughness={0.55} />, 'cross')}
      {/* footpaths with kerbs */}
      {slab(fp0, fp1, zA, cz1, yRoad, yTop, <meshStandardMaterial map={pav(fp1 - fp0, cz1 - zA)} roughness={0.85} />, 'fpW')}
      {slab(rd1, fp2, zA, zB, yRoad, yTop, <meshStandardMaterial map={pav(fp2 - rd1, zB - zA)} roughness={0.85} />, 'fpE')}
      {slab(xA, fp0, cz0, cz1, yRoad, yTop, <meshStandardMaterial map={pav(fp0 - xA, cz1 - cz0)} roughness={0.85} />, 'fpN')}
      {slab(xA, rd0, cr1, Math.max(cr1 + 3, gnd.z1 + 0.3), yRoad, yTop, <meshStandardMaterial map={pav(rd0 - xA, 3)} roughness={0.85} />, 'fpS')}
      {slab(fp1 - 0.15, fp1, zA, cz1, yRoad, yTop + 0.02, <meshStandardMaterial color="#b9b6ae" roughness={0.8} />, 'kW')}
      {slab(rd1, rd1 + 0.15, zA, zB, yRoad, yTop + 0.02, <meshStandardMaterial color="#b9b6ae" roughness={0.8} />, 'kE')}
      <Vegetation trees={trees} leaves={T.leaves} />
      <Neighbour screen={T.screen} />
      <ContextBlocks />
    </group>
  );
}
