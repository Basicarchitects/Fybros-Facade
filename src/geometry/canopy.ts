import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingConfig, Profile, Vec2 } from '../model/config';
import type { Materials } from '../materials/materials';
import { box, group, mesh, MeshBuilder, setOutline } from './util';
import { evalPerimeter, sampleProfile, segAt } from './perimeter';
import { clipPanel, emitPiece, type PanelPiece, type SkinLayout, type SurfaceMap } from './skin';
import { apertureLoops, holeDiameter, holeTypeOf, makeField } from './apertureField';

/** Baseline: the separate white porch canopy (F5 off). */
function baselineCanopy(cfg: BuildingConfig, m: Materials, layout?: SkinLayout): THREE.Group {
  const c = cfg.canopy;
  if (c.wall) return wallCanopy(cfg, m);
  if (c.glass && layout) return glassCanopy(cfg, m, layout);
  return group('Canopy', [mesh('Canopy_Slab', box(c.x0, c.x1, c.y0, c.y1, c.z0, c.z1), m.canopy)]);
}

/** north facade column joints (z) on the right face, and the GRC wall-panel span in the canopy zone:
 *  canopy ± 300, the +z end snapped back to the last full panel joint (user 2026-12-08: no partial end panel) */
export function northGrid(cfg: BuildingConfig) {
  const O = cfg.skin.outline, Or = typeof O.r === 'number' ? O.r : O.r[0], fc = cfg.skin.faces.find((f) => f.id === 'right')?.cols ?? 18;
  const gz0 = O.z0 + Or, gp = (O.z1 - O.z0 - 2 * Or) / fc;
  const grid = (a: number, b: number) => { const r: number[] = []; for (let k = Math.ceil((a - gz0) / gp + 0.15); gz0 + k * gp < b - 0.15 * gp; k++) r.push(gz0 + k * gp); return r; };
  const c = cfg.canopy, ze = gz0 + Math.floor((c.z1 + 0.3 - gz0) / gp) * gp;
  return { grid, span: [c.z0 - 0.3, ze] as [number, number] };
}

/** canopy off the boundary wall (user sketch 2026-12-07): spider glass from the raised boundary wall to the L1 slab edge,
 *  top = canopy y1 (flush with the slab); below it a flat GRC shade, the north panel's round punctures (Ø290, 75 apart). */
function wallCanopy(cfg: BuildingConfig, m: Materials): THREE.Group {
  const c = { ...cfg.canopy, z1: Math.min(cfg.canopy.z1, northGrid(cfg).span[1]) }, W = c.wall!, zc = (c.z0 + c.z1) / 2, L = c.z1 - c.z0;
  // inner face of the boundary wall arm facing the building: x = wx(z)
  let best: { ax: number; az: number; dx: number; dz: number; x: number } | null = null;
  for (const ring of cfg.site.walls) for (let i = 0; i + 1 < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[i + 1];
    if (az === bz || (az - zc) * (bz - zc) > 0) continue;
    const x = ax + ((zc - az) / (bz - az)) * (bx - ax);
    if (x > cfg.skin.outline.x1 && (!best || x < best.x)) best = { ax, az, dx: bx - ax, dz: bz - az, x };
  }
  if (!best) return group('Canopy', []);
  const B = best, wx = (z: number) => B.ax + ((z - B.az) / B.dz) * B.dx;
  const xs = cfg.floors.glassLine.x1 + 0.6;                                // slab edge, 600 out from the glass line
  const gTop = c.y1, gBot = gTop - 0.026, yArm = gBot - 0.03, yBeam = gBot - 0.1, yG = gTop - (c.shadeDrop ?? W.gap), tG = cfg.skin.thickness;
  // user 2026-12-08: bays on the north facade panel grid (right face: 18 cols over the straight run, 50 joints)
  const { grid, span } = northGrid(cfg);
  const zj = [c.z0, ...grid(c.z0, c.z1), c.z1], nP = zj.length - 1;
  const ni = (g: THREE.BufferGeometry) => { const r = g.index ? g.toNonIndexed() : g; r.deleteAttribute('uv'); return r; };
  const strip: THREE.BufferGeometry[] = [], steel: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], grc: THREE.BufferGeometry[] = [], louvre: THREE.BufferGeometry[] = [];
  const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
    const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r, r, d.length(), 12);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    steel.push(ni(g));
  };
  // flat plate from a plan shape (x, z), top at y, thickness t
  const plate = (sh: THREE.Shape, y: number, t: number) => {
    const g = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false, curveSegments: 24 });
    g.rotateX(Math.PI / 2);                                                // (x, z) shape → plan, extruded downwards
    g.translate(0, y, 0);
    return ni(g);
  };
  const quad = (pts: [number, number][]) => { const sh = new THREE.Shape(); sh.moveTo(...pts[0]); pts.slice(1).forEach((q) => sh.lineTo(...q)); sh.closePath(); return sh; };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  // laminated panes wall → slab, 12 mm joints, 20 mm off the wall
  for (let i = 0; i < nP; i++) {
    const z0 = zj[i] + 0.006, z1 = zj[i + 1] - 0.006;
    glass.push(plate(quad([[xs, z0], [wx(z0) - 0.02, z0], [wx(z1) - 0.02, z1], [xs, z1]]), gTop, 0.026));
  }
  // steel beams wall → slab at the pane joints (80×100), spiders near each end, hangers to the GRC shade
  const gx0 = xs + 0.1, gx1 = (z: number) => wx(z) - 0.02;   // shade slab edge → boundary wall
  for (const z of zj) {
    const zA = Math.max(c.z0, z - 0.04), zB = Math.min(c.z1, z + 0.04);
    steel.push(ni(box(xs - 0.15, wx(z) + 0.1, yBeam - 0.1, yBeam, zA, zB)));
    // user 2026-12-08: linear LED strip in an aluminium channel under each beam (soffit), 30 wide opal diffuser, slab → wall
    if (zB - zA > 0.05) {
      steel.push(ni(box(xs + 0.05, wx(z) - 0.08, yBeam - 0.115, yBeam - 0.1, z - 0.022, z + 0.022)));
      strip.push(ni(box(xs + 0.07, wx(z) - 0.1, yBeam - 0.122, yBeam - 0.115, z - 0.015, z + 0.015)));
    }
    for (const x of [xs + 0.3, wx(z) - 0.3]) {
      rod(V(x, yBeam, z), V(x, yArm, z), 0.035);
      for (const sz of [-1, 1]) {
        if (z + sz * 0.01 < c.z0 || z + sz * 0.01 > c.z1) continue;
        for (const sx of [-1, 1]) {
          const e = V(x + sx * 0.13, yArm, z + sz * 0.13);
          rod(V(x, yArm, z), e, 0.014);
          rod(e, e.clone().setY(gTop + 0.012), 0.022);                       // point fixing through the glass
        }
      }
    }
    if (c.shade !== 'none') for (const x of [gx0 + 0.3, gx1(z) - 0.3]) rod(V(x, yBeam - 0.1, z), V(x, yG, z), 0.008);   // Ø16 hanger
  }
  if (c.shade === 'louvre') {
    // terracotta louvres: 50 × 150 blades running slab → wall (x) at 200 c/c along the passage, clear of the hangers,
    // hung from two 20 mm steel carriers running along the passage
    const bw = 0.05, bd = 0.15, pitch = 0.2, n = Math.floor((L - 0.1) / pitch), z00 = zc - ((n - 1) * pitch) / 2;
    for (let k = 0; k < n; k++) {
      const z = z00 + k * pitch;
      if (zj.some((q) => Math.abs(q - z) < 0.045)) continue;
      louvre.push(ni(box(gx0, wx(z) - 0.03, yG - bd, yG, z - bw / 2, z + bw / 2)));
    }
    for (const x of [gx0 + 0.3, Math.min(wx(c.z0), wx(c.z1)) - 0.35]) steel.push(ni(box(x - 0.02, x + 0.02, yG, yG + 0.02, c.z0 + 0.02, c.z1 - 0.02)));
  }
  // GRC shade: one 3000 panel per bay, the north panel's pattern: staggered (hex) rows of round holes, N size + gap + border
  const J = cfg.skin.apertures.jaali, d = J?.grad?.d.N ?? 0.29, P = d + (J?.grad?.gap ?? 0.075), bord = J?.border ?? 0.075, r = d / 2;
  for (let i = 0; c.shade === 'grc' && i < nP; i++) {
    const z0 = zj[i] + 0.005, z1 = zj[i + 1] - 0.005, sh = quad([[gx0, z0], [gx1(z0), z0], [gx1(z1), z1], [gx0, z1]]);
    // as on the wall: u (across the panel) = z, y (along the panel) = x
    const U0 = z0 + bord + r, U1 = z1 - bord - r, Y0 = gx0 + bord + r, Y1 = Math.min(gx1(z0), gx1(z1)) - bord - r;
    const h = (P * Math.sqrt(3)) / 2, uc = (U0 + U1) / 2, nr = Math.floor((Y1 - Y0) / h + 1e-9), yb = (Y0 + Y1) / 2 - (nr * h) / 2;
    const nu = Math.ceil((U1 - U0) / P) + 1;
    for (let k = 0; k <= nr; k++) for (let cc = -nu; cc <= nu; cc++) {
      const u = uc + cc * P + (k % 2 ? P / 2 : 0), y = yb + k * h;
      if (u < U0 - 1e-9 || u > U1 + 1e-9) continue;
      const hp = new THREE.Path();
      hp.absarc(y, u, r, 0, Math.PI * 2, true);
      sh.holes.push(hp);
    }
    grc.push(plate(sh, yG, tG));
  }
  // boundary wall raised behind the canopy (local frame along the wall)
  const t = new THREE.Vector3(B.dx, 0, B.dz).normalize();
  if (t.z < 0) t.negate();
  const M = new THREE.Matrix4().makeBasis(t, new THREE.Vector3(0, 1, 0), new THREE.Vector3(-t.z, 0, t.x)).setPosition(wx(zc), 0, zc);
  // user 2026-12-08: no solid raise; vertical north-facade GRC jaali panels on 80×80 SHS posts + rails over the wall,
  // from the grill start (wall top below) to 300 above the glass; posts carry the glass beams
  // panels = north facade module: 1.194 wide (grid pitch − 50 joint) × first row height, rows from the top, cut row at the bottom
  const hang = c.hang ?? 'rods', wy0 = cfg.site.grill?.y0 ?? cfg.site.wallY[1], wy1 = hang === 'low' ? gTop : gTop + 0.3, tz = Math.abs(t.z) || 1;
  const uOf = (z: number) => (z - zc) / tz, U0w = uOf(span[0]), U1w = uOf(span[1]);
  const uj = [U0w, ...grid(span[0], span[1]).map(uOf), U1w];
  const rh = cfg.skin.rowHeights[0], jv = cfg.skin.jointV, jh = cfg.skin.jointU / 2;
  const yj = [wy1]; while (yj[yj.length - 1] - rh > wy0 + 0.3) yj.push(yj[yj.length - 1] - rh); yj.push(wy0); yj.reverse();
  const mastTop = wy1 + 0.6, wc = -0.115, frame: THREE.BufferGeometry[] = [], wgrc: THREE.BufferGeometry[] = [];
  // user 2026-12-08: vertical panels can carry the east facade jaali (its hole Ø) instead of the north one
  const dW = J?.grad?.d[c.wallPanel ?? 'N'] ?? d, PW = dW + (J?.grad?.gap ?? 0.075), rW = dW / 2;
  // 80×80 SHS posts at every vertical joint; those inside the canopy run on up as suspension masts
  for (const u of uj) {
    const zw = zc + u * tz, mast = hang !== 'low' && zj.some((q) => Math.abs(q - zw) < 0.05);
    frame.push(ni(box(u - 0.04, u + 0.04, wy0, mast ? mastTop : wy1, wc - 0.04, wc + 0.04)));
  }
  for (const y of yj) { const yy = Math.min(wy1 - 0.04, Math.max(wy0 + 0.04, y)); frame.push(ni(box(U0w, U1w, yy - 0.04, yy + 0.04, wc - 0.04, wc + 0.04))); }
  for (let i = 0; i + 1 < uj.length; i++) for (let j = 0; j + 1 < yj.length; j++) {
    const u0 = uj[i] + jh, u1 = uj[i + 1] - jh, y0 = yj[j] + jv / 2, y1 = yj[j + 1] - jv / 2;
    if (u1 - u0 < 0.15) continue;
    const sh = quad([[u0, y0], [u1, y0], [u1, y1], [u0, y1]]);
    const A0 = u0 + bord + rW, A1 = u1 - bord - rW, Y0 = y0 + bord + rW, Y1 = y1 - bord - rW;
    const h = (PW * Math.sqrt(3)) / 2, ac = (A0 + A1) / 2, nr = Math.floor((Y1 - Y0) / h + 1e-9), yb = (Y0 + Y1) / 2 - (nr * h) / 2;
    const na = Math.ceil((A1 - A0) / PW) + 1;
    for (let k = 0; k <= nr; k++) for (let cc = -na; cc <= na; cc++) {
      const uu = ac + cc * PW + (k % 2 ? PW / 2 : 0), y = yb + k * h;
      if (uu < A0 - 1e-9 || uu > A1 + 1e-9) continue;
      const hp = new THREE.Path();
      hp.absarc(uu, y, rW, 0, Math.PI * 2, true);
      sh.holes.push(hp);
    }
    const g = new THREE.ExtrudeGeometry(sh, { depth: tG, bevelEnabled: false, curveSegments: 24 });
    g.translate(0, 0, wc - tG / 2);
    wgrc.push(ni(g));
  }
  const wall = mergeGeometries(wgrc)!.applyMatrix4(M);
  wall.computeVertexNormals();
  steel.push(...frame.map((g) => g.applyMatrix4(M)));
  // suspension: Ø20 tie rods from each mast top (mast 600 above the GRC) to the cantilever tip (outer spider), 20 above the glass
  for (const z of zj) {
    if (hang !== 'rods' || z > span[1] + 0.05) continue;
    const mp = new THREE.Vector3(uOf(z), mastTop - 0.05, wc).applyMatrix4(M);
    rod(mp, V(xs + 0.3, gTop + 0.035, z), 0.01);   // user 2026-12-08: inner (mid-span) rods removed
    rod(V(xs + 0.3, gTop, z), V(xs + 0.3, gTop + 0.06, z), 0.03);   // tip clevis
  }
  const out = (name: string, gs: THREE.BufferGeometry[], mat: THREE.Material) => {
    const g = mergeGeometries(gs)!;
    g.computeVertexNormals();
    return mesh(name, g, mat);
  };
  return group('Canopy', [
    out('Canopy_Glass', glass, m.glass),
    out('Canopy_Spider_Steel', steel, m.support),
    ...(strip.length ? [out('Canopy_LED_Strip', strip, new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.35, emissive: '#fff3dc', emissiveIntensity: 0.15 }))] : []),
    ...(grc.length ? [out('Canopy_GRC_Shade', grc, m.skin)] : []),
    ...(louvre.length ? [out('Canopy_Terracotta_Louvres', louvre, m.terracotta)] : []),
    mesh('Canopy_Wall_Raise', wall, m.skin),   // GRC jaali, north or east panel pattern
  ]);
}

/** laminated glass canopy, back edge in a wall channel, front edge hung on tension rods
 *  from the skin posts (facade support steel) at the panel joints */
function glassCanopy(cfg: BuildingConfig, m: Materials, layout: SkinLayout): THREE.Group {
  const c = cfg.canopy, s = cfg.skin;
  const gTop = c.y1 - 0.05, gBot = gTop - 0.026;                       // 2×12 laminated + interlayer
  const xPost = s.outline.x1 - s.thickness - 0.003 - 0.06;              // skin post centre line
  // anchors: skin post at each vertical joint, on the first horizontal joint above the glass
  const row = layout.rows.find((r) => r[1] > gTop + 0.4);
  const yHead = row ? row[1] + s.jointV / 2 : gTop + 2.6;
  const per = layout.perimeter, cols = layout.columns, zs: number[] = [];
  for (let i = 0; i + 1 < cols.length; i++) {
    if (cols[i + 1].u0 - cols[i].u1 > 0.3) continue;
    const p = evalPerimeter(per, (cols[i].u1 + cols[i + 1].u0) / 2);
    if (p.nx > 0.9 && p.z > c.z0 + 0.2 && p.z < c.z1 - 0.2) zs.push(p.z);
  }
  const steel: THREE.BufferGeometry[] = [];
  const ni = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
  const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
    const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r, r, d.length(), 12);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    steel.push(ni(g));
  };
  steel.push(ni(box(c.x0, c.x0 + 0.06, gBot - 0.05, gTop + 0.03, c.z0, c.z1)));                // wall channel
  const hang = c.hang ?? 'rods';   // user 2026-12-08: none / low = no tension rods (glass on the wall channel + front beam)
  if (hang !== 'rods') steel.push(ni(box(c.x1 - 0.25, c.x1 - 0.05, gBot - 0.15, gBot, c.z0, c.z1)));   // 200×150 front edge beam
  for (const z of zs.filter((_, i) => i % 2 === 1)) {                    // alternate joints only (odd set)
    const tip = new THREE.Vector3(c.x1 - 0.15, gTop + 0.03, z);
    if (hang !== 'rods') continue;
    rod(new THREE.Vector3(xPost + 0.05, yHead, z), tip, 0.012);                                        // Ø24 tension rod
    rod(new THREE.Vector3(xPost + 0.05, yHead, z), new THREE.Vector3(xPost + 0.13, yHead, z), 0.04);   // anchor clevis plate
    rod(tip.clone().setY(gBot - 0.01), tip.clone().setY(gTop + 0.035), 0.05);                          // point fixing through the glass
  }
  return group('Canopy', [
    mesh('Canopy_Glass', box(c.x0 + 0.02, c.x1, gBot, gTop, c.z0, c.z1), m.glass),
    mesh('Canopy_Hangers', mergeGeometries(steel)!, m.support),
  ]);
}

const S = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * t * (t * (6 * t - 15) + 10); };

/**
 * F5: the skin peels off the Zone B edge as ONE surface.
 * Ribbon coordinates (u, v): u = facade arc length (same columns as the wall), v = −(arc length from the bend start):
 *   v > 0  vertical drop on the wall plane, continuing the skin below the Zone B edge
 *   v ∈ [−πR/2, 0]  quarter bend, tangent-continuous with the wall and the deck
 *   v < −πR/2  deck, out to the projection (with optional droop)
 * v is true arc length, so circular holes stay circular and the aperture field flows over the bend.
 */
/** dNorth: the north facade's single aperture size (perFace sizing) – the canopy peels out of the north face */
export function buildCanopy(cfg: BuildingConfig, layout: SkinLayout, m: Materials, dNorth = 0): THREE.Group {
  const cb = cfg.canopyBlend;
  if (!cb.enabled) return baselineCanopy(cfg, m, layout);

  const per = layout.perimeter;
  const R = cb.bendRadius, D = cb.projection, bend = (Math.PI * R) / 2;
  const jv = cfg.skin.jointV;
  const yEdge = (u: number) => sampleProfile(layout.bottom, u);            // Zone B edge (curved or measured)

  // deck level per u. "follow": the skin peels straight off the local Zone B edge (no vertical drop).
  // "level": deck at deckY, reached by a perforated vertical tongue under the edge; where the edge is
  // lower than deckY + R the deck follows it down, so the surface stays one continuous peel.
  const yDeck = (u: number) => {
    const peel = yEdge(u) - jv - R;
    return cb.deckMode === 'follow' ? peel : Math.min(cb.deckY, peel);
  };

  const dProj = (u: number) => {                                         // plan end shape
    if (cb.endShape === 'straight') return D;
    // rounded: elliptical taper to zero projection at the ends → the peel closes back into the wall
    const r = Math.min(cb.endRadius, (cb.u1 - cb.u0) / 2);
    const e = Math.min(u - cb.u0, cb.u1 - u);
    if (e >= r) return D;
    const k = (r - e) / r;
    return D * Math.sqrt(Math.max(0, 1 - k * k));
  };
  const vMax = (u: number) => yEdge(u) - jv - (yDeck(u) + R);               // top of the ribbon (one joint below the skin)
  const vMin = (u: number) => {                                          // free edge (bend truncated when projection < R)
    const d = dProj(u);
    return d >= R ? -(bend + d - R) : -R * Math.acos(Math.max(-1, 1 - d / R));
  };

  const section = (u: number, v: number) => {
    const w = -v, yd = yDeck(u);
    if (w <= 0) return { h: 0, y: yd + R + v, ch: 1, cy: 0 };          // (ch, cy) = outward surface normal in (h, y)
    if (w <= bend) { const f = w / R; return { h: R * (1 - Math.cos(f)), y: yd + R - R * Math.sin(f), ch: Math.cos(f), cy: Math.sin(f) }; }
    const q = (w - bend) / Math.max(1e-6, D - R);
    const slope = (2 * cb.droop * q) / Math.max(1e-6, D - R);
    const n = Math.hypot(slope, 1);
    return { h: R + (w - bend), y: yd - cb.droop * q * q, ch: slope / n, cy: 1 / n };
  };
  const baseMap: SurfaceMap = (u, v, off) => {
    const p = evalPerimeter(per, u);
    const s = section(u, v);
    return {
      x: p.x + p.nx * (s.h + s.ch * off), y: s.y + s.cy * off, z: p.z + p.nz * (s.h + s.ch * off),
      nx: p.nx * s.ch, ny: s.cy, nz: p.nz * s.ch,
    };
  };
  // solid relief: displacement along the surface normal, faded in from the bend so the wall stays flat
  const wave = cb.wave ?? 'none';
  const uc = (cb.u0 + cb.u1) / 2, L = cb.u1 - cb.u0, lam = Math.max(0.05, cb.waveLength), A = cb.waveAmp, TAU = Math.PI * 2;
  const disp = (u: number, v: number) => {
    if (v >= 0) return 0;
    const w = S(Math.min(1, -v / Math.max(1e-6, -vMin(u))));
    switch (wave) {
      case 'ripple': return A * w * Math.sin(TAU * Math.hypot(u - uc, v) / lam);
      case 'swell': return A * w * Math.sin(TAU * (u - cb.u0) / lam);
      case 'flute': return A * w * Math.sin(TAU * (u - cb.u0) / lam);
      case 'interference': {
        const r1 = Math.hypot(u - (cb.u0 + 0.22 * L), v), r2 = Math.hypot(u - (cb.u1 - 0.22 * L), v);
        return A * w * 0.5 * (Math.sin(TAU * r1 / lam) + Math.sin(TAU * r2 / lam));
      }
      default: return 0;
    }
  };
  const map: SurfaceMap = wave === 'none' ? baseMap : (u, v, off) => {
    const P = (uu: number, vv: number) => { const q = baseMap(uu, vv, 0), d = disp(uu, vv); return [q.x + q.nx * d, q.y + q.ny * d, q.z + q.nz * d, q.nx, q.ny, q.nz]; };
    const e = 0.005, p0 = P(u, v), pu = P(u + e, v), pv = P(u, v + e);
    const a = [pu[0] - p0[0], pu[1] - p0[1], pu[2] - p0[2]], b = [pv[0] - p0[0], pv[1] - p0[1], pv[2] - p0[2]];
    let n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n = n.map((k) => k / l);
    if (n[0] * p0[3] + n[1] * p0[4] + n[2] * p0[5] < 0) n = n.map((k) => -k);
    return { x: p0[0] + n[0] * off, y: p0[1] + n[1] * off, z: p0[2] + n[2] * off, nx: n[0], ny: n[1], nz: n[2] };
  };

  // profiles for the clipper (bottom = free edge, top = joint under the Zone B edge)
  const prof = (f: (u: number) => number): Profile => {
    const p: Profile = [];
    for (let u = cb.u0; u < cb.u1; u += 0.05) p.push([u, f(u)]);
    p.push([cb.u1, f(cb.u1)]);
    return p;
  };
  const bottom = prof(vMin), top = prof(vMax);

  // columns = the wall's panel columns clipped to the canopy extent → the grid flows from the wall
  const cols = layout.columns
    .filter((c) => c.u1 > cb.u0 && c.u0 < cb.u1)
    .map((c) => ({ ...c, u0: Math.max(c.u0, cb.u0), u1: Math.min(c.u1, cb.u1) }));
  // rows in v: one bend row, deck rows of rowPitch, wall-drop rows of rowPitch
  const vTop = Math.max(...top.map((p) => p[1])), vBot = Math.min(...bottom.map((p) => p[1]));
  const bounds = [0, -bend];
  for (let v = -bend - cb.rowPitch; v > vBot; v -= cb.rowPitch) bounds.push(v);
  bounds.push(vBot - 0.01);
  for (let v = cb.rowPitch; v < vTop; v += cb.rowPitch) bounds.unshift(v);
  bounds.unshift(vTop + 0.01);
  const rows: Vec2[] = [];
  for (let i = 0; i + 1 < bounds.length; i++) rows.push([bounds[i + 1] + jv / 2, bounds[i] - jv / 2]);

  // aperture field continues; openness fades towards the free edge
  const a = cfg.skin.apertures;
  const field = makeField(cfg, layout);
  // perFace: the size cannot change within the facade → keep the north size, thin the holes out toward the tip instead
  const perFace = a.graded && a.sizing === 'perFace' && dNorth > 0;
  const pieces: PanelPiece[] = [];
  /** 0 on the wall → 1 at the free edge */
  const prog = (u: number, v: number) => (v >= 0 ? 0 : Math.min(1, -v / Math.max(1e-6, -vMin(u))));
  /** grid / cascade / gradient / hex: cells sized off the panel, ≥ 1 hole per panel guaranteed */
  const placeHoles = (piece: PanelPiece, u0: number, u1: number, r0: number, r1: number, outline: Vec2[]) => {
    if (cb.holeMode === 'none') return;                           // solid
    const W = u1 - u0, H = r1 - r0, lig = a.minLigament, segs = cfg.skin.circleSegments;
    const t = S(prog((u0 + u1) / 2, (r0 + r1) / 2));
    const n = cb.holeMode === 'cascade' ? cb.holesWall + (cb.holesTip - cb.holesWall) * t : cb.holesWall;
    const pitch = cb.rowPitch / Math.max(1, n);
    const kc = Math.max(1, Math.round(W / pitch)), kr = Math.max(1, Math.round(H / pitch));
    const cw = W / kc, ch = H / kr;
    const dAt = (u: number, v: number) =>
      Math.min(cw, ch) * cb.holeFill * (cb.holeMode === 'gradient' ? 1 + (cb.openness - 1) * S(prog(u, v)) : 1);
    let k = 0;
    for (let j = 0; j < kr; j++) {
      const off = cb.holeMode === 'hex' && j % 2 ? 0.5 : 0;
      for (let i = 0; i < kc; i++) {
        const u = u0 + (i + 0.5 + off) * cw, v = r0 + (j + 0.5) * ch;
        if (u > u1 - cw * 0.3) continue;
        const d = dAt(u, v);
        if (d < 0.03 || !inside(u, v, outline, d / 2 + lig)) continue;
        piece.holes.push(...apertureLoops(undefined, u, v, d, segs, k++, lig));
      }
    }
    if (piece.holes.length) return;
    // small / trimmed panel: one hole at the centroid, shrunk until it fits
    let cu = 0, cv = 0;
    for (const [x, y] of outline) { cu += x; cv += y; }
    cu /= outline.length; cv /= outline.length;
    for (let d = Math.min(cw, ch) * cb.holeFill; d >= 0.04; d *= 0.8)
      if (inside(cu, cv, outline, d / 2 + lig)) { piece.holes.push(...apertureLoops(undefined, cu, cv, d, segs, 0, lig)); return; }
  };
  for (const col of cols) {
    rows.forEach(([r0, r1], ri) => {
      for (const p of clipPanel(col, r0, r1, bottom, top, 0.04)) {
        const piece: PanelPiece = { column: col, row: ri, outline: p.outline, trimmed: true, holes: [] };
        if (cfg.skin.showHoles && (cb.holeMode ?? 'field') !== 'field') placeHoles(piece, col.u0, col.u1, r0, r1, p.outline);
        else if (cfg.skin.showHoles) {
          const W = col.u1 - col.u0, H = r1 - r0;
          const dAt = (u: number, v: number) => {
            const q = map(u, v, 0);
            const base = perFace ? dNorth : a.graded ? holeDiameter(a, field(q.x, q.y, q.z, u)) : cfg.skin.holes[holeTypeOf(cfg, col)].d;
            return perFace ? base : base * keepAt(v);
          };
          /** openness factor along the peel: 1 on the wall → cb.openness at the tip */
          const keepAt = (v: number) => 1 + (cb.openness - 1) * (v >= 0 ? 0 : S(-v / (bend + D - R)));
          const dRef = Math.max(0.05, dAt((col.u0 + col.u1) / 2, (r0 + r1) / 2));
          const uniform = a.graded && a.layout === 'uniform';
          const pitch = uniform ? (col.u1 - col.u0 > 0.3 ? W / Math.max(1, Math.round(a.holesAcross * W / 1.194)) : W) : Math.max(dRef / a.fill, dRef + 2 * a.minLigament);
          const kc = Math.max(1, Math.round(W / pitch)), kr = Math.max(1, Math.floor(H / pitch + 0.15));
          const cw = W / kc, ch = H / kr;
          for (let i = 0; i < kc; i++) for (let j = 0; j < kr; j++) {
            const u = col.u0 + (i + 0.5) * cw, v = r0 + (j + 0.5) * ch;
            const d = Math.min(dAt(u, v), Math.min(cw, ch) - 2 * a.minLigament);
            if (d < 0.04) continue;                                       // solid zone
            if (perFace) {                                                // same size, fewer holes toward the tip
              const h = Math.sin(u * 127.1 + v * 311.7) * 43758.5453;
              if (h - Math.floor(h) > keepAt(v) * keepAt(v)) continue;  // area factor = size factor² of the graded version
            }
            if (!inside(u, v, p.outline, d / 2 + a.minLigament)) continue;
            piece.holes.push(...apertureLoops(a.graded ? a.shape : undefined, u, v, d, cfg.skin.circleSegments, Math.round(u / cw) + j + ri * kr, a.minLigament));
          }
        }
        pieces.push(piece);
      }
    });
  }

  const mb = new MeshBuilder();
  const fine = wave === 'none' ? undefined : Math.min(0.08, lam / 8);
  for (const piece of pieces) emitPiece(mb, per, piece, cfg.skin.thickness, cfg.skin.cornerArcDivisions, map, fine ? Math.min(R / 6, fine) : R / 6, fine);
  const ribbon = mesh('Canopy_SkinPeel', mb.build(), m.skin);
  // loop outlines for the sketch/diagram views (like the wall skin)
  const ol: number[] = [];
  for (const piece of pieces) {
    for (const loop of [piece.outline, ...piece.holes]) {
      for (let i = 0; i < loop.length; i++) {
        const [ua, va] = loop[i], [ub, vb] = loop[(i + 1) % loop.length];
        const n = Math.max(1, Math.ceil(Math.abs(vb - va) / (R / 6)));
        for (let k = 0; k < n; k++) for (const t of [k / n, (k + 1) / n]) {
          const q = map(ua + (ub - ua) * t, va + (vb - va) * t, 0.002);
          ol.push(q.x, q.y, q.z);
        }
      }
    }
  }
  const og = new THREE.BufferGeometry();
  og.setAttribute('position', new THREE.Float32BufferAttribute(ol, 3));
  setOutline(ribbon, og);

  const parts: THREE.Object3D[] = [ribbon];

  // free-edge fascia (edge thickness) following the plan end shape
  if (cb.edgeThickness > 0) {
    const fb = new MeshBuilder();
    let prev: number[] | null = null;
    for (let u = cb.u0; u <= cb.u1 + 1e-9; u += Math.min(0.05, (cb.u1 - cb.u0) / 50)) {
      const q = map(u, vMin(u), 0);
      const a0 = fb.vertex(q.x, q.y, q.z, q.nx, 0, q.nz);
      const a1 = fb.vertex(q.x, q.y - cb.edgeThickness, q.z, q.nx, 0, q.nz);
      if (prev) { fb.tri(prev[0], prev[1], a1); fb.tri(prev[0], a1, a0); }
      prev = [a0, a1];
    }
    parts.push(mesh('Canopy_EdgeFascia', fb.build(), m.skin));
  }

  // optional glass layer under the deck
  if ((false as boolean) && cb.glass) {                                    // user 2026-12-03: glass under the canopy removed
    const gb = new MeshBuilder();
    let prev: number[] | null = null;
    for (let u = cb.u0; u <= cb.u1 + 1e-9; u += Math.min(0.1, (cb.u1 - cb.u0) / 50)) {
      const p = evalPerimeter(per, u);
      const h = Math.max(R, dProj(u) - 0.05);
      const y = yDeck(u) - 0.08;
      const a0 = gb.vertex(p.x + p.nx * R * 0.5, y, p.z + p.nz * R * 0.5, 0, -1, 0);
      const a1 = gb.vertex(p.x + p.nx * h, y, p.z + p.nz * h, 0, -1, 0);
      if (prev) { gb.tri(prev[0], a1, prev[1]); gb.tri(prev[0], a0, a1); }
      prev = [a0, a1];
    }
    const g = mesh('Canopy_Glass', gb.build(), m.glass);
    g.castShadow = false;
    parts.push(g);
  }

  // supports
  if (cb.support === 'columns') {
    const g0 = cfg.site.ground.y1;
    for (const u of [cb.u0 + Math.min(cb.endRadius, 1), cb.u1 - Math.min(cb.endRadius, 1)]) {
      const p = evalPerimeter(per, u, segAt(per, u));
      const h = dProj(u) - 0.2;
      const yd = yDeck(u);
      const c = new THREE.CylinderGeometry(0.05, 0.05, yd - g0, 16);
      c.translate(p.x + p.nx * h, (yd + g0) / 2, p.z + p.nz * h);
      parts.push(mesh('Canopy_Column', c, m.mullion));
    }
  }

  return group('Canopy', parts);
}

function inside(u: number, v: number, poly: Vec2[], margin: number): boolean {
  let inn = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) inn = !inn;
  }
  if (!inn) return false;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    const vx = bx - ax, vy = by - ay;
    const t = Math.max(0, Math.min(1, ((u - ax) * vx + (v - ay) * vy) / (vx * vx + vy * vy || 1)));
    if (Math.hypot(u - ax - t * vx, v - ay - t * vy) < margin) return false;
  }
  return true;
}
