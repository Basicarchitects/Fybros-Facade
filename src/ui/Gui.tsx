import { useEffect, useRef } from 'react';
import { button, folder, useControls } from 'leva';
import type { AppState } from '../model/urlState';
import { presets, resolveConfig, type PresetId } from '../model/presets';
import type { BuildingConfig } from '../model/config';

type Stats = { holes: number; violations: number; maxNeighbourDelta: number; neighbourOk: boolean; opennessPerFace: Record<string, number> } | null;

const apValues = (c: BuildingConfig) => {
  const a = c.skin.apertures;
  return {
    graded: a.graded, mode: a.mode, dMax: a.dMax, dMin: a.dMin, invert: a.invert, easing: a.easing,
    steps: a.steps, minLigament: a.minLigament, fill: a.fill,
    showHoles: c.skin.showHoles, circleSegments: c.skin.circleSegments, thickness: c.skin.thickness,
  };
};

/** leva panel. Groups: Preset / View / Massing / Skin / Apertures (Curves, Canopy, Materials follow in P4–P6). */
export function useGui(state: AppState, onChange: (s: AppState) => void, stats: Stats) {
  const cfg0 = resolveConfig(state.preset, state.overrides);
  const ap0 = apValues(cfg0);
  const ready = useRef(false);

  const [v, set] = useControls(() => ({
    Preset: { value: state.preset, options: Object.fromEntries(Object.entries(presets).map(([k, p]) => [p.label, k])) },
    View: folder({
      view: {
        value: state.view,
        options: { 'Master camera': 'master', Orbit: 'orbit', 'Elevation front (E)': 'elevFront', 'Elevation right (N)': 'elevRight',
          'Elevation back (W)': 'elevBack', 'Elevation left (S)': 'elevLeft', Plan: 'plan' },
      },
      style: { value: state.style, options: { Sketch: 'sketch', Diagram: 'diagram', Realistic: 'realistic' } },
      edges: state.edges,
      compare: { value: state.compare, label: 'compare ref' },
      refOpacity: { value: state.refOpacity, min: 0, max: 1, step: 0.05, label: 'ref opacity' },
    }),
    Massing: folder({
      site: state.layers.site, massing: state.layers.massing, glazing: state.layers.glazing,
      skin: state.layers.skin, canopy: state.layers.canopy, signage: state.layers.signage,
    }, { collapsed: true }),
    Skin: folder({
      showHoles: { value: ap0.showHoles, label: 'holes' },
      circleSegments: { value: ap0.circleSegments, min: 8, max: 48, step: 4, label: 'circle segs (LOD)' },
      thickness: { value: ap0.thickness, min: 0, max: 0.02, step: 0.001 },
    }, { collapsed: true }),
    Apertures: folder({
      graded: ap0.graded,
      mode: { value: ap0.mode, options: { 'North → West': 'directional', Vertical: 'vertical', 'Around perimeter': 'around', Radial: 'radial' } },
      dMax: { value: ap0.dMax, min: 0.05, max: 1.1, step: 0.01, label: 'd max (m)' },
      dMin: { value: ap0.dMin, min: 0.05, max: 1.1, step: 0.01, label: 'd min (m)' },
      invert: ap0.invert,
      easing: { value: ap0.easing, options: ['linear', 'smoothstep', 'easeIn', 'easeOut'] },
      steps: { value: ap0.steps, min: 0, max: 12, step: 1, label: 'steps (0=cont.)' },
      minLigament: { value: ap0.minLigament, min: 0.01, max: 0.15, step: 0.005, label: 'min ligament' },
      fill: { value: ap0.fill, min: 0.4, max: 0.9, step: 0.01, label: 'fill d/pitch' },
    }),
    'copy link': button(() => navigator.clipboard?.writeText(location.href)),
  }));

  // preset change → drop overrides and push the preset's values into the panel
  const lastPreset = useRef(state.preset);
  useEffect(() => {
    if (v.Preset === lastPreset.current) return;
    lastPreset.current = v.Preset as PresetId;
    set(apValues(resolveConfig(v.Preset as PresetId, {})));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.Preset]);

  useEffect(() => {
    if (!ready.current) { ready.current = true; return; }
    const base = apValues(resolveConfig(v.Preset as PresetId, {}));
    const cur = apValues(resolveConfig(v.Preset as PresetId, {}));
    Object.assign(cur, {
      graded: v.graded, mode: v.mode, dMax: v.dMax, dMin: v.dMin, invert: v.invert, easing: v.easing, steps: v.steps,
      minLigament: v.minLigament, fill: v.fill, showHoles: v.showHoles, circleSegments: v.circleSegments, thickness: v.thickness,
    });
    // overrides = only what differs from the preset
    const apPatch: Record<string, unknown> = {}, skinPatch: Record<string, unknown> = {};
    for (const k of Object.keys(cur) as (keyof typeof cur)[]) {
      if (cur[k] === base[k]) continue;
      if (k === 'showHoles' || k === 'circleSegments' || k === 'thickness') skinPatch[k] = cur[k];
      else apPatch[k] = cur[k];
    }
    const overrides = Object.keys(apPatch).length || Object.keys(skinPatch).length
      ? { skin: { ...skinPatch, ...(Object.keys(apPatch).length ? { apertures: apPatch } : {}) } } : {};
    onChange({
      ...state,
      preset: v.Preset as AppState['preset'],
      view: v.view as AppState['view'],
      style: v.style as AppState['style'],
      edges: v.edges, compare: v.compare, refOpacity: v.refOpacity,
      layers: { site: v.site, massing: v.massing, glazing: v.glazing, skin: v.skin, canopy: v.canopy, signage: v.signage },
      overrides,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(v)]);

  // read-only acceptance readout
  useControls('Apertures · readout', {
    holes: { value: String(stats?.holes ?? '–'), editable: false },
    violations: { value: String(stats?.violations ?? '–'), editable: false },
    'max Δd neighbours': { value: stats ? `${(stats.maxNeighbourDelta * 100).toFixed(1)} % ${stats.neighbourOk ? 'OK' : 'OVER LIMIT'}` : '–', editable: false },
    'openness %': {
      value: stats ? Object.entries(stats.opennessPerFace).filter(([f]) => !f.startsWith('corner')).map(([f, o]) => `${f} ${o}`).join(' · ') : '–',
      editable: false,
    },
  }, [stats]);
}
