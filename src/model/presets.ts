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

export type PresetId = 'baseline' | 'gradedNW' | 'curvesArch' | 'curvesSwoop' | 'curvesWave' | 'waveTri' | 'waveHex' | 'waveDiamond' | 'waveRectIrr' | 'waveSlots' | 'waveSplit' | 'canopyBlend' | 'anjali' | 'anjali2' | 'anjali3' | AnjCanopy;
type AnjCanopy = `anjali2_${'grid' | 'cascade' | 'gradient' | 'hex'}_${'fillet' | 'sharp'}` | `anjali2_wave_${'ripple' | 'swell' | 'flute' | 'interference'}` | 'anjali2_glass';

/** Anjali options: panel row joints centred on the slab mid-lines (7.221 / 11.021 / 14.821 / 18.546), top joint + skin top unchanged */
const SLAB_ROWS = [3.6733, 3.7486, 3.7486, 3.6736, 2.1753, 2.798];

/** baseline = the measured replica with F3–F5 switched off. Later phases add presets here. */
export const presets: Record<PresetId, { label: string; patch: unknown }> = {
  baseline: { label: 'Baseline (measured replica)', patch: {} },
  anjali: { label: 'Anjali comments · filleted corners, one aperture size per facade', patch: { skin: { rowHeights: SLAB_ROWS, fillet: { enabled: true }, apertures: { graded: true, autoSize: false, facadeD: { N: 1.0, S: 0.9, E: 0.55, W: 0.575 } } } } },
  anjali2: { label: 'Anjali option 2 · + curved panel edges at the stair', patch: { skin: { rowHeights: SLAB_ROWS, fillet: { enabled: true }, apertures: { graded: true, autoSize: false, facadeD: { N: 1.0, S: 0.9, E: 0.55, W: 0.575 } } }, stair: { skinCutTop: 18.256, cutFillet: { top: 1.2, bottom: 1.2 } } } },
  // option 3: panel row joints centred on the slab mid-lines (7.221 / 11.021 / 14.821 / 18.546), top joint and skin top unchanged
  anjali3: { label: 'Anjali option 3 · L4 cutout ends: rounded nose in half a panel · glass canopy on steel rods', patch: { skin: { rowHeights: SLAB_ROWS, fillet: { enabled: true, openingEnd: 'halfNose' }, apertures: { graded: true, autoSize: false, facadeD: { N: 1.0, S: 0.9, E: 0.55, W: 0.575 } } }, stair: { skinCutTop: 18.256, cutFillet: { top: 1.2, bottom: 1.2 } }, canopyBlend: { enabled: false }, canopy: { glass: true } } },
  ...anjaliCanopies(),
  gradedNW: { label: 'F3 One size per facade · N large, S/E/W small', patch: { skin: { apertures: { graded: true } } } },
  curvesArch: { label: 'F4 Curves · soft arch', patch: { skin: { apertures: { graded: true } }, curves: { enabled: true, zoneA: { shape: 'softArch' }, zoneB: { shape: 'softArch' } } } },
  curvesSwoop: { label: 'F4 Curves · asymmetric swoop', patch: { skin: { apertures: { graded: true } }, curves: { enabled: true, zoneA: { shape: 'swoop' }, zoneB: { shape: 'swoop' } } } },
  canopyBlend: { label: 'F5 Canopy blended (swoop + graded)', patch: { skin: { apertures: { graded: true } }, curves: { enabled: true, zoneA: { shape: 'swoop' }, zoneB: { shape: 'swoop' } }, canopyBlend: { enabled: true, u0: 10.0, u1: 21.0 } } },
  curvesWave: { label: 'F4 Curves · wave', patch: { skin: { apertures: { graded: true } }, curves: { enabled: true, zoneA: { shape: 'wave' }, zoneB: { shape: 'wave' } } } },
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
    sharp:  ['sharp (crisp fold, square ends)', { bendRadius: 0.2, endShape: 'straight' }],
  };
  const f = { rowHeights: SLAB_ROWS, fillet: { enabled: true }, apertures: { graded: true, autoSize: false, facadeD: { N: 1.0, S: 0.9, E: 0.55, W: 0.575 } } };
  const out = {} as Record<AnjCanopy, { label: string; patch: unknown }>;
  for (const opt of ['anjali2'] as ('anjali' | 'anjali2')[]) {
    const base = opt === 'anjali' ? { skin: f } : { skin: f, stair: { skinCutTop: 18.256, cutFillet: { top: 1.2, bottom: 1.2 } } };
    for (const [m, [mt, mc]] of Object.entries(modes)) for (const [k, [ft, fc]] of Object.entries(forms))
      out[`${opt}_${m}_${k}` as AnjCanopy] = {
        label: `Anjali option ${opt === 'anjali' ? 1 : 2} · canopy ${ft} · ${mt}`,
        patch: { ...base, canopyBlend: { enabled: true, ...mc, ...fc } },
      };
  }
  // solid relief canopies (no perforations), filleted form
  const waves: Record<string, [string, object]> = {
    ripple:       ['ripple rings from the entrance', { wave: 'ripple', waveAmp: 0.06, waveLength: 0.9 }],
    swell:        ['long swell, wavy front edge', { wave: 'swell', waveAmp: 0.22, waveLength: 3.87 }],
    flute:        ['fluted, grooves running over the bend', { wave: 'flute', waveAmp: 0.04, waveLength: 0.4 }],
    interference: ['two ripple sources overlapping', { wave: 'interference', waveAmp: 0.07, waveLength: 0.75 }],
  };
  const base2 = { skin: f, stair: { skinCutTop: 18.256, cutFillet: { top: 1.2, bottom: 1.2 } } };
  for (const [k, [t, wc]] of Object.entries(waves))
    out[`anjali2_wave_${k}` as AnjCanopy] = {
      label: `Anjali option 2 · canopy solid · ${t}`,
      patch: { ...base2, canopyBlend: { enabled: true, holeMode: 'none', bendRadius: 1.2, endShape: 'rounded', endRadius: 2.0, ...wc } },
    };
  out.anjali2_glass = {
    label: 'Anjali option 2 · canopy glass, hung on rods from the facade steel',
    patch: { ...base2, canopyBlend: { enabled: false }, canopy: { glass: true } },
  };
  return out;
}
