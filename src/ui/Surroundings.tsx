import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { BuildingConfig } from '../model/config';

/**
 * Realistic-style context (viewer only, never exported): sunny sky, the real road junction east of the plot with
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
function StreetLamps({ arm, y, lamps }: { arm: number; y: number; lamps: { x: number; z: number; ry: number }[] }) {
  return (
    <group name="__lamps">
      {lamps.map(({ x, z, ry }) => (
        <group key={`${x}_${z}`} position={[x, y, z]} rotation-y={ry}>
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
      : { top: { value: new THREE.Color('#2f7fd8') }, horizon: { value: new THREE.Color('#cfe1ee') }, ground: { value: new THREE.Color('#c9ccc8') }, cloud: { value: 1.0 } },   // sunny Chennai: deep blue sky, hazy horizon, few clouds
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform float cloud; uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; varying vec3 vP;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      void main(){ float y = vP.y;
        vec3 c = y > 0. ? mix(horizon, top, pow(smoothstep(0., .9, y), .7)) : ground;
        vec2 q = vP.xz / max(y, .08) * 1.6;                                   // soft overcast cloud mottling
        float cl = n(q) * .5 + n(q * 2.3) * .3 + n(q * 5.1) * .2;
        if (y > 0.) c = mix(c, vec3(cloud), smoothstep(.6, .9, cl) * .55 * smoothstep(0., .25, y));
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  }), [night]);
  return <mesh material={mat} renderOrder={-1}><sphereGeometry args={[1500, 32, 16]} /></mesh>;
}

/* ---------------------------------- trees ---------------------------------- */

/** kind: round (default) | ashoka (tall weeping column, Polyalthia) | rain (wide umbrella, rain tree / neem) | mango (dense dome) | palm (areca clump) */
type Tree = { x: number; z: number; h: number; r: number; bush?: boolean; kind?: 'ashoka' | 'rain' | 'mango' | 'palm' };

/**
 * Trees seen on site (photos 2026-12-08; model: north = +x, east = +z, south = −x, west = −z):
 * north boundary = Ashoka row + spreading rain trees just past the wall (photo from the neighbour side),
 * a big rain tree overhanging the north fence by the NE entry, tall trees past the west fence,
 * a mango at the SE corner and weeping Ashokas + areca palms on the south neighbour (top view from the south block).
 */
const SITE_TREES: Tree[] = [
  // north boundary, outside the wall (wall x ≈ 29.9 at z −58 → 33.0 at z −25)
  { x: 31.6, z: -56.5, h: 15, r: 1.7, kind: 'ashoka' },
  { x: 32.4, z: -49.0, h: 14, r: 1.6, kind: 'ashoka' },
  { x: 33.4, z: -40.5, h: 15, r: 1.7, kind: 'ashoka' },
  { x: 35.2, z: -46.5, h: 11, r: 5.0, kind: 'rain' }, { x: 36.5, z: -54.0, h: 12, r: 5.5, kind: 'rain' },
  { x: 35.6, z: -30.5, h: 14, r: 6.0, kind: 'rain' },                                               // NE entry: overhangs the fence
  { x: 38.5, z: -38.0, h: 13, r: 5.0, kind: 'mango' }, { x: 40.0, z: -60.0, h: 12, r: 5.0, kind: 'mango' },
  // west boundary, past the back fence (wall z ≈ −59)
  { x: 26.0, z: -63.0, h: 13, r: 4.5, kind: 'mango' }, { x: 20.5, z: -64.5, h: 17, r: 6.0, kind: 'rain' },
  { x: 30.0, z: -64.0, h: 16, r: 1.8, kind: 'ashoka' }, { x: 16.5, z: -62.5, h: 15, r: 1.7, kind: 'ashoka' },
  // south neighbour (wall x ≈ 14.5): weeping Ashokas at the SW, mango at the SE by the gate, areca palms in the garden
  { x: 11.8, z: -57.5, h: 18, r: 2.4, kind: 'ashoka' }, { x: 11.5, z: -53.0, h: 17, r: 2.2, kind: 'ashoka' }, { x: 12.0, z: -48.5, h: 16, r: 2.2, kind: 'ashoka' },
  { x: 12.0, z: -29.5, h: 12, r: 5.0, kind: 'mango' },
  { x: 11.0, z: -44.0, h: 6, r: 1.6, kind: 'palm' }, { x: 12.2, z: -40.5, h: 5.5, r: 1.5, kind: 'palm' }, { x: 11.2, z: -37.0, h: 6.5, r: 1.6, kind: 'palm' },
  { x: 12.4, z: -34.0, h: 5, r: 1.4, kind: 'palm' }, { x: 10.0, z: -41.5, h: 7, r: 1.7, kind: 'palm' },
];


function Vegetation({ trees, leaves }: { trees: Tree[]; leaves: THREE.Texture }) {
  const cardRef = useRef<THREE.InstancedMesh>(null!);
  const trunkRef = useRef<THREE.InstancedMesh>(null!);
  const { cards, trunks } = useMemo(() => {
    const r = rng(42);
    const cards: { m: THREE.Matrix4; c: THREE.Color }[] = [];
    const trunks: THREE.Matrix4[] = [];
    const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
    for (const t of trees) {
      const tint = new THREE.Color().setHSL(0.22 + r() * 0.07, 0.25 + r() * 0.2, 0.55 + r() * 0.25);
      if (t.kind === 'ashoka') {
        // tall weeping column: bare trunk below, sparser drooping leaf cards from ~40 % of the height up
        trunks.push(new THREE.Matrix4().compose(v.set(t.x, 0.45 + t.h * 0.45, t.z), q.identity(), s.set(0.24, t.h * 0.9, 0.24)));
        const n = Math.round(4 * t.h * t.r);
        const y0 = Math.max(5, t.h * 0.4);
        const tA = new THREE.Color().setHSL(0.25 + r() * 0.03, 0.45, 0.42 + r() * 0.1);
        for (let i = 0; i < n; i++) {
          const f = r(), y = y0 + f * (t.h - y0), rad = t.r * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, (1 - f) * 1.15))) * Math.sqrt(r());
          const a = r() * Math.PI * 2;
          v.set(t.x + Math.cos(a) * rad, y, t.z + Math.sin(a) * rad);
          e.set((r() - 0.5) * 0.5, a + r() * Math.PI, (r() - 0.5) * 0.5); q.setFromEuler(e);
          s.set(1.8 + r() * 0.6, 3.0 + r() * 1.2, 1);                                             // long hanging leaf cards
          cards.push({ m: new THREE.Matrix4().compose(v, q, s), c: tA.clone().multiplyScalar(0.6 + 0.4 * f) });
        }
        continue;
      }
      if (t.kind === 'palm') {
        // areca clump: 3 slim stems, frond cards fanned at the top
        for (let k = 0; k < 3; k++) {
          const ox = (r() - 0.5) * 0.8, oz = (r() - 0.5) * 0.8, hh = t.h * (0.75 + r() * 0.25);
          trunks.push(new THREE.Matrix4().compose(v.set(t.x + ox, 0.45 + hh / 2, t.z + oz), q.identity(), s.set(0.09, hh, 0.09)));
          for (let i = 0; i < 9; i++) {
            const a = (i / 9) * Math.PI * 2 + r();
            v.set(t.x + ox + Math.cos(a) * t.r * 0.55, 0.45 + hh - 0.3, t.z + oz + Math.sin(a) * t.r * 0.55);
            e.set(0, -a, -0.5 - r() * 0.4, 'YXZ'); q.setFromEuler(e);
            cards.push({ m: new THREE.Matrix4().compose(v, q, s.set(t.r * 1.2, 0.5, 1)), c: new THREE.Color().setHSL(0.24, 0.5, 0.45 + r() * 0.1) });
          }
        }
        continue;
      }
      const umb = t.kind === 'rain';
      const crownY = t.bush ? t.r * 0.45 + 0.5 : t.h - t.r * (umb ? 0.45 : 0.9);
      const ry = t.bush ? t.r * 0.55 : t.r * (umb ? 0.42 : t.kind === 'mango' ? 0.75 : 0.85);
      const n = t.bush ? Math.round(26 * t.r) : t.r > 5.5 ? Math.round(3.5 * t.r * t.r) : Math.round(13 * t.r * t.r);
      if (t.kind === 'mango') tint.setHSL(0.27, 0.5, 0.32 + r() * 0.08);              // dark glossy mango green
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

// Roads from the satellite map (north = +x, east = +z; map rotated 18° to the plot axis, 0.256 m/px, anchored on the gate).
// No road on the north: one main road runs past the gate and bends north-west; Kalluri Rd is a side road off it at J.
const J: [number, number] = [42, -1];   // ~30 m from the gate: Kalluri Rd branches off the main road here (no junction)
const ROADS: { w: number; pts: [number, number][] }[] = [
  { w: 10, pts: [[-220, -15], [-19, -18], [-4.6, -18.7], [18.1, -15.3], J, [60, 9], [72, 22], [84, 49.4], [200, 95]] },   // main road: College Rd past the gate, continuing north-east as Kalluri (= College) Rd
  { w: 7, pts: [J, [54.7, -43.4], [64.5, -54.6], [84, -77], [200, -150]] },   // side road off it at J, north-west past the Met compound
];
type Seg = { a: [number, number]; b: [number, number]; w: number; first: boolean };
const SEGS: Seg[] = ROADS.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i], b, w: r.w, first: i === 0 })));
const segDist = (x: number, z: number, { a, b }: Seg) => {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
};
/** within margin m of any carriageway edge */
const onRoad = (x: number, z: number, m: number) => SEGS.some((s) => segDist(x, z, s) < s.w / 2 + m);
/** walk a segment: points every ~step m on side sgn at offset off; skips the junction mouth */
const along = (s: Seg, step: () => number, off: number, sgn: number, fn: (x: number, z: number, ry: number) => void) => {
  const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], L = Math.hypot(dx, dz), nx = -dz / L * sgn, nz = dx / L * sgn;
  for (let t = s.first ? 12 : 0; t < L; t += step()) fn(s.a[0] + dx / L * t + nx * off, s.a[1] + dz / L * t + nz * off, Math.atan2(-nz, nx));
};

type Smp = { x: number; z: number; tx: number; tz: number; m: number; s: number };   // centre, unit tangent, mitre scale, arc length
/** dense centreline samples with mitred tangents at the bends */
const sample = (pts: [number, number][], step = 0.4): Smp[] => {
  const out: Smp[] = []; let s = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / L, tz = (bz - az) / L;
    const n = Math.max(1, Math.round(L / step));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      let ttx = tx, ttz = tz, m = 1;
      if (k === n && i < pts.length - 2) {
        const [cx, cz] = pts[i + 2], L2 = Math.hypot(cx - bx, cz - bz);
        ttx = tx + (cx - bx) / L2; ttz = tz + (cz - bz) / L2;
        const l = Math.hypot(ttx, ttz); ttx /= l; ttz /= l; m = 1 / (ttx * tx + ttz * tz);
      }
      out.push({ x: ax + (bx - ax) * k / n, z: az + (bz - az) * k / n, tx: ttx, tz: ttz, m, s: s + L * k / n });
    }
    s += L;
  }
  return out;
};
/** ribbon along the samples: 'flat' = band o0..o1 at height y0, 'wall' = vertical face at offset o0 from y0 to y1 (normal face*n);
 *  quads whose mid-offset point passes skip() are left out */
function strip(sm: Smp[], skip: ((x: number, z: number) => boolean) | null, kind: 'flat' | 'wall', o0: number, o1: number, y0: number, y1: number, face = 1) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  const P = (p: Smp, o: number) => [p.x - p.tz * o * p.m, p.z + p.tx * o * p.m];
  const om = kind === 'flat' ? (o0 + o1) / 2 : o0;
  for (let i = 0; i < sm.length - 1; i++) {
    const a = sm[i], b = sm[i + 1];
    if (skip) { const [ax, az] = P(a, om), [bx, bz] = P(b, om); if (skip(ax, az) || skip(bx, bz)) continue; }
    let q: number[][];
    if (kind === 'flat') {
      const [a0x, a0z] = P(a, o0), [a1x, a1z] = P(a, o1), [b0x, b0z] = P(b, o0), [b1x, b1z] = P(b, o1);
      q = [[a0x, y0, a0z, a.s, o0], [b0x, y0, b0z, b.s, o0], [b1x, y0, b1z, b.s, o1], [a1x, y0, a1z, a.s, o1]];
    } else {
      const [ax, az] = P(a, o0), [bx, bz] = P(b, o0);
      q = [[ax, y0, az, a.s, y0], [bx, y0, bz, b.s, y0], [bx, y1, bz, b.s, y1], [ax, y1, az, a.s, y1]];
    }
    const N = kind === 'flat' ? [0, 1, 0] : [-a.tz * face, 0, a.tx * face];
    // wind so the geometric front face matches N (DoubleSide flips the normal on back faces)
    const e1 = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], e2 = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
    const c = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const order = c[0] * N[0] + c[1] * N[1] + c[2] * N[2] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const k of order) { pos.push(q[k][0], q[k][1], q[k][2]); uv.push(q[k][3], q[k][4]); nor.push(N[0], N[1], N[2]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

export function Surroundings({ cfg, night = false, trees: showTrees = true }: { cfg: BuildingConfig; night?: boolean; trees?: boolean }) {
  const T = useTextures();
  const gnd = cfg.site.ground;
  // street sits right outside the boundary wall (no deep setback): footpath from the wall line, then the carriageway;
  // laid over the site slab so the plot's paving does not run under the road
  const yRoad = gnd.y1 + 0.01, yTop = gnd.y1 + 0.16;

  const trees = useMemo<Tree[]>(() => {
    const r = rng(3);
    const out: Tree[] = [...SITE_TREES];
    const nearSite = (x: number, z: number) => SITE_TREES.some((t) => Math.hypot(x - t.x, z - t.z) < Math.max(3, t.r));
    // keep the master view's line of sight to the building clear (trees frame it, as in the render)
    // also the booklet's side (north) and back (west) viewpoints (tools/options_pdf.py); cone half-angles cover the building + skin corners
    const [cx, , cz] = cfg.camera.master.position;
    const bx = 22.5, bz = -42.5;
    const eyes: [number, number, number][] = [[cx, cz, 0.3], [82, -42.5, 0.42], [32, -112, 0.5], [54, -6, 0.4], [52, -44, 0.55], [46, -20, 0.55]];   // + eye-level views
    // ?clear=1 (render views, tools/views.py): wider cones from the render eyes, and site trees in them go too
    const clear = new URLSearchParams(location.search).get('clear') === '1';
    if (clear) eyes.push([72, 0.7, 0.6], [82, -42.5, 0.6], [58, -8, 0.6], [-30, -95, 0.6], [36, -35, 0.9], [-40, -42.5, 0.5], [22, 20, 0.5]);
    const inBlock = (x: number, z: number) => BLOCKS.some((b) => x > b.x0 - 3 && x < b.x1 + 3 && z > b.z0 - 3 && z < b.z1 + 3);
    const nearEye = (x: number, z: number) => eyes.some(([ex, ez]) => Math.hypot(x - ex, z - ez) < 14);
    const blocks = (x: number, z: number) => inBlock(x, z) || nearEye(x, z) || eyes.some(([ex, ez, half]) => {
      let da = Math.abs(Math.atan2(z - ez, x - ex) - Math.atan2(bz - ez, bx - ex)); if (da > Math.PI) da = 2 * Math.PI - da;
      return da < half && Math.hypot(x - ex, z - ez) < Math.hypot(bx - ex, bz - ez);
    // junction sight triangle: no trees within 12 m of the junction; no trunks on a road or footpath
    }) || Math.hypot(x - J[0], z - J[1]) < 12 || onRoad(x, z, 3.5);
    const add = (x: number, z: number, h = 10 + r() * 7) => { if (!blocks(x, z) && !nearSite(x, z)) out.push({ x, z, h, r: 3 + r() * 2.2 }); };
    for (const s of SEGS) for (const sg of [1, -1]) along(s, () => 8 + r() * 5, s.w / 2 + 4.2, sg, (x, z) => add(x, z));   // roadside trees
    for (let i = 0; i < 160; i++) add(48 + r() * 90, -180 + r() * 220, 9 + r() * 9);                    // Met campus / backdrop clusters
    for (let i = 0; i < 45; i++) add(2 + r() * 10, -77 + r() * 18, 8 + r() * 6);
    for (let i = 0; i < 90; i++) add(-110 + r() * 105, -160 + r() * 200, 8 + r() * 8);                 // west: trees between the context blocks                       // behind the building
    for (let i = 0; i < 260; i++) {                                                                    // distant tree line hides the horizon
      const a = r() * Math.PI * 2, d = 170 + r() * 120;
      const x = 22 + Math.cos(a) * d, z = -42 + Math.sin(a) * d;
      if (!onRoad(x, z, 3)) out.push({ x, z, h: 12 + r() * 10, r: 5 + r() * 4 });
    }
    for (const s of SEGS) for (const sg of [1, -1]) along(s, () => 1.6 + r(), s.w / 2 + 3.6, sg, (x, z) => {   // verge planting
      if (r() < 0.5 && !onRoad(x, z, 3.2) && !nearEye(x, z) && Math.hypot(x - J[0], z - J[1]) > 14) out.push({ x, z, h: 0, r: 0.6 + r() * 0.6, bush: true });
    });
    return clear ? out.filter((t) => t.h < 4 || !blocks(t.x, t.z)) : out;
  }, [cfg.camera.master]);

  // roads as mitred ribbons (no gaps or overlaps at bends): carriageway, 3 m raised footpaths with kerbs;
  // the side road cuts through the main road's footpath and its own footpaths stop at the main road's back edge
  const roads = useMemo(() => {
    const [main, br] = ROADS;
    const brSeg = SEGS.find((s) => s.w === br.w && s.a === J)!;
    const mainSegs = SEGS.filter((s) => s.w === main.w);
    const nearMain = (x: number, z: number, m: number) => mainSegs.some((s) => segDist(x, z, s) < s.w / 2 + m);
    const tex = (t: THREE.Texture, rep: number) => { const c = t.clone(); c.repeat.set(rep, rep); c.needsUpdate = true; return c; };
    const mats = {
      asphalt: new THREE.MeshStandardMaterial({ map: tex(T.asphalt, 1 / 6), color: '#8e9296', roughness: 0.6, side: THREE.DoubleSide }),
      pave: new THREE.MeshStandardMaterial({ map: tex(T.paving, 1 / 2), roughness: 0.85, side: THREE.DoubleSide }),
      kerb: new THREE.MeshStandardMaterial({ color: '#b9b6ae', roughness: 0.8, side: THREE.DoubleSide }),
      dash: new THREE.MeshStandardMaterial({ color: '#e8e6df', roughness: 0.6 }),
    };
    const parts: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
    const dashes: { x: number; z: number; ry: number }[] = [];
    ROADS.forEach((r, ri) => {
      const sm = sample(r.pts), h = r.w / 2, isMain = ri === 0;
      const skipFp = isMain ? (x: number, z: number) => segDist(x, z, brSeg) < br.w / 2 : (x: number, z: number) => nearMain(x, z, 3.05);
      const y = isMain ? yRoad : yRoad - 0.003;
      parts.push({ geo: strip(sm, null, 'flat', -h, h, y, 0), mat: mats.asphalt });
      for (const sg of [1, -1]) {
        parts.push({ geo: strip(sm, skipFp, 'flat', sg * h, sg * (h + 3), yTop, 0), mat: mats.pave });
        parts.push({ geo: strip(sm, skipFp, 'flat', sg * h, sg * (h + 0.15), yTop + 0.002, 0), mat: mats.kerb });
        parts.push({ geo: strip(sm, skipFp, 'wall', sg * h, 0, yRoad - 0.01, yTop + 0.002, -sg), mat: mats.kerb });
        parts.push({ geo: strip(sm, skipFp, 'wall', sg * (h + 3), 0, gnd.y1 - 0.2, yTop, sg), mat: mats.pave });
      }
      for (const p of sm) if (p.s % 6 < 0.4 && (isMain || !nearMain(p.x, p.z, 0.5)))
        dashes.push({ x: p.x + p.tx * 1.5, z: p.z + p.tz * 1.5, ry: Math.atan2(-p.tz, p.tx) });
    });
    const lamps: { x: number; z: number; ry: number }[] = [];
    // lamps on the side away from the building so their 15 m reach stays off the facade
    for (const s of SEGS) {
      const mx = (s.a[0] + s.b[0]) / 2, mz = (s.a[1] + s.b[1]) / 2, dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1];
      const sg = Math.sign((-dz) * (mx - 22.5) + dx * (mz + 42.5)) || 1;
      let k = 0; along(s, () => 30, s.w / 2 + 2.6, sg, (x, z, ry) => { if (k++ < 7 && (s.w !== br.w || !nearMain(x, z, 3))) lamps.push({ x, z, ry }); });
    }
    return { parts, dashes, dashMat: mats.dash, lamps };
  }, [T, yRoad, yTop, gnd.y1]);

  return (
    <group name="__surroundings">
      <Sky night={night} />
      {night && <StreetLamps arm={-2.2} y={yTop} lamps={roads.lamps} />}
      {/* lawn everywhere else */}
      <mesh rotation-x={-Math.PI / 2} position={[0, gnd.y1 - 0.17, 0]} receiveShadow>
        <planeGeometry args={[2400, 2400]} />
        <meshStandardMaterial map={T.grass} roughness={1} />
      </mesh>
      {/* roads from the site map: College Rd past the gate (main), Met road branching north-west */}
      {roads.parts.map((p, i) => <mesh key={`rp${i}`} geometry={p.geo} material={p.mat} receiveShadow />)}
      {roads.dashes.map((d, i) => (
        <mesh key={`rd${i}`} position={[d.x, yRoad + 0.003, d.z]} rotation-y={d.ry} material={roads.dashMat}>
          <boxGeometry args={[3, 0.006, 0.14]} />
        </mesh>
      ))}
      {showTrees && <Vegetation trees={trees} leaves={T.leaves} />}
      <Neighbour screen={T.screen} />
      <ContextBlocks />
    </group>
  );
}
