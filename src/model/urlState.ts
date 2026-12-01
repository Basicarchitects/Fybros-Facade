import type { StyleId, ViewId } from './config';
import type { PresetId } from './presets';

/** Everything needed to reproduce a view: serialised to the URL hash as base64url JSON. */
export interface AppState {
  preset: PresetId;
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
  overrides: unknown;
}

export const defaultState: AppState = {
  preset: 'baseline',
  view: 'master',
  style: 'sketch',
  layers: { site: true, massing: true, glazing: true, skin: true, canopy: true, signage: true },
  compare: false,
  refOpacity: 0.5,
  edges: true,
  violations: false,
  environment: true,
  overrides: {},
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
  const view = q.get('view') as ViewId | null;
  const style = q.get('style') as StyleId | null;
  if (view) st.view = view;
  if (style) st.style = style;
  if (q.get('compare') === '1') st.compare = true;
  return st;
}

export function writeState(st: AppState) {
  const h = `#s=${enc(JSON.stringify(st))}`;
  if (location.hash !== h) history.replaceState(null, '', location.pathname + location.search + h);
}
