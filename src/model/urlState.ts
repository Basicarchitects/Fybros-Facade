import type { StyleId, ViewId } from './config';
import { designMode, presets, presetsFor, type PresetId } from './presets';

/** signature of a preset's patch: overrides saved against an older definition of the preset are dropped */
const sigOf = (id: PresetId) => JSON.stringify(presets[id]?.patch ?? null);
import { defaultWalk, type WalkSettings } from './walkthrough';
import { defaultHuman, type HumanSettings } from '../ui/HumanView';

/** Everything needed to reproduce a view: serialised to the URL hash as base64url JSON. */
export interface AppState {
  preset: PresetId;
  /** sigOf(preset) when the overrides were saved */
  sig?: string;
  view: ViewId;
  style: StyleId;
  layers: Record<'site' | 'massing' | 'glazing' | 'skin' | 'canopy' | 'signage', boolean>;
  compare: boolean;
  refOpacity: number;
  edges: boolean;
  /** red ligament-violation markers (debug) */
  violations: boolean;
  /** realistic style: street, trees, sky around the building (off = plain building on white) */
  environment: boolean;
  /** trees in the environment (site photos 2026-12-08 + street/backdrop); off = no vegetation */
  trees?: boolean;
  /** night view: interior + facade lighting (user 2026-12-07) */
  night?: boolean;
  overrides: unknown;
  /** F7 walkthrough: preset / custom keyframes + recording settings */
  walk: WalkSettings;
  /** human eye-level view settings */
  human: HumanSettings;
}

export const defaultState: AppState = {
  preset: 'baseline',
  view: 'orbit',
  style: 'sketch',
  layers: { site: true, massing: true, glazing: true, skin: true, canopy: true, signage: true },
  compare: false,
  refOpacity: 0.5,
  edges: false,   // user 2026-12-09: default view without edges
  violations: false,
  environment: true,
  overrides: {},
  walk: defaultWalk,
  human: defaultHuman,
};

const enc = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const dec = (s: string) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));

export function readState(): AppState {
  const q = new URLSearchParams(location.search);
  let st: AppState = { ...defaultState };
  const m = location.hash.match(/s=([^&]+)/);
  if (m) {
    try { st = { ...st, ...JSON.parse(dec(m[1])) }; } catch { /* ignore malformed hash */ }
  }
  if (st.sig !== sigOf(st.preset)) st.overrides = {};
  // welcome-page mode: keep the preset inside the chosen set
  const mode = designMode(), allowed = presetsFor(mode).map(([k]) => k);
  if (mode && !allowed.includes(st.preset)) { st.preset = allowed[0]; st.overrides = {}; }
  const view = q.get('view') as ViewId | null;
  const style = q.get('style') as StyleId | null;
  if (view) st.view = view;
  if (style) st.style = style;
  if (q.get('compare') === '1') st.compare = true;
  st.walk = { ...defaultWalk, ...(st.walk ?? {}) };
  st.human = { ...defaultHuman, ...(st.human ?? {}) };
  // ?record=1&preset=tour&fps=30&duration=10&w=1920&h=1080&mb=1&hq=1&spp=64 — headless recording (tools/record.py)
  if (q.get('record') === '1') {
    const n = (k: string, d: number) => (q.get(k) !== null ? +q.get(k)! : d);
    const wp = q.get('preset');
    if (wp) st.walk.preset = wp as WalkSettings['preset'];
    st.walk = {
      ...st.walk, fps: n('fps', st.walk.fps), duration: n('duration', st.walk.duration), width: n('w', st.walk.width), height: n('h', st.walk.height),
      motionBlur: q.get('mb') === '1' || st.walk.motionBlur, subframes: n('sub', st.walk.subframes),
      hq: q.get('hq') === '1' || st.walk.hq, hqSamples: n('spp', st.walk.hqSamples),
    };
    if (!style) st.style = 'realistic';
  }
  return st;
}

export function writeState(st: AppState) {
  const h = `#s=${enc(JSON.stringify({ ...st, sig: sigOf(st.preset) }))}`;
  if (location.hash !== h) history.replaceState(null, '', location.pathname + location.search + h);
}
