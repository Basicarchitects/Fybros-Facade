import { useEffect, useRef } from 'react';
import { button, folder, useControls } from 'leva';
import type { AppState } from '../model/urlState';
import { designMode, presets, presetsFor, resolveConfig, type PresetId } from '../model/presets';
import type { BuildingConfig } from '../model/config';
import type { BuildResult } from '../geometry/buildBuilding';

/** A config-bound GUI parameter: path into BuildingConfig + leva schema. */
type Param = { key: string; path: string[]; folder: string; schema: Record<string, unknown>; mm?: boolean };

const P = (folder: string, key: string, path: string, schema: Record<string, unknown> = {}): Param =>
  ({ key, path: path.split('.'), folder, schema });
/** length parameter: config stays in metres, the panel shows and edits millimetres */
const M = (folder: string, key: string, path: string, schema: Record<string, unknown> = {}): Param => {
  const sc = { ...schema };
  for (const k of ['min', 'max', 'step'] as const) if (typeof sc[k] === 'number') sc[k] = Math.round((sc[k] as number) * 1000);
  sc.label = `${(sc.label as string) ?? key} (mm)`;
  return { key, path: path.split('.'), folder, schema: sc, mm: true };
};
const toMM = (v: unknown): unknown => Array.isArray(v) ? v.map(toMM) : typeof v === 'number' ? Math.round(v * 1000) : v;
const fromMM = (v: unknown): unknown => Array.isArray(v) ? v.map(fromMM) : typeof v === 'number' ? v / 1000 : v;

/** leva visibility: show only the sliders that act on the current mode. Measured replica (graded off) uses the
 *  fixed measured hole types; field sliders only act when sizing = field; the solver step only with auto-size */
type Get = (k: string) => unknown;
const graded = (get: Get) => get('Apertures.graded') === true;
const GRADED = { render: graded };
const HUMAN = (get: Get) => get('View.view') === 'human';
const JAALI = { render: (get: Get) => get('Jaali.jaaliOn') === true };
const FIELD = { render: (get: Get) => graded(get) && get('Apertures.sizing') === 'field' };
const PERFACE = { render: (get: Get) => graded(get) && get('Apertures.sizing') === 'perFace' };
const AUTO = { render: (get: Get) => PERFACE.render(get) && get('Apertures.autoSize') === true };

const shapes = { 'Soft arch': 'softArch', 'Asymmetric swoop': 'swoop', Wave: 'wave' };

export const params: Param[] = [
  P('Skin', 'showHoles', 'skin.showHoles', { label: 'holes' }),
  P('Skin', 'circleSegments', 'skin.circleSegments', { min: 8, max: 48, step: 4, label: 'circle segs (LOD)' }),
  M('Skin', 'thickness', 'skin.thickness', { min: 0, max: 0.1, step: 0.005 }),
  P('Apertures', 'graded', 'skin.apertures.graded', { label: 'parametric (off = measured)' }),
  P('Jaali', 'jaaliOn', 'skin.apertures.jaali.enabled', { label: 'GRC jaali' }),
  P('Jaali', 'jPattern', 'skin.apertures.jaali.pattern', { ...JAALI, options: { 'Flower petals (6)': 'petal', 'Quatrefoil (4)': 'quatrefoil', 'Curved stars': 'star', '8-point star': 'octagram', 'Hexagon honeycomb': 'hex', 'Rosette (6 teardrops)': 'rosette', 'Mesh (diamonds)': 'mesh', Circles: 'circle', 'Big + small circles': 'cluster', Crescents: 'crescent', 'Quarter-circle arcs': 'truchet', 'Chakra wheels': 'wheel', 'Sunflower spiral (pairs)': 'phyllo', 'Halftone disc (panel pairs)': 'halftone', 'Capsule slots (waves)': 'pill', 'Elliptical flow field': 'flow', 'Punched discs (tilted)': 'flap', 'Fish-scale arches': 'scale', 'Interlocking circles': 'interlace' }, label: 'pattern' }),
  P('Jaali', 'joN', 'skin.apertures.jaali.open.N', { ...JAALI, min: 2, max: 50, step: 1, label: 'opening North %' }),
  P('Jaali', 'joS', 'skin.apertures.jaali.open.S', { ...JAALI, min: 2, max: 50, step: 1, label: 'opening South %' }),
  P('Jaali', 'joE', 'skin.apertures.jaali.open.E', { ...JAALI, min: 2, max: 50, step: 1, label: 'opening East %' }),
  P('Jaali', 'joW', 'skin.apertures.jaali.open.W', { ...JAALI, min: 2, max: 50, step: 1, label: 'opening West %' }),
  M('Jaali', 'jN', 'skin.apertures.jaali.pitch.N', { ...JAALI, min: 0.15, max: 0.6, step: 0.01, label: 'pattern size N' }),
  M('Jaali', 'jS', 'skin.apertures.jaali.pitch.S', { ...JAALI, min: 0.15, max: 0.6, step: 0.01, label: 'pattern size S' }),
  M('Jaali', 'jE', 'skin.apertures.jaali.pitch.E', { ...JAALI, min: 0.15, max: 0.6, step: 0.01, label: 'pattern size E' }),
  M('Jaali', 'jW', 'skin.apertures.jaali.pitch.W', { ...JAALI, min: 0.15, max: 0.6, step: 0.01, label: 'pattern size W' }),
  M('Jaali', 'jRib', 'skin.apertures.jaali.rib', { ...JAALI, min: 0.02, max: 0.1, step: 0.005, label: 'min rib' }),
  M('Jaali', 'jBorder', 'skin.apertures.jaali.border', { ...JAALI, min: 0, max: 0.2, step: 0.005, label: 'panel frame' }),
  P('Apertures', 'sizing', 'skin.apertures.sizing', { ...GRADED, options: { 'One size per facade (buildable)': 'perFace', 'Graded within facade (concept)': 'field' }, label: 'aperture sizing' }),
  P('Apertures', 'autoSize', 'skin.apertures.autoSize', { ...PERFACE,  label: 'size from required %' }),
  P('Apertures', 'reqN', 'skin.apertures.targetOpenness.N', { ...PERFACE,  min: 0, max: 60, step: 0.5, label: 'required % North' }),
  P('Apertures', 'reqS', 'skin.apertures.targetOpenness.S', { ...PERFACE,  min: 0, max: 60, step: 0.5, label: 'required % South' }),
  P('Apertures', 'reqE', 'skin.apertures.targetOpenness.E', { ...PERFACE,  min: 0, max: 60, step: 0.5, label: 'required % East' }),
  P('Apertures', 'reqW', 'skin.apertures.targetOpenness.W', { ...PERFACE,  min: 0, max: 60, step: 0.5, label: 'required % West' }),
  M('Apertures', 'dN', 'skin.apertures.facadeD.N', { ...PERFACE,  min: 0.05, max: 1.2, step: 0.025, label: 'Ø North' }),
  M('Apertures', 'dS', 'skin.apertures.facadeD.S', { ...PERFACE,  min: 0.05, max: 1.2, step: 0.025, label: 'Ø South' }),
  M('Apertures', 'dE', 'skin.apertures.facadeD.E', { ...PERFACE,  min: 0.05, max: 1.2, step: 0.025, label: 'Ø East' }),
  M('Apertures', 'dW', 'skin.apertures.facadeD.W', { ...PERFACE,  min: 0.05, max: 1.2, step: 0.025, label: 'Ø West' }),
  M('Apertures', 'dRound', 'skin.apertures.dRound', { ...AUTO,  min: 0.005, max: 0.1, step: 0.005, label: 'size step' }),
  P('Apertures', 'mode', 'skin.apertures.mode', { ...FIELD,  options: { 'North bloom': 'bloom', 'North → West': 'directional', Vertical: 'vertical', 'Around perimeter': 'around', Radial: 'radial' } }),
  P('Apertures', 'shape', 'skin.apertures.shape', { ...GRADED, options: { Circle: 'circle', Triangle: 'triangle', Hexagon: 'hexagon', Diamond: 'diamond', 'Irregular rectangles': 'rectIrregular', 'Barcode slots': 'slots', 'Split rectangles': 'split' }, label: 'aperture shape' }),
  P('Apertures', 'layout', 'skin.apertures.layout', { ...FIELD,  options: { 'Uniform grid (seamless)': 'uniform', 'Adaptive density': 'adaptive' } }),
  P('Apertures', 'holesAcross', 'skin.apertures.holesAcross', { ...GRADED, min: 1, max: 6, step: 1, label: 'holes across panel' }),
  P('Apertures', 'rowDensity', 'skin.apertures.rowDensity', { ...GRADED, min: 0.5, max: 3, step: 0.1, label: 'row density' }),
  P('Apertures', 'interp', 'skin.apertures.interp', { ...FIELD,  options: { Geometric: 'geometric', Linear: 'linear' }, label: 'size interp' }),
  M('Apertures', 'bloomU', 'skin.apertures.bloomCenter', { ...FIELD, label: 'bloom centre (u, y)' }),
  M('Apertures', 'bloomS', 'skin.apertures.bloomCenterS', { ...FIELD,  min: 45, max: 68, step: 0.1, label: 'S bloom centre u' }),
  M('Apertures', 'bloomR', 'skin.apertures.bloomRadius', { ...FIELD, label: 'bloom radius (u, y)' }),
  P('Apertures', 'bloomMirror', 'skin.apertures.bloomMirror', { ...FIELD, label: 'mirror (S blooms too)' }),
  P('Apertures', 'bloomMirrorGain', 'skin.apertures.bloomMirrorGain', { ...FIELD,  min: 0, max: 1, step: 0.05, label: 'S bloom strength' }),
  P('Apertures', 'bloomCore', 'skin.apertures.bloomCore', { ...FIELD,  min: 0, max: 0.8, step: 0.05, label: 'bloom core' }),
  M('Apertures', 'dMax', 'skin.apertures.dMax', { ...FIELD,  min: 0.05, max: 2.0, step: 0.01, label: 'd max' }),
  M('Apertures', 'dMin', 'skin.apertures.dMin', { ...FIELD,  min: 0.05, max: 1.1, step: 0.01, label: 'd min' }),
  P('Apertures', 'invert', 'skin.apertures.invert', FIELD),
  P('Apertures', 'easing', 'skin.apertures.easing', { ...FIELD,  options: ['linear', 'smoothstep', 'easeIn', 'easeOut'] }),
  P('Apertures', 'steps', 'skin.apertures.steps', { ...FIELD,  min: 0, max: 12, step: 1, label: 'steps (0=cont.)' }),
  M('Apertures', 'minLigament', 'skin.apertures.minLigament', { min: 0.01, max: 0.15, step: 0.005, label: 'min ligament' }),
  P('Apertures', 'fill', 'skin.apertures.fill', { ...FIELD,  min: 0.4, max: 0.9, step: 0.01, label: 'fill d/pitch' }),
  P('Curves', 'curved', 'curves.enabled', { label: 'curved zones' }),
  P('Curves', 'shapeA', 'curves.zoneA.shape', { options: shapes, label: 'Zone A shape' }),
  M('Curves', 'ampA', 'curves.zoneA.amp', { min: -6, max: -0.5, step: 0.05, label: 'Zone A depth' }),
  M('Curves', 'u0A', 'curves.zoneA.u0', { min: 10, max: 30, step: 0.1, label: 'Zone A start u' }),
  M('Curves', 'u1A', 'curves.zoneA.u1', { min: 30, max: 50, step: 0.1, label: 'Zone A end u' }),
  P('Curves', 'shapeB', 'curves.zoneB.shape', { options: shapes, label: 'Zone B shape' }),
  M('Curves', 'ampB', 'curves.zoneB.amp', { min: 1, max: 10, step: 0.05, label: 'Zone B height' }),
  M('Curves', 'u0B', 'curves.zoneB.u0', { min: -4, max: 8, step: 0.1, label: 'Zone B start u' }),
  M('Curves', 'u1B', 'curves.zoneB.u1', { min: 15, max: 35, step: 0.1, label: 'Zone B end u' }),
  M('Curves', 'minRadius', 'curves.minRadius', { min: 0.5, max: 10, step: 0.1, label: 'min radius' }),
  P('Curves', 'comb', 'curves.comb', { label: 'curvature comb' }),
  P('Curves', 'combScale', 'curves.combScale', { min: 1, max: 100, step: 1, label: 'comb scale' }),
  P('Fillet', 'filletOn', 'skin.fillet.enabled', { label: 'fillet corners' }),
  M('Fillet', 'filletR', 'skin.fillet.radius', { min: 0.2, max: 3, step: 0.05, label: 'fillet radius' }),
  P('Top', 'wallShade', 'canopy.shade', { options: { 'None (glass only)': 'none', 'GRC jaali': 'grc', 'Terracotta louvres': 'louvre' }, label: 'Canopy shade' }),   // user 2026-12-07: outside the folders
  M('Top', 'canopyTop', 'canopy.y1', { min: 2.5, max: 8, step: 0.01, label: 'Canopy height (top)' }),   // user 2026-12-08: soffit follows, 150 slab
  P('Top', 'canopyWallPanel', 'canopy.wallPanel', { options: { 'North facade panel': 'N', 'East facade panel': 'E' }, label: 'Canopy vertical GRC' }),   // user 2026-12-08
  P('Top', 'canopyHang', 'canopy.hang', { options: { 'Masts + rods': 'rods', 'No rods': 'none', 'Low (glass level, no masts)': 'low' }, label: 'Canopy suspension' }),   // user 2026-12-08
  M('Top', 'shadeDrop', 'canopy.shadeDrop', { min: 0.05, max: 2, step: 0.005, label: 'Canopy shade below glass top' }),   // user 2026-12-08
  P('Top', 'basementOn', 'basement.enabled', { label: 'Basement' }),   // user 2026-12-08: A-000 plans
  M('Top', 'basementFloor', 'basement.floorY', { min: -5, max: -2, step: 0.01, label: 'Basement floor level' }),
  P('Top', 'cutoutsOn', 'slabCutouts.enabled', { label: 'Lobby slab cutouts (GF + L1)' }),
  P('Canopy', 'canopyOn', 'canopyBlend.enabled', { label: 'blend into skin' }),
  M('Canopy', 'projection', 'canopyBlend.projection', { min: 2.0, max: 2.35, step: 0.01, label: 'width (2250 +100 max)' }),
  P('Canopy', 'holeMode', 'canopyBlend.holeMode', { options: ['field', 'grid', 'cascade', 'gradient', 'hex', 'none'], label: 'holes' }),
  P('Canopy', 'wave', 'canopyBlend.wave', { options: ['none', 'ripple', 'swell', 'flute', 'interference'], label: 'surface wave' }),
  M('Canopy', 'waveAmp', 'canopyBlend.waveAmp', { min: 0, max: 0.4, step: 0.005, label: 'wave height' }),
  M('Canopy', 'waveLength', 'canopyBlend.waveLength', { min: 0.2, max: 6, step: 0.05, label: 'wave length' }),
  P('Canopy', 'holesWall', 'canopyBlend.holesWall', { min: 1, max: 8, step: 1, label: 'holes / panel' }),
  P('Canopy', 'holesTip', 'canopyBlend.holesTip', { min: 1, max: 10, step: 1, label: 'holes / panel at tip' }),
  P('Canopy', 'holeFill', 'canopyBlend.holeFill', { min: 0.2, max: 0.85, step: 0.01, label: 'hole size' }),
  M('Canopy', 'cu0', 'canopyBlend.u0', { min: 10, max: 25, step: 0.1, label: 'start u' }),
  M('Canopy', 'cu1', 'canopyBlend.u1', { min: 18, max: 32, step: 0.1, label: 'end u' }),
  M('Canopy', 'bendRadius', 'canopyBlend.bendRadius', { min: 0.2, max: 2.5, step: 0.05, label: 'bend radius' }),
  P('Canopy', 'deckMode', 'canopyBlend.deckMode', { options: { 'Follow Zone B edge': 'follow', 'Level deck': 'level' }, label: 'deck' }),
  M('Canopy', 'deckY', 'canopyBlend.deckY', { min: 3, max: 6, step: 0.05, label: 'deck height' }),
  P('Canopy', 'droop', 'canopyBlend.droop', { min: 0, max: 1, step: 0.01 }),
  M('Canopy', 'edgeThickness', 'canopyBlend.edgeThickness', { min: 0, max: 0.5, step: 0.01, label: 'edge thickness' }),
  P('Canopy', 'endShape', 'canopyBlend.endShape', { options: ['rounded', 'straight'], label: 'end shape' }),
  P('Canopy', 'support', 'canopyBlend.support', { options: ['cantilever', 'columns'] }),
  P('Canopy', 'openness', 'canopyBlend.openness', { min: 0, max: 1, step: 0.05, label: 'openness at tip' }),
];

const get = (o: unknown, path: string[]) => path.reduce((a: any, k) => a?.[k], o);       // eslint-disable-line @typescript-eslint/no-explicit-any
const valuesOf = (c: BuildingConfig) => Object.fromEntries(params.map((p) => [p.key, p.mm ? toMM(get(c, p.path)) : get(c, p.path)]));

function setPath(o: Record<string, unknown>, path: string[], v: unknown) {
  let cur = o;
  for (const k of path.slice(0, -1)) cur = (cur[k] ??= {}) as Record<string, unknown>;
  cur[path[path.length - 1]] = v;
}

/** leva panel. Groups: Preset / View / Massing / Skin / Apertures / Curves (Canopy, Materials follow in P5–P6). */
export function useGui(state: AppState, onChange: (s: AppState) => void, built: BuildResult): (v: Record<string, unknown>) => void {
  const v0 = valuesOf(resolveConfig(state.preset, state.overrides));
  const ready = useRef(false);
  useLevaHeightFix();
  const folders: Record<string, Record<string, unknown>> = {};
  for (const p of params) (folders[p.folder] ??= {})[p.key] = { value: v0[p.key], ...p.schema };

  const [v, set] = useControls(() => ({
    Preset: { value: state.preset, label: designMode() === 'new' ? 'Option' : 'Preset', options: Object.fromEntries(presetsFor(designMode()).map(([k, p]) => [p.label, k])) },
    ...(folders.Top ?? {}),
    View: folder({
      view: {
        value: state.view,
        options: { 'Master camera': 'master', Orbit: 'orbit', 'Human eye level': 'human', 'Elevation front (E)': 'elevFront', 'Elevation right (N)': 'elevRight',
          'Elevation back (W)': 'elevBack', 'Elevation left (S)': 'elevLeft', Plan: 'plan' },
      },
      station: { value: state.human.station, label: 'stand at', render: HUMAN,
        options: { 'North': 'N', 'North-east': 'NE', 'East (front)': 'E', 'South-east': 'SE', 'South': 'S', 'South-west': 'SW', 'West': 'W', 'North-west': 'NW' } },
      eye: { value: state.human.eye, min: 0.9, max: 20, step: 0.1, label: 'eye height m', render: HUMAN },
      hdist: { value: state.human.dist, min: 2, max: 150, step: 1, label: 'distance m', render: HUMAN },
      hfov: { value: state.human.fov, min: 20, max: 100, step: 1, label: 'FOV °', render: HUMAN },
      level: { value: state.human.level, label: 'level horizon', render: HUMAN },
      style: { value: state.style, options: { Sketch: 'sketch', Diagram: 'diagram', Realistic: 'realistic' } },
      edges: state.edges,
      environment: { value: state.environment, label: 'environment' },
      trees: { value: state.trees !== false, label: 'trees' },
    }, { collapsed: true }),   // user 2026-12-07: all parameter folders start collapsed
    Massing: folder({
      site: state.layers.site, massing: state.layers.massing, glazing: state.layers.glazing,
      skin: state.layers.skin, canopy: state.layers.canopy, signage: state.layers.signage,
    }, { collapsed: true }),
    Skin: folder(folders.Skin as never, { collapsed: true }),
    Jaali: folder(folders.Jaali as never, { collapsed: true }),
    Apertures: folder(folders.Apertures as never, { collapsed: true }),
    Curves: folder(folders.Curves as never, { collapsed: true }),
    Canopy: folder(folders.Canopy as never, { collapsed: true }),
    'Fillet': folder(folders['Fillet'] as never, { collapsed: true }),
    Export: folder({
      'Rhino 3DM (editable)': button(() => window.__fybrosExport?.('3dm')),
      'GLB (mesh)': button(() => window.__fybrosExport?.('glb')),
      'OBJ + MTL': button(() => window.__fybrosExport?.('obj')),
      'PNG 1920×1080': button(() => window.__fybrosExport?.('png')),
    }, { collapsed: true }),
    'copy link': button(() => navigator.clipboard?.writeText(location.href)),
  }));

  // preset change → drop overrides and push the preset's values into the panel
  const lastPreset = useRef(state.preset);
  useEffect(() => {
    if (v.Preset === lastPreset.current) return;
    lastPreset.current = v.Preset as PresetId;
    synced.current = null;
    set(valuesOf(resolveConfig(v.Preset as PresetId, {})) as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.Preset]);

  // the preset's definition changed (code edit / hot reload): drop the stale panel values, reload the preset
  const patchSig = JSON.stringify(presets[v.Preset as PresetId]?.patch ?? null);
  const lastSig = useRef(patchSig);
  useEffect(() => {
    if (patchSig === lastSig.current) return;
    lastSig.current = patchSig;
    synced.current = null;
    set(valuesOf(resolveConfig(v.Preset as PresetId, {})) as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patchSig]);

  // the environment only exists in the realistic style: ticking it switches the style over
  const lastEnv = useRef(state.environment);
  useEffect(() => {
    if (v.environment && !lastEnv.current && v.style !== 'realistic') set({ style: 'realistic' } as never);
    lastEnv.current = v.environment as boolean;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.environment]);

  // Ø sliders: while auto-size is on they show the solved size per facade; dragging one switches to manual sizes
  const D_KEYS = { N: 'dN', S: 'dS', E: 'dE', W: 'dW' } as const;
  const synced = useRef<Record<string, number> | null>(null);
  const dragged = useRef(false);   // a Ø drag is waiting for auto-size to switch off: don't snap the slider back
  const solved = built.stats.apertures.facades;
  const gv = v as unknown as Record<string, unknown>;
  useEffect(() => {
    if (gv.graded !== true || gv.sizing !== 'perFace' || gv.autoSize !== true) { synced.current = null; dragged.current = false; return; }
    if (dragged.current) return;
    const next: Record<string, number> = {};
    for (const [f, k] of Object.entries(D_KEYS)) {
      const d = solved[f as keyof typeof D_KEYS].d;
      if (typeof d === 'number' && d > 0) next[k] = Math.round(d * 1000);
    }
    synced.current = { ...(gv as Record<string, number>), ...next };
    const vv = gv;
    if (Object.entries(next).some(([k, d]) => vv[k] !== d)) set(next as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [built, gv.graded, gv.sizing, gv.autoSize]);
  const prevD = useRef<Record<string, unknown>>({});
  useEffect(() => {
    // only a Ø that changed since the last render AND differs from the solved size is a user drag
    const s0 = synced.current, before = prevD.current;
    prevD.current = Object.fromEntries(Object.values(D_KEYS).map((k) => [k, gv[k]]));
    if (!s0 || gv.autoSize !== true) return;
    const moved = Object.values(D_KEYS).some((k) => k in before && gv[k] !== before[k] && gv[k] !== s0[k]);
    if (moved) { synced.current = null; dragged.current = true; set({ autoSize: false } as never); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gv.dN, gv.dS, gv.dE, gv.dW]);

  useEffect(() => {
    if (!ready.current) { ready.current = true; return; }
    const base = valuesOf(resolveConfig(v.Preset as PresetId, {}));
    const overrides: Record<string, unknown> = {};
    const vv = v as Record<string, unknown>;
    for (const p of params) if (JSON.stringify(vv[p.key]) !== JSON.stringify(base[p.key])) setPath(overrides, p.path, p.mm ? fromMM(vv[p.key]) : vv[p.key]);
    const cy = (overrides.canopy as { y1?: number } | undefined)?.y1;
    if (typeof cy === 'number') (overrides.canopy as Record<string, number>).y0 = cy - 0.15;   // canopy height moves the whole slab
    onChange({
      ...state,
      preset: v.Preset as AppState['preset'],
      view: v.view as AppState['view'],
      human: { station: v.station, eye: v.eye, dist: v.hdist, fov: v.hfov, level: v.level } as AppState['human'],
      style: v.style as AppState['style'],
      edges: v.edges as boolean, environment: v.environment as boolean, trees: v.trees as boolean,
      layers: { site: v.site, massing: v.massing, glazing: v.glazing, skin: v.skin, canopy: v.canopy, signage: v.signage } as AppState['layers'],
      overrides,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(v)]);

  // read-only acceptance readout
  const a = built.stats.apertures, c = built.stats.curves;
  useControls('Readout', {
    holes: { value: String(a.holes), editable: false },
    violations: { value: `${a.violations}${a.dScale < 1 ? ` · sizes ×${a.dScale} to fit grid` : ''}`, editable: false },
    'max Δd neighbours': { value: `${(a.maxNeighbourDelta * 100).toFixed(1)} % ${a.neighbourOk ? 'OK' : 'OVER LIMIT'}`, editable: false },
    'apertures per facade': {
      value: (['N', 'S', 'E', 'W'] as const).map((f) => {
        const x = a.facades[f], d = typeof x.d === 'number' ? `Ø${Math.round(x.d * 1000)}` : `Ø${Math.round(x.d[0] * 1000)}–${Math.round(x.d[1] * 1000)}`;
        return `${f} ${d} ×${x.holes}`;
      }).join(' · '),
      editable: false,
    },
    'open % achieved / required': {
      value: (['N', 'S', 'E', 'W'] as const).map((f) => `${f} ${a.facades[f].openness}/${a.facades[f].target} ${a.facades[f].ok ? 'OK' : 'LOW'}`).join(' · '),
      editable: false,
    },
    'openness %': {
      value: (['right', 'left', 'front', 'back'] as const).filter((f) => f in a.opennessPerFace)
        .map((f) => `${({ right: 'North', left: 'South', front: 'East', back: 'West' })[f]} ${a.opennessPerFace[f]}%`).join(' · '),
      editable: false,
    },
    curves: {
      value: c ? `A Rmin ${Math.round(c.A.minRadius * 1000)} mm ${c.A.radiusOk ? 'OK' : 'LOW'} · B Rmin ${Math.round(c.B.minRadius * 1000)} mm ${c.B.radiusOk ? 'OK' : 'LOW'} · κ@joins≈0` : 'off',
      editable: false,
    },
  }, [built]);
  // jaali: open % per facade, live under the sliders
  const jOn = resolveConfig(state.preset, state.overrides as never).skin.apertures.jaali?.enabled;
  // leva keeps a row's first value, so push the built openness in after every rebuild
  const jText = jOn ? (['N', 'S', 'E', 'W'] as const).map((f) => `${f} ${a.facades[f].openness}%`).join(' · ') : 'jaali off';
  const [, setJ] = useControls('Jaali', () => ({ 'open %': { value: jText, editable: false } }));
  useEffect(() => { setJ({ 'open %': jText }); }, [jText, setJ]);
  return set as unknown as (v: Record<string, unknown>) => void;
}

/** leva 0.9 bug: an open folder can keep a stale fixed px height when its rows change (render conditions,
 *  presets) → rows overlap the next folder. An open folder has no overflow:hidden, so drop its fixed height. */
function useLevaHeightFix() {
  useEffect(() => {
    const fix = (el: HTMLElement) => {
      if (!el.closest('[class*="leva-c-"]') || el.tagName === 'CANVAS') return;   // leva panel only
      if (el.style.height && el.style.height !== '0px' && el.style.overflow !== 'hidden') el.style.removeProperty('height');
    };
    const mo = new MutationObserver((ms) => {
      for (const m of ms) if (m.target instanceof HTMLElement) fix(m.target);
    });
    mo.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['style'] });
    document.querySelectorAll<HTMLElement>('[style*="height"]').forEach(fix);
    return () => mo.disconnect();
  }, []);
}
