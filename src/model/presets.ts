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

export type PresetId = 'baseline' | 'gradedNW' | 'curvesArch' | 'curvesSwoop' | 'curvesWave' | 'waveTri' | 'waveHex' | 'waveDiamond' | 'waveRectIrr' | 'waveSlots' | 'waveSplit' | 'canopyBlend' | 'anjali' | 'anjali2';

/** baseline = the measured replica with F3–F5 switched off. Later phases add presets here. */
export const presets: Record<PresetId, { label: string; patch: unknown }> = {
  baseline: { label: 'Baseline (measured replica)', patch: {} },
  anjali: { label: 'Anjali comments · filleted corners, one aperture size per facade', patch: { skin: { fillet: { enabled: true }, apertures: { graded: true, autoSize: false, facadeD: { N: 1.0, S: 0.9, E: 0.55, W: 0.575 } } } } },
  anjali2: { label: 'Anjali option 2 · + curved panel edges at the stair', patch: { skin: { fillet: { enabled: true }, apertures: { graded: true, autoSize: false, facadeD: { N: 1.0, S: 0.9, E: 0.55, W: 0.575 } } }, stair: { skinCutTop: 18.256, cutFillet: { top: 1.2, bottom: 1.2 } } } },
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
