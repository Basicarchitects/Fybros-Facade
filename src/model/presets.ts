import { baselineConfig, type BuildingConfig } from './config';

/** Deep merge for plain config objects (arrays are replaced, not merged). */
export function deepMerge<T>(base: T, patch: unknown): T {
  if (patch === undefined || patch === null) return base;
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return patch as T;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    out[k] = k in out ? deepMerge(out[k], v) : v;
  }
  return out as T;
}

export type PresetId = NewId | 'jaaliPetal' | 'jaaliQuatrefoil' | 'jaaliStar' | 'jaaliOctagram' | 'jaaliHex' | 'jaaliRosette' | 'baseline' | 'gradedNW' | 'curvesArch' | 'curvesSwoop' | 'curvesWave' | 'waveTri' | 'waveHex' | 'waveDiamond' | 'waveRectIrr' | 'waveSlots' | 'waveSplit' | 'anjali' | 'anjali2' | 'anjali3' | AnjCanopy;
type AnjCanopy = `anjali2_${'grid' | 'cascade' | 'gradient' | 'hex'}_fillet` | `anjali2_wave_${'ripple' | 'swell'}` | 'anjali2_glass';

/** Anjali options: panel row joints centred on the slab mid-lines (7.221 / 11.021 / 14.821 / 18.546), top joint + skin top unchanged */
const SLAB_ROWS = [3.6733, 3.7486, 3.7486, 3.6736, 3.6736, 1.2993];   // row 5 = row 4 (same holes), the remainder to the skin top as a top band

/** baseline = the measured replica with F3–F5 switched off. Later phases add presets here. */
/** option 1: the L4 cutout runs one more back-face column, over the stair (user 2026-12-07: no panel left above the stair top) */
const OPT1_U1 = 41.251;

/** GRC jaali options: the project's GRC panels (Fillet option 1 form) with a lattice jaali; the pitch per facade comes from its
 *  openness target (N 49 % → big openings, S/E/W ~16 % → small, dense openings). user 2026-12-07 */
const JAALI_PITCH = { petal: { N: 0.5, S: 0.3, E: 0.28, W: 0.28 }, quatrefoil: { N: 0.5, S: 0.21, E: 0.2, W: 0.2 }, star: { N: 0.6, S: 0.45, E: 0.4, W: 0.4 },
  octagram: { N: 0.55, S: 0.3, E: 0.3, W: 0.3 },
  circle: { N: 0.4, S: 0.4, E: 0.4, W: 0.4 }, cluster: { N: 0.55, S: 0.4, E: 0.36, W: 0.36 }, crescent: { N: 0.5, S: 0.34, E: 0.3, W: 0.3 }, scale: { N: 0.45, S: 0.3, E: 0.28, W: 0.28 },
  flap: { N: 0.25, S: 0.17, E: 0.15, W: 0.15 },
  phyllo: { N: 0.62, S: 0.29, E: 0.23, W: 0.2 }, halftone: { N: 0.62, S: 0.32, E: 0.24, W: 0.21 }, pill: { N: 0.3, S: 0.24, E: 0.22, W: 0.2 }, flow: { N: 0.5, S: 0.35, E: 0.3, W: 0.27 }, interlace: { N: 0.45, S: 0.3, E: 0.27, W: 0.26 },
  truchet: { N: 0.6, S: 0.42, E: 0.38, W: 0.38 }, wheel: { N: 0.7, S: 0.7, E: 0.7, W: 0.7 }, hex: { N: 0.45, S: 0.25, E: 0.25, W: 0.25 }, rosette: { N: 0.55, S: 0.35, E: 0.32, W: 0.32 } };   // m: pattern size; opening % per facade is set separately (jaali.open). user 2026-12-07; New 1 circle + New 2 wheel: one pitch on all facades, openings shrink for lower % (matches FYB_Panels_NewDesign.dwg, user 2026-12-07)
function jaali(pattern: keyof typeof JAALI_PITCH, white = false) {
  return {
    skin: {
      rowHeights: SLAB_ROWS, fillet: { enabled: true, openingU1: 43.0, openingRoundU1: true },   // user 2026-12-07: L4 cutout 2 panels further, rounded in the BL corner panel like the other end
      apertures: { graded: true, autoSize: false, jaali: { enabled: true, pattern, rib: 0.05, ribMin: 0.05, pitchMax: 0.8, border: 0.075, pitch: JAALI_PITCH[pattern] } },
    },
    // canopy down from +6.0 m (skin lintel) to flush with the L1 slab: top 3.496 / soffit 3.346 = 2.85 m clear over stilt FFL. user 2026-12-07
    canopy: { y0: 3.15, y1: 3.3, hang: 'low', wallPanel: 'E' },   // user 2026-12-09: default top 3300, low (no rods, no masts), east panel (was y 4.251 / 4.401); at the shifted levels (was 4.396 / 4.546 before the −145 level shift)
    materials: { skin: white ? { name: 'Skin_GRC_Sandstone', color: '#cdbb9a' } : { name: 'Skin_GRC_Orange', color: '#f0ac62' } },   // New Design orange: less red (user 2026-12-07; was #ffa16f)   // D–F sandstone-beige exposed-aggregate GRC; A–C the project's orange (user 2026-12-07)
  };
}

/** New Design: four circle-based GRC jaalis + a bronze mesh whose density changes with the facade orientation. user 2026-12-07 */
export type NewId = 'ndCircle' | 'ndCircleBand' | 'ndWheel' | 'ndPill' | 'ndMesh' | 'ndFlow' | 'ndHalftone' | 'ndFlap' | 'ndInterlace';
// all New Design options in terracotta GRC (user 2026-12-07)
const TERRA = { skin: { name: 'Skin_GRC_Terracotta', color: '#c4824a' } };
const terra = <T extends object>(p: T) => ({ ...p, materials: TERRA });
/** user 2026-12-07 sketch: spider glass from the boundary wall to the slab, same height; 3000 GRC shade (north panel) flat below */
const WALL_CANOPY = { grc: 3.0, gap: 0.25 };
export const NEW_IDS: NewId[] = ['ndCircle', 'ndCircleBand'];   // user 2026-12-07: everything else moved to the archive
const MESH = (() => {
  const p = jaali('petal');
  // coarse, open diamonds on the north (diffuse light) → fine, dense mesh on the west (low hot sun)
  return { ...p, skin: { ...p.skin, apertures: { ...p.skin.apertures, jaali: { enabled: true, pattern: 'mesh', rib: 0.025, border: 0.05,
    pitch: { N: 0.6, S: 0.36, E: 0.24, W: 0.18 } } } },
    materials: TERRA };
})();

export const presets: Record<PresetId, { label: string; patch: unknown }> = {
  ndCircle: { label: 'New 1 · terracotta round punctures, N Ø290 · S Ø200 · E Ø150 · W Ø100, 75 mm apart', patch: (() => { const p = jaali('circle');
    return { ...p, canopy: { ...p.canopy, wall: WALL_CANOPY }, skin: { ...p.skin, apertures: { ...p.skin.apertures, jaali: { ...p.skin.apertures.jaali, grad: { d: { N: 0.29, S: 0.2, E: 0.15, W: 0.1 }, gap: 0.075 } } } },
      materials: TERRA }; })() },   // user 2026-12-07: one size per facade, no variation; N largest, then S, E, W smallest; 50 mm between circles
  ndCircleBand: { label: 'New 1B · as New 1, concrete band over the GRC panel edge, 40 mm proud', patch: (() => { const p = jaali('circle');
    return { ...p, canopy: { ...p.canopy, wall: WALL_CANOPY }, skin: { ...p.skin, band: { enabled: true, buffer: 0.01, over: true, proud: 0.04, groove: 0.05 },
      apertures: { ...p.skin.apertures, jaali: { ...p.skin.apertures.jaali, grad: { d: { N: 0.29, S: 0.2, E: 0.15, W: 0.1 }, gap: 0.075 } } } },
      materials: TERRA }; })() },   // user 2026-12-07: band over the panel profile instead of behind it
  ndWheel: { label: 'New 2 · terracotta chakra wheels (circle in 6 sectors)', patch: terra(jaali('wheel', true)) },
  ndPill: { label: 'New 3 · terracotta capsule slots, length rolling in long diagonal waves', patch: terra(jaali('pill', true)) },
  ndFlow: { label: 'New 5 · terracotta elliptical openings turning with a flow field', patch: terra(jaali('flow')) },
  ndHalftone: { label: 'New 6 · terracotta halftone disc over each pair of panels (graded round holes)', patch: terra(jaali('halftone', true)) },
  ndFlap: { label: 'New 7 · terracotta punched discs, tilted to draw waves in light', patch: (() => { const p = jaali('flap');
    return { ...p, skin: { ...p.skin, apertures: { ...p.skin.apertures, jaali: { ...p.skin.apertures.jaali, rib: 0.05, ribMin: 0.05, border: 0.05 } } },
      materials: TERRA }; })() },
  ndInterlace: { label: 'New 8 · terracotta interlocking circles (4-petal flowers + curved stars)', patch: { ...jaali('interlace'),
    materials: TERRA } },   // user 2026-12-07: ref Divisare brick jaali
  ndMesh: { label: 'New 4 · terracotta mesh, density by side (N open → W dense)', patch: MESH },
  jaaliPetal: { label: 'GRC jaali A · flower petals (6-petal), large on N, dense on E/W', patch: jaali('petal') },
  jaaliQuatrefoil: { label: 'GRC jaali B · quatrefoil (4-petal), large on N, dense on E/W', patch: jaali('quatrefoil') },
  jaaliStar: { label: 'GRC jaali C · curved stars (petal negative), large on N, dense on E/W', patch: jaali('star') },
  jaaliOctagram: { label: 'GRC jaali D · sandstone GRC · 8-point star, large on N, dense on E/W', patch: jaali('octagram', true) },
  jaaliHex: { label: 'GRC jaali E · sandstone GRC · hexagon honeycomb, large on N, dense on E/W', patch: jaali('hex', true) },
  jaaliRosette: { label: 'GRC jaali F · sandstone GRC · rosette (6 teardrops round a centre), large on N, dense on E/W', patch: jaali('rosette', true) },
  baseline: { label: 'Baseline (measured replica)', patch: {} },
  anjali: { label: 'Fillet option 1 · filleted corners, one aperture size per facade', patch: { skin: { rowHeights: SLAB_ROWS, fillet: { enabled: true, openingU1: OPT1_U1 }, apertures: { graded: true, autoSize: false, facadeD: { N: 1.0, S: 0.9, E: 0.55, W: 0.575 } } } } },
  anjali2: { label: 'Fillet option 2 · + curved panel edges at the stair', patch: { skin: { rowHeights: SLAB_ROWS, fillet: { enabled: true }, apertures: { graded: true, autoSize: false, facadeD: { N: 1.0, S: 0.9, E: 0.55, W: 0.575 } } }, stair: { skinCutTop: 18.256, cutFillet: { top: 1.2, bottom: 1.2 }, cutExtend: 2 } } },
  // option 3: panel row joints centred on the slab mid-lines (7.221 / 11.021 / 14.821 / 18.546), top joint and skin top unchanged
  anjali3: { label: 'Fillet option 3 · L4 cutout ends: rounded nose in half a panel · glass canopy on steel rods', patch: { skin: { rowHeights: SLAB_ROWS, fillet: { enabled: true, openingEnd: 'halfNose' }, apertures: { graded: true, autoSize: false, facadeD: { N: 1.0, S: 0.9, E: 0.55, W: 0.575 } } }, stair: { skinCutTop: 18.256, cutFillet: { top: 1.2, bottom: 1.2 }, cutExtend: 2 }, canopyBlend: { enabled: false }, canopy: { glass: true } } },
  ...anjaliCanopies(),
  gradedNW: { label: 'F3 One size per facade · N large, S/E/W small', patch: { skin: { apertures: { graded: true } } } },
  curvesArch: { label: 'F4 Curves · soft arch', patch: { skin: { apertures: { graded: true } }, curves: { enabled: true, zoneA: { shape: 'softArch' }, zoneB: { shape: 'softArch' } }, stair: { cutExtend: 2 } } },
  curvesSwoop: { label: 'F4 Curves · asymmetric swoop', patch: { skin: { apertures: { graded: true } }, curves: { enabled: true, zoneA: { shape: 'swoop' }, zoneB: { shape: 'swoop' } }, stair: { cutExtend: 2 } } },
  curvesWave: { label: 'F4 Curves · wave', patch: { skin: { apertures: { graded: true } }, curves: { enabled: true, zoneA: { shape: 'wave' }, zoneB: { shape: 'wave' } }, stair: { cutExtend: 2 } } },
  waveTri: { label: 'F4 Wave · triangle apertures', patch: { skin: { apertures: { graded: true, shape: 'triangle', dMax: 1.5 } }, curves: { enabled: true, zoneA: { shape: 'wave' }, zoneB: { shape: 'wave' } } } },
  waveHex: { label: 'F4 Wave · hexagon apertures', patch: { skin: { apertures: { graded: true, shape: 'hexagon', dMax: 1.5 } }, curves: { enabled: true, zoneA: { shape: 'wave' }, zoneB: { shape: 'wave' } } } },
  waveDiamond: { label: 'F4 Wave · diamond apertures', patch: { skin: { apertures: { graded: true, shape: 'diamond', dMax: 1.5 } }, curves: { enabled: true, zoneA: { shape: 'wave' }, zoneB: { shape: 'wave' } } } },
  waveRectIrr: { label: 'F4 Wave · irregular rectangles', patch: { skin: { apertures: { graded: true, shape: 'rectIrregular', dMax: 1.5 } }, curves: { enabled: true, zoneA: { shape: 'wave' }, zoneB: { shape: 'wave' } } } },
  waveSlots: { label: 'F4 Wave · barcode slots', patch: { skin: { apertures: { graded: true, shape: 'slots', dMax: 1.5 } }, curves: { enabled: true, zoneA: { shape: 'wave' }, zoneB: { shape: 'wave' } } } },
  waveSplit: { label: 'F4 Wave · split rectangles', patch: { skin: { apertures: { graded: true, shape: 'split', dMax: 1.5 } }, curves: { enabled: true, zoneA: { shape: 'wave' }, zoneB: { shape: 'wave' } } } },
};

export function resolveConfig(preset: PresetId, overrides: unknown): BuildingConfig {
  return deepMerge(deepMerge(baselineConfig, presets[preset]?.patch ?? {}), overrides);
}

/** Anjali options 1 & 2 × canopy hole modes × fillet / sharp. Canopy fixed: 7740 long, 2250 wide. Holes on every panel. */
function anjaliCanopies() {
  const modes: Record<string, [string, object]> = {
    grid:     ['3×3 holes per panel', { holeMode: 'grid', holesWall: 3, holeFill: 0.62 }],
    cascade:  ['holes multiply 3 → 6 per panel toward the edge', { holeMode: 'cascade', holesWall: 3, holesTip: 6, holeFill: 0.6 }],
    gradient: ['4×4 per panel, shrinking toward the edge', { holeMode: 'gradient', holesWall: 4, holeFill: 0.7, openness: 0.45 }],
    hex:      ['4 per panel, staggered', { holeMode: 'hex', holesWall: 4, holeFill: 0.6 }],
  };
  const forms: Record<string, [string, object]> = {
    fillet: ['filleted (soft bend, rounded ends)', { bendRadius: 1.2, endShape: 'rounded', endRadius: 2.0 }],
    // sharp (crisp fold, square ends) dropped 2026-12-03: canopy options halved
  };
  const f = { rowHeights: SLAB_ROWS, fillet: { enabled: true }, apertures: { graded: true, autoSize: false, facadeD: { N: 1.0, S: 0.9, E: 0.55, W: 0.575 } } };
  const out = {} as Record<AnjCanopy, { label: string; patch: unknown }>;
  for (const opt of ['anjali2'] as ('anjali' | 'anjali2')[]) {
    const base = opt === 'anjali' ? { skin: { ...f, fillet: { enabled: true, openingU1: OPT1_U1 } } } : { skin: f, stair: { skinCutTop: 18.256, cutFillet: { top: 1.2, bottom: 1.2 }, cutExtend: 2 } };
    for (const [m, [mt, mc]] of Object.entries(modes)) for (const [k, [ft, fc]] of Object.entries(forms))
      out[`${opt}_${m}_${k}` as AnjCanopy] = {
        label: `Fillet option ${opt === 'anjali' ? 1 : 2} · canopy ${ft} · ${mt}`,
        patch: { ...base, canopyBlend: { enabled: true, ...mc, ...fc } },
      };
  }
  // solid relief canopies (no perforations), filleted form
  const waves: Record<string, [string, object]> = {
    ripple:       ['ripple rings from the entrance', { wave: 'ripple', waveAmp: 0.06, waveLength: 0.9 }],
    swell:        ['long swell, wavy front edge', { wave: 'swell', waveAmp: 0.22, waveLength: 3.87 }],
  };
  const base2 = { skin: f, stair: { skinCutTop: 18.256, cutFillet: { top: 1.2, bottom: 1.2 }, cutExtend: 2 } };
  for (const [k, [t, wc]] of Object.entries(waves))
    out[`anjali2_wave_${k}` as AnjCanopy] = {
      label: `Fillet option 2 · canopy solid · ${t}`,
      patch: { ...base2, canopyBlend: { enabled: true, holeMode: 'none', bendRadius: 1.2, endShape: 'rounded', endRadius: 2.0, ...wc } },
    };
  out.anjali2_glass = {
    label: 'Fillet option 2 · canopy glass, hung on rods from the facade steel',
    patch: { ...base2, canopyBlend: { enabled: false }, canopy: { glass: true } },
  };
  return out;
}

/** welcome-page choice: 'new' = New Design (the five NEW_IDS), 'archive' = every earlier option. Kept in ?d= */
export type DesignMode = 'new' | 'archive';
export const designMode = (): DesignMode | null => { const d = new URLSearchParams(location.search).get('d'); return d === 'new' || d === 'archive' ? d : null; };
export const presetsFor = (m: DesignMode | null) =>
  Object.entries(presets).filter(([k]) => m === null || (NEW_IDS as string[]).includes(k) === (m === 'new')) as [PresetId, (typeof presets)[PresetId]][];
