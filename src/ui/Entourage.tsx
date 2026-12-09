import { Suspense, useMemo } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import type { BuildingConfig } from '../model/config';

/** scale figures for proportion in the canopy zone (user 2026-12-08): a parked car + a standing person.
 *  car: three.js examples ferrari.glb, served from public/assets/models; Draco decoder in public/draco */
const CAR = 'assets/models/ferrari.glb', DRACO = 'draco/';

function Car({ x, y, z }: { x: number; y: number; z: number }) {
  const { scene } = useGLTF(CAR, DRACO);
  const obj = useMemo(() => {
    const o = scene.clone(true);
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = m.receiveShadow = true;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat?.name === 'Body_Color' || mat?.name === 'Ferrari_Yellow') {   // neutral metallic paint
        m.material = new THREE.MeshPhysicalMaterial({ color: '#2b2f36', metalness: 0.9, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 });
      }
    });
    return o;
  }, [scene]);
  // model: length along z, wheels on y = 0 → parked along the passage
  return <primitive object={obj} position={[x, y, z]} />;
}

/** office man (user 2026-12-08), 5'10" (1.778 m), mid-stride walking towards +z (local), briefcase in the left hand */
function Person({ x, y, z, ry }: { x: number; y: number; z: number; ry: number }) {
  const obj = useMemo(() => {
    const M = (c: string, r = 0.75) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
    const suit = M('#2c3340'), shirt = M('#eef0f2', 0.6), tie = M('#7a1f2b', 0.5), skin = M('#b9825f', 0.65), hair = M('#1e1a17', 0.8), shoe = M('#141414', 0.35), bag = M('#3b2418', 0.45);
    const cap = (r: number, l: number, m: THREE.Material, py = -l / 2 - r) => { const o = new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 8, 20), m); o.position.y = py; return o; };
    const pivot = (px: number, py: number, pz: number, rx = 0) => { const g = new THREE.Group(); g.position.set(px, py, pz); g.rotation.x = rx; return g; };
    const root = new THREE.Group();
    // legs: rotation.x < 0 swings the foot forward (+z)
    const leg = (sx: number, hip: number, knee: number, ankle: number) => {
      const h = pivot(sx * 0.1, 0.93, 0, hip); h.add(cap(0.075, 0.32, suit));
      const k = pivot(0, -0.46, 0, knee); k.add(cap(0.062, 0.33, suit)); h.add(k);
      const a = pivot(0, -0.44, 0, ankle);
      const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.17, 8, 16), shoe); f.rotation.x = Math.PI / 2; f.scale.set(1.1, 1, 0.8); f.position.set(0, -0.025, 0.05); a.add(f);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.07, 0.06, 20), suit); cuff.position.y = 0.03; a.add(cuff); k.add(a);
      root.add(h);
    };
    leg(1, -0.38, 0.12, 0.26);    // left leg forward, heel strike
    leg(-1, 0.32, 0.42, -0.2);    // right leg back, toe off
    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.16, 0.21), suit); pelvis.position.y = 0.95; root.add(pelvis);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.3, 10, 28), suit); torso.scale.set(1.15, 1, 0.68); torso.position.y = 1.24; root.add(torso);
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.16, 0.02), shirt); v.position.set(0, 1.4, 0.11); root.add(v);
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.24, 0.02), tie); t.position.set(0, 1.33, 0.122); root.add(t);
    const neck = cap(0.05, 0.05, skin, 1.52); root.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 32, 24), skin); head.scale.set(0.92, 1.15, 1); head.position.y = 1.64; root.add(head);
    const hr = new THREE.Mesh(new THREE.SphereGeometry(0.104, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2.1), hair); hr.scale.set(0.95, 1.1, 1.05); hr.position.set(0, 1.655, -0.01); root.add(hr);
    // detail: ears, nose, shirt collar, lapels, jacket hem + buttons, belt
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 10), skin); ear.scale.set(0.45, 1.3, 0.9); ear.position.set(sx * 0.093, 1.635, -0.005); root.add(ear);
      const lap = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.24, 0.012), suit); lap.position.set(sx * 0.07, 1.36, 0.118); lap.rotation.z = sx * 0.32; root.add(lap);
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.035, 0.012), shirt); col.position.set(sx * 0.035, 1.49, 0.07); col.rotation.set(-0.3, 0, sx * 0.5); root.add(col);
    }
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.045, 12), skin); nose.rotation.x = Math.PI / 2.4; nose.position.set(0, 1.625, 0.1); root.add(nose);
    const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.215, 0.16, 32, 1, true), suit); hem.scale.set(1, 1, 0.68); hem.position.y = 0.98; (hem.material as THREE.Material).side = THREE.DoubleSide; root.add(hem);
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.03, 32), shoe); belt.scale.set(1, 1, 0.66); belt.position.y = 1.03; root.add(belt);
    for (const by of [1.17, 1.08]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.009, 10, 8), shoe); b.position.set(0, by, 0.118); root.add(b); }
    // arms swing opposite the legs; the left hand carries the briefcase
    const arm = (sx: number, sh: number, el: number, withBag: boolean) => {
      const s = pivot(sx * 0.215, 1.43, 0, sh); s.rotation.z = sx * 0.06; s.add(cap(0.052, 0.22, suit));
      const e = pivot(0, -0.31, 0, el); e.add(cap(0.045, 0.2, suit));
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.045, 20, 14), skin); hand.scale.set(0.7, 1.25, 1); hand.position.y = -0.315; e.add(hand);
      const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.02, 16), shirt); sc.position.y = -0.27; e.add(sc);
      if (withBag) {
        const b = pivot(0, -0.33, 0, -(sh + el));   // keep the case hanging plumb
        const c = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.3, 0.42), bag); c.position.y = -0.17; b.add(c);
        const hd = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 8, 20, Math.PI), shoe); hd.rotation.y = Math.PI / 2; hd.position.y = -0.02; b.add(hd); e.add(b);
      }
      s.add(e); root.add(s);
    };
    arm(1, 0.28, -0.12, true);     // left arm back (left leg forward)
    arm(-1, -0.32, -0.35, false);  // right arm forward
    root.scale.setScalar(1.778 / 1.767);   // 5'10" = 1.778 m sole → crown (modelled 1.767 standing)
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true; });
    return root;
  }, []);
  return <primitive object={obj} position={[x, y, z]} rotation-y={ry} />;
}

export function Entourage({ cfg }: { cfg: BuildingConfig }) {
  const xs = cfg.floors.glassLine.x1 + 0.6, c = cfg.canopy, y = cfg.site.ground.y1, zc = (c.z0 + c.z1) / 2;
  return (
    <Suspense fallback={null}>
      <Car x={xs + 1.6} y={y} z={zc - 0.3} />
      <Person x={xs + 1.3} y={y} z={c.z1 - 0.7} ry={-Math.PI / 2} />   {/* past the car, walking towards the building entrance (−x) */}
    </Suspense>
  );
}

useGLTF.preload(CAR, DRACO);
