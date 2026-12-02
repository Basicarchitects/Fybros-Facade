(() => {
const $ = (id) => document.getElementById(id);
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const D = 180 / Math.PI;
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const FACE_NAME = { N: 'North', S: 'South', E: 'East', W: 'West' };
const FACE_VAR = { N: '--f-n', S: '--f-s', E: '--f-e', W: '--f-w' };
const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
const fmtH = (h) => { const hh = Math.floor(h), mm = Math.round((h - hh) * 60); return `${String(hh).padStart(2,'0')}:${String(mm).padStart(2,'0')}`; };

/* ---------- tabs (hash routed) ---------- */
const TABS = ['design', 'sun-heat', 'optimum'];
let drawn = false, optDrawn = false;
function route() {
  const id = TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'design';
  for (const t of TABS) { $(t).hidden = t !== id; $('tab-' + t).setAttribute('aria-selected', String(t === id)); }
  if (id === 'sun-heat') { if (!drawn) { drawn = true; drawAll(); } }
  if (id === 'optimum') { if (!optDrawn) { optDrawn = true; drawOptimum(); } }
  window.scrollTo({ top: 0 });
}
window.addEventListener('hashchange', route);

/* ---------- geometry helpers ---------- */
const PX = M.PX, PZ = M.PZ, CAV = M.CAV, H = M.H;
function profileAngle(s, face) { // vertical shadow angle on a face
  const n = M.FACES[face]; const cn = s.x * n[0] + s.z * n[1];
  if (cn <= 1e-4) return null;
  return Math.atan2(s.y, cn);
}
function depthInside(s, face) { // how far the beam lands beyond the glass line (m)
  const p = profileAngle(s, face); if (p == null) return null;
  const d = H / Math.tan(p) - CAV; return Math.max(0, d);
}
/* instantaneous gain through each face for one scenario (kW, beam only) */
function instantGain(s, m, scn) {
  const r = M.irr(m, s); const out = { N: 0, S: 0, E: 0, W: 0, area: 0 };
  if (s.y <= 0.02) return out;
  const st = 0.25;
  for (let x = st / 2; x < PX; x += st) for (let z = st / 2; z < PZ; z += st) {
    const b = M.beamFace(x, z, s); if (!b) continue;
    const g = r.dni * s.y * M.OPEN[scn][b.face] * M.angleFactor(b.cosInc, M.DIAM[scn][b.face]) * M.SHGC * st * st / 1000;
    out[b.face] += g; out.area += st * st * M.OPEN[scn][b.face];
  }
  return out;
}

/* ---------- key plan (tab 1) ---------- */
function drawKeyPlan() {
  const svg = $('planKey'); svg.innerHTML = '';
  const sc = 13, ox = (420 - PZ * sc) / 2, oy = 52, w = PZ * sc, h = PX * sc;
  svgEl('rect', { x: ox, y: oy, width: w, height: h, fill: 'var(--bg)', stroke: 'var(--line)' }, svg);
  const faces = [
    ['N', ox, oy, ox + w, oy, 'N 50% · Ø1000', 210, oy - 10],
    ['S', ox, oy + h, ox + w, oy + h, 'S 17% · Ø575', 210, oy + h + 20],
    ['E', ox + w, oy, ox + w, oy + h, 'E 16% · Ø550', ox + w + 8, oy + h / 2 + 4],
    ['W', ox, oy, ox, oy + h, 'W 16% · Ø550', ox - 8, oy + h / 2 + 4],
  ];
  for (const [f, x1, y1, x2, y2, lbl, tx, ty] of faces) {
    svgEl('line', { x1, y1, x2, y2, stroke: `var(${FACE_VAR[f]})`, 'stroke-width': f === 'N' || f === 'S' ? 7 : 3, 'stroke-linecap': 'round' }, svg);
    const t = svgEl('text', { x: tx, y: ty, 'font-size': 12, fill: 'var(--ink)', 'text-anchor': f === 'E' ? 'start' : f === 'W' ? 'end' : 'middle' }, svg); t.textContent = lbl;
  }
  // hole dots along faces, sized by grading
  const rr = (f) => 4.6 * M.DIAM.f4[f] / 0.75; // dot radius ∝ hole size
  for (let i = 0; i < 18; i++) { const z = (i + .5) / 18; const x = ox + z * w;
    svgEl('circle', { cx: x, cy: oy + 12, r: rr('N'), fill: 'var(--f-n)', opacity: .55 }, svg);
    svgEl('circle', { cx: x, cy: oy + h - 12, r: rr('S'), fill: 'var(--f-s)', opacity: .55 }, svg); }
  for (let i = 0; i < 6; i++) { const y = oy + 26 + i * (h - 52) / 5;
    svgEl('circle', { cx: ox + w - 12, cy: y, r: rr('E'), fill: 'var(--f-e)', opacity: .7 }, svg);
    svgEl('circle', { cx: ox + 12, cy: y, r: rr('W'), fill: 'var(--f-w)', opacity: .7 }, svg); }
  const n = svgEl('g', { transform: `translate(${ox + w + 30},${oy - 30})` }, svg);
  svgEl('path', { d: 'M0,-12 L6,6 L0,2 L-6,6 Z', fill: 'var(--ink)' }, n);
  const t = svgEl('text', { x: 0, y: 20, 'font-size': 11, 'text-anchor': 'middle', fill: 'var(--ink)' }, n); t.textContent = 'N';
}

/* ---------- stats ---------- */
function drawStats() {
  const w = M.sun(4, 15, 16.25), nn = M.sun(5, 21, 12.15);
  const dw = depthInside(w, 'W'), dn = depthInside(nn, 'N') ?? 0;
  const a = HM.year.A, b = HM.year.B;
  const ew = (s) => s.byFace.E + s.byFace.W;
  const cut = Math.round((1 - ew(b) / ew(a)) * 100);
  $('stats').innerHTML = `
    <div class="stat"><b>${dw.toFixed(1)} m</b><span>Reach of west sun into the office, 15 May 16:15. Sun ${(w.alt * D).toFixed(0)}° high, feels like ${M.feels(4, 16.25).toFixed(0)} °C.</span></div>
    <div class="stat"><b>${dn.toFixed(1)} m</b><span>Reach of north sun on 21 June at noon. Sun ${(nn.alt * D).toFixed(0)}° high, stopped at the slab edge.</span></div>
    <div class="stat"><b>−${cut}%</b><span>Heat-weighted solar gain through the east and west faces with the optimised F4 sizes, compared with large holes all round.</span></div>`;
}

/* ---------- sun path ---------- */
const SP = { cx: 220, cy: 220, R: 176 };
const spXY = (s) => { const r = (90 - s.alt * D) / 90 * SP.R; return [SP.cx + r * Math.sin(s.az), SP.cy - r * Math.cos(s.az)]; };
function drawSunPath() {
  const svg = $('sunpath'); svg.innerHTML = '';
  for (const a of [0, 30, 60]) { svgEl('circle', { cx: SP.cx, cy: SP.cy, r: (90 - a) / 90 * SP.R, fill: a === 0 ? 'var(--sky)' : 'none', stroke: 'var(--line)' }, svg);
    if (a) { const t = svgEl('text', { x: SP.cx + 4, y: SP.cy - (90 - a) / 90 * SP.R + 12, 'font-size': 10, fill: 'var(--muted)' }, svg); t.textContent = a + '°'; } }
  for (const [lbl, ang] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]]) {
    const r = SP.R + 16; const t = svgEl('text', { x: SP.cx + r * Math.sin(ang / D), y: SP.cy - r * Math.cos(ang / D) + 4, 'font-size': 13, 'font-weight': 600, 'text-anchor': 'middle', fill: 'var(--ink)' }, svg); t.textContent = lbl; }
  // building plan at centre, true scale-ish (north up, east right)
  const k = 3.2, bw = PZ * k, bh = PX * k;
  svgEl('rect', { x: SP.cx - bw / 2, y: SP.cy - bh / 2, width: bw, height: bh, fill: 'var(--paper)', stroke: 'none' }, svg);
  const L = (x1, y1, x2, y2, f, sw) => svgEl('line', { x1, y1, x2, y2, stroke: `var(${FACE_VAR[f]})`, 'stroke-width': sw, 'stroke-linecap': 'round' }, svg);
  L(SP.cx - bw / 2, SP.cy - bh / 2, SP.cx + bw / 2, SP.cy - bh / 2, 'N', 5);
  L(SP.cx - bw / 2, SP.cy + bh / 2, SP.cx + bw / 2, SP.cy + bh / 2, 'S', 5);
  L(SP.cx + bw / 2, SP.cy - bh / 2, SP.cx + bw / 2, SP.cy + bh / 2, 'E', 2.5);
  L(SP.cx - bw / 2, SP.cy - bh / 2, SP.cx - bw / 2, SP.cy + bh / 2, 'W', 2.5);
  const days = [[5, 21, '21 Jun', true], [3, 20, '', false], [2, 20, '21 Mar / Sep', true], [1, 20, '', false], [11, 21, '21 Dec', true]];
  for (const [m, d, lbl, major] of days) {
    let p = '', first = null, last = null;
    for (let h = 5; h <= 19.5; h += 0.1) { const s = M.sun(m, d, h); if (s.y < 0) continue; const [x, y] = spXY(s); p += (p ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1); if (!first) first = [x, y]; last = [x, y]; }
    svgEl('path', { d: p, fill: 'none', stroke: major ? 'var(--ink)' : 'var(--muted)', 'stroke-width': major ? 1.5 : 1, 'stroke-dasharray': major ? '' : '3 3', opacity: major ? .8 : .6 }, svg);
    if (major) {
      for (let h = 7; h <= 17; h++) { const s = M.sun(m, d, h); if (s.y <= 0) continue; const [x, y] = spXY(s); svgEl('circle', { cx: x, cy: y, r: 2.6, fill: 'var(--paper)', stroke: 'var(--ink)', 'stroke-width': 1 }, svg);
        if (m === 5 && (h === 8 || h === 12 || h === 16)) { const t = svgEl('text', { x: x, y: y - 7, 'font-size': 10, 'text-anchor': 'middle', fill: 'var(--muted)' }, svg); t.textContent = h + ':00'; } }
      const s12 = M.sun(m, d, 12.15); const [x, y] = spXY(s12);
      const t = svgEl('text', { x: x + 6, y: m === 5 ? y - 14 : y + 18, 'font-size': 11, 'font-weight': 600, fill: 'var(--ink)' }, svg); t.textContent = lbl;
    }
  }
  svgEl('line', { id: 'spRay', x1: SP.cx, y1: SP.cy, x2: SP.cx, y2: SP.cy, stroke: 'var(--accent)', 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }, svg);
  svgEl('circle', { id: 'spSun', cx: SP.cx, cy: SP.cy, r: 9, fill: 'var(--sunlit)', stroke: 'var(--paper)', 'stroke-width': 2 }, svg);
}

/* ---------- controls ---------- */
const state = { m: 4, h: 16, scn: 'f4', period: 'year' };
function setupControls() {
  const sel = $('month');
  MONTHS.forEach((n, i) => { const o = document.createElement('option'); o.value = i; o.textContent = '15 ' + n; sel.appendChild(o); });
  sel.value = state.m;
  sel.addEventListener('change', () => { state.m = +sel.value; updateSun(); });
  $('hour').addEventListener('input', (e) => { state.h = +e.target.value; updateSun(); });
  let timer = null;
  $('play').addEventListener('click', () => {
    if (timer) { clearInterval(timer); timer = null; $('play').textContent = '▶ Play the day'; return; }
    $('play').textContent = '❚❚ Pause'; if (state.h >= 18.5) state.h = 6;
    timer = setInterval(() => { state.h = Math.min(18.5, state.h + 0.25); $('hour').value = state.h; updateSun();
      if (state.h >= 18.5) { clearInterval(timer); timer = null; $('play').textContent = '▶ Play the day'; } }, 220);
  });
  const seg = (a, b, key, va, vb, fn) => { $(a).addEventListener('click', () => { state[key] = va; $(a).setAttribute('aria-pressed', 'true'); $(b).setAttribute('aria-pressed', 'false'); fn(); });
    $(b).addEventListener('click', () => { state[key] = vb; $(b).setAttribute('aria-pressed', 'true'); $(a).setAttribute('aria-pressed', 'false'); fn(); }); };
  seg('shF4', 'shUni', 'scn', 'f4', 'uniform', updateSun);
  seg('pYear', 'pHot', 'period', 'year', 'hot', drawHeat);
}

function updateSun() {
  $('hourLbl').textContent = fmtH(state.h);
  const s = M.sun(state.m, 15, state.h);
  const up = s.y > 0;
  const sun = $('spSun'), ray = $('spRay');
  if (up) { const [x, y] = spXY(s); sun.setAttribute('cx', x); sun.setAttribute('cy', y); ray.setAttribute('x2', x); ray.setAttribute('y2', y); sun.removeAttribute('opacity'); }
  else { sun.setAttribute('opacity', 0); ray.setAttribute('x2', SP.cx); ray.setAttribute('y2', SP.cy); }
  const facing = ['N', 'S', 'E', 'W'].filter((f) => up && profileAngle(s, f) != null);
  const T = M.temp(state.m, state.h), HI = M.feels(state.m, state.h);
  $('sunRead').innerHTML = `
    <div><span class="muted">Sun height</span><b>${up ? (s.alt * D).toFixed(0) + '°' : 'below'}</b></div>
    <div><span class="muted">Bearing</span><b>${up ? (s.az * D).toFixed(0) + '°' : '–'}</b></div>
    <div><span class="muted">Air temp.</span><b>${T.toFixed(0)} °C</b></div>
    <div><span class="muted">Feels like</span><b>${HI.toFixed(0)} °C</b></div>`;
  drawShadow(s);
  const gF = instantGain(s, state.m, 'f4'), gU = instantGain(s, state.m, 'uniform');
  const g = state.scn === 'f4' ? gF : gU;
  const deep = facing.map((f) => [f, depthInside(s, f)]).sort((a, b) => b[1] - a[1])[0];
  $('shadowRead').innerHTML = `
    <div><span class="muted">Sunlit faces</span><b>${facing.length ? facing.map((f) => f).join(' + ') : 'none'}</b></div>
    <div><span class="muted">Deepest beam</span><b>${deep ? deep[1].toFixed(1) + ' m (' + deep[0] + ')' : '–'}</b></div>
    <div><span class="muted">Solar gain now</span><b>${(g.N + g.S + g.E + g.W).toFixed(1)} kW</b></div>
    <div><span class="muted">${state.scn === 'f4' ? 'vs large holes' : 'vs F4'}</span><b>${((state.scn === 'f4' ? gU : gF).N + (state.scn === 'f4' ? gU : gF).S + (state.scn === 'f4' ? gU : gF).E + (state.scn === 'f4' ? gU : gF).W).toFixed(1)} kW</b></div>`;
}

/* ---------- shadow plan ---------- */
function holesFor(face, scn) {
  const len = face === 'N' || face === 'S' ? PZ : PX, sp = 1.3, n = Math.floor(len / sp);
  const out = []; const d0 = M.DIAM[scn][face];
  for (let i = 0; i < n; i++) { const u = (i + .5) * len / n; const t = Math.abs(u / len - .5) * 2;
    const d = scn === 'uniform' ? d0 : (face === 'N' || face === 'S') ? d0 * (1.06 - .22 * t * t) : d0 * (0.85 + .45 * t * t);
    for (const y of [0.64, 1.91, 3.18]) out.push({ u, y, d }); }
  return out;
}
function drawShadow(s) {
  const cv = $('shadow'), ctx = cv.getContext('2d');
  const pad = 52, sc = (cv.width - 2 * pad) / (PZ + 2 * CAV);
  cv.height = Math.round((PX + 2 * CAV) * sc + 2 * pad);
  const P = (x, z) => [pad + (z + CAV) * sc, pad + (PX + CAV - x) * sc];
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = css('--paper'); ctx.fillRect(0, 0, cv.width, cv.height);
  // floor
  let [x0, y0] = P(PX, 0); ctx.fillStyle = css('--bg'); ctx.fillRect(x0, y0, PZ * sc, PX * sc);
  // skin dashed
  ctx.save(); ctx.setLineDash([6, 5]); ctx.strokeStyle = css('--muted'); ctx.lineWidth = 1.2;
  const [sx, sy] = P(PX + CAV, -CAV); ctx.strokeRect(sx, sy, (PZ + 2 * CAV) * sc, (PX + 2 * CAV) * sc); ctx.restore();
  // face colour ticks on skin
  const faceLine = { N: [[PX + CAV, -CAV], [PX + CAV, PZ + CAV]], S: [[-CAV, -CAV], [-CAV, PZ + CAV]], E: [[-CAV, PZ + CAV], [PX + CAV, PZ + CAV]], W: [[-CAV, -CAV], [PX + CAV, -CAV]] };
  for (const f in faceLine) { const [a, b] = faceLine[f]; const [ax, ay] = P(...a), [bx, by] = P(...b);
    ctx.strokeStyle = css(FACE_VAR[f]); ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); }
  // patches
  if (s.y > 0.02) {
    ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, PZ * sc, PX * sc); ctx.clip();
    ctx.fillStyle = css('--sunlit'); ctx.globalAlpha = .85;
    for (const f of ['N', 'S', 'E', 'W']) {
      const n = M.FACES[f]; const cn = s.x * n[0] + s.z * n[1]; if (cn <= 1e-3) continue;
      for (const h of holesFor(f, state.scn)) {
        const yg = h.y - (CAV / cn) * s.y; // height at glass plane
        if (h.y > H || yg < 0) continue;
        // hole centre on skin plane, local coords
        let cx, cz, ux, uz;
        if (f === 'N') { cx = PX + CAV; cz = h.u; ux = 0; uz = 1; }
        else if (f === 'S') { cx = -CAV; cz = h.u; ux = 0; uz = 1; }
        else if (f === 'E') { cx = h.u; cz = PZ + CAV; ux = 1; uz = 0; }
        else { cx = h.u; cz = -CAV; ux = 1; uz = 0; }
        const af = M.angleFactor(cn, h.d); if (af <= 0) continue; const r = h.d / 2 * Math.sqrt(af);
        ctx.beginPath();
        for (let k = 0; k <= 20; k++) { const a = k / 20 * 2 * Math.PI;
          const px = cx + ux * r * Math.cos(a), pz = cz + uz * r * Math.cos(a), py = h.y + r * Math.sin(a);
          const t = py / s.y; const fx = px - t * s.x, fz = pz - t * s.z; const [X, Y] = P(fx, fz);
          k ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }
        ctx.fill();
      }
    }
    ctx.restore();
  }
  // glass line
  ctx.strokeStyle = css('--ink'); ctx.lineWidth = 1.5; ctx.strokeRect(x0, y0, PZ * sc, PX * sc);
  // grid every 5 m along E-W
  ctx.fillStyle = css('--muted'); ctx.font = `18px ${css('--mono')}`; ctx.textAlign = 'center';
  for (let z = 0; z <= 25; z += 5) { const [X] = P(0, z); ctx.fillText(z + ' m', X, cv.height - 6); }
  ctx.font = `600 20px ${css('--body')}`; ctx.fillStyle = css('--ink');
  ctx.fillText('NORTH', cv.width / 2, pad - 20); ctx.fillText('SOUTH', cv.width / 2, cv.height - 28);
  ctx.save(); ctx.translate(pad - 26, cv.height / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('WEST', 0, 0); ctx.restore();
  ctx.save(); ctx.translate(cv.width - pad + 26, cv.height / 2); ctx.rotate(Math.PI / 2); ctx.fillText('EAST', 0, 0); ctx.restore();
  if (s.y <= 0.02) { ctx.fillStyle = css('--muted'); ctx.fillText('Sun below the horizon', cv.width / 2, cv.height / 2); }
}

/* ---------- sections ---------- */
function drawSections() {
  const cases = [
    { f: 'N', m: 5, d: 21, h: 12.15, when: '21 Jun, 12:09' },
    { f: 'S', m: 11, d: 21, h: 12.15, when: '21 Dec, 12:09' },
    { f: 'E', m: 4, d: 15, h: 9, when: '15 May, 09:00' },
    { f: 'W', m: 4, d: 15, h: 16.25, when: '15 May, 16:15' },
  ];
  const box = $('sections'); box.innerHTML = '';
  let wDepth = 0, nDepth = 0;
  for (const c of cases) {
    const s = M.sun(c.m, c.d, c.h); const p = profileAngle(s, c.f); const dep = depthInside(s, c.f); const HI = M.feels(c.m, c.h);
    if (c.f === 'W') wDepth = dep; if (c.f === 'N') nDepth = dep;
    const el = document.createElement('div'); el.className = 'sec';
    const hot = dep > 2;
    el.innerHTML = `<div class="tag"><h3 style="color:var(--ink)"><span class="sw" style="background:var(${FACE_VAR[c.f]})"></span>${FACE_NAME[c.f]}</h3><span class="verdict" style="${hot ? 'background:var(--accent);color:var(--accent-ink);border-color:var(--accent)' : ''}">${hot ? '⚠ deep sun' : '✓ shaded'}</span></div>`;
    const svg = svgEl('svg', { viewBox: '0 0 240 150', role: 'img', 'aria-label': `${FACE_NAME[c.f]} section` });
    // scale: 1 m = 26 px ; skin at x=34, glass at x=34+0.6*26
    const k = 26, gx = 30 + CAV * k, fy = 118, cy = fy - H * k;
    svgEl('rect', { x: 0, y: 0, width: 240, height: 150, fill: 'var(--sky)' }, svg);
    svgEl('rect', { x: 0, y: fy, width: 240, height: 32, fill: 'var(--concrete)' }, svg);
    svgEl('rect', { x: 28, y: cy - 12, width: 212, height: 12, fill: 'var(--concrete)' }, svg);
    svgEl('rect', { x: gx, y: cy, width: 240 - gx, height: fy - cy, fill: 'var(--paper)' }, svg);
    // skin
    svgEl('line', { x1: 30, y1: 4, x2: 30, y2: fy, stroke: `var(${FACE_VAR[c.f]})`, 'stroke-width': 3, 'stroke-dasharray': c.f === 'N' || c.f === 'S' ? '10 9' : '18 3' }, svg);
    svgEl('line', { x1: gx, y1: cy, x2: gx, y2: fy, stroke: 'var(--glass)', 'stroke-width': 2.5 }, svg);
    // sun ray grazing slab edge at the skin plane
    const tanp = Math.tan(p); const hitX = 30 + (fy - cy) / tanp;
    let sx0 = 30 - (cy - 4) / tanp, sy0 = 4; if (sx0 < 0) { sx0 = 0; sy0 = cy - 30 * tanp; }
    let ex = hitX, ey = fy; if (hitX > 238) { ex = 238; ey = cy + (238 - 30) * tanp; }
    svgEl('line', { x1: sx0, y1: sy0, x2: ex, y2: ey, stroke: 'var(--sunlit)', 'stroke-width': 3, 'stroke-linecap': 'round' }, svg);
    if (dep > 0) svgEl('rect', { x: gx, y: fy - 4, width: Math.min(dep * k, 240 - gx), height: 4, fill: 'var(--accent)' }, svg);
    const t1 = svgEl('text', { x: 236, y: 22, 'font-size': 11, 'text-anchor': 'end', fill: 'var(--ink)', 'font-weight': 600 }, svg); t1.textContent = `${(p * D).toFixed(0)}° on face`;
    const t2 = svgEl('text', { x: 236, y: fy + 20, 'font-size': 11, 'text-anchor': 'end', fill: 'var(--ink)' }, svg); t2.textContent = `${dep.toFixed(1)} m into office`;
    el.appendChild(svg);
    const pp = document.createElement('p');
    pp.innerHTML = `${c.when}. Sun ${(s.alt * D).toFixed(0)}° high, feels like ${HI.toFixed(0)} °C. ${hot ? 'Passes under the slab and lands deep in the plan, so the holes are kept small.' : 'Stopped at the slab edge and cavity, so large holes are safe.'}`;
    el.appendChild(pp); box.appendChild(el);
  }
  if ($('secHead')) $('secHead').textContent = `The same 3.35 m window takes ${nDepth.toFixed(1)} m of sun on the north face and ${wDepth.toFixed(1)} m on the west face`;
}

/* ---------- heat maps ---------- */
const HM = {};
function computeHM() {
  for (const [key, months] of [['year', undefined], ['hot', [2, 3, 4, 5]]]) {
    HM[key] = { A: M.heatmap('uniform', months), B: M.heatmap('f4', months) };
  }
}
function hexRGB(h) { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); const n = parseInt(h, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function ramp() { const st = ['--heat-0', '--heat-1', '--heat-2', '--heat-3'].map((v) => hexRGB(css(v)));
  return (t) => { t = Math.max(0, Math.min(1, t)) * 3; const i = Math.min(2, Math.floor(t)), f = t - i; const a = st[i], b = st[i + 1]; return [0, 1, 2].map((k) => Math.round(a[k] + (b[k] - a[k]) * f)); }; }
function stripMeans(out) {
  const st = { N: [0, 0], S: [0, 0], E: [0, 0], W: [0, 0] };
  for (let i = 0; i < M.NX; i++) for (let j = 0; j < M.NZ; j++) { const x = (i + .5) * M.STEP, z = (j + .5) * M.STEP, v = out[i * M.NZ + j];
    const add = (f) => { st[f][0] += v; st[f][1]++; };
    if (PX - x < 1.5 && z > 1.5 && PZ - z > 1.5) add('N'); if (x < 1.5 && z > 1.5 && PZ - z > 1.5) add('S');
    if (PZ - z < 1.5 && x > 1.5 && PX - x > 1.5) add('E'); if (z < 1.5 && x > 1.5 && PX - x > 1.5) add('W'); }
  const r = {}; for (const f in st) r[f] = st[f][0] / st[f][1]; return r;
}
function paintHM(cv, data, vmax, col) {
  const ctx = cv.getContext('2d'); const pad = 34; const sc = (cv.width - 2 * pad) / PZ;
  cv.height = Math.round(PX * sc + 2 * pad);
  ctx.fillStyle = css('--paper'); ctx.fillRect(0, 0, cv.width, cv.height);
  const img = ctx.createImageData(M.NZ, M.NX);
  for (let i = 0; i < M.NX; i++) for (let j = 0; j < M.NZ; j++) { const v = data[i * M.NZ + j]; const c = col(v / vmax); const row = M.NX - 1 - i; const o = (row * M.NZ + j) * 4;
    img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255; }
  const off = document.createElement('canvas'); off.width = M.NZ; off.height = M.NX; off.getContext('2d').putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true; ctx.drawImage(off, pad, pad, PZ * sc, PX * sc);
  // face bars with openness
  const scnOpen = cv.id === 'hmA' ? M.OPEN.uniform : M.OPEN.f4;
  const seg = (f, x1, y1, x2, y2) => { ctx.strokeStyle = css(FACE_VAR[f]); ctx.lineWidth = 2 + scnOpen[f] * 16; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
  const L = pad, R = pad + PZ * sc, T = pad, B = pad + PX * sc, g = 7;
  seg('N', L, T - g, R, T - g); seg('S', L, B + g, R, B + g); seg('E', R + g, T, R + g, B); seg('W', L - g, T, L - g, B);
  ctx.fillStyle = css('--muted'); ctx.font = `600 11px ${css('--body')}`; ctx.textAlign = 'left';
  ctx.textAlign = 'center'; ctx.fillText(`North ${Math.round(scnOpen.N * 100)}% open`, (L + R) / 2, T - 16); ctx.fillText(`South ${Math.round(scnOpen.S * 100)}% open`, (L + R) / 2, B + 26);
  ctx.textAlign = 'left'; ctx.fillText(`West ${(scnOpen.W * 100).toFixed(scnOpen.W < .2 ? 1 : 0)}%`, L - 10, B + 26);
  ctx.textAlign = 'right'; ctx.fillText(`East ${(scnOpen.E * 100).toFixed(scnOpen.E < .2 ? 1 : 0)}%`, R + 10, T - 16);
  cv._meta = { pad, sc, data, vmax };
}
function drawHeat() {
  const set = HM[state.period]; const col = ramp();
  let vmax = 0; for (const v of set.A.out) vmax = Math.max(vmax, v);
  vmax = Math.ceil(vmax / 10) * 10;
  paintHM($('hmA'), set.A.out, vmax, col); paintHM($('hmB'), set.B.out, vmax, col);
  const area = PX * PZ; const tot = (s) => Object.values(s.byFace).reduce((a, b) => a + b, 0);
  $('hmA-sum').textContent = `floor average ${(tot(set.A) / area).toFixed(1)} kWh/m²`;
  $('hmB-sum').textContent = `floor average ${(tot(set.B) / area).toFixed(1)} kWh/m²`;
  // legend
  const stops = 6; let lg = `<span>Heat-weighted solar gain, kWh/m²${state.period === 'year' ? ' per year' : ' Mar to Jun'}</span><span style="display:inline-flex;align-items:center;gap:0">`;
  for (let i = 0; i < stops; i++) { const c = col(i / (stops - 1)); lg += `<span style="display:inline-grid;gap:2px;justify-items:start"><span style="width:44px;height:10px;background:rgb(${c})"></span><span class="mono" style="font-size:11px">${Math.round(vmax * i / (stops - 1))}</span></span>`; }
  $('hmLegend').innerHTML = lg + '</span>';
  // strip bars
  const a = stripMeans(set.A.out), b = stripMeans(set.B.out); const mx = Math.max(...Object.values(a), ...Object.values(b));
  let html = '';
  for (const f of ['N', 'W', 'S', 'E']) {
    html += `<span><span class="sw" style="background:var(${FACE_VAR[f]})"></span>${FACE_NAME[f]}</span><div class="bar">
      <div style="display:flex;align-items:center;gap:8px"><i style="width:${a[f] / mx * 100}%;background:var(--muted);opacity:.45"></i><small>${a[f].toFixed(1)}</small></div>
      <div style="display:flex;align-items:center;gap:8px"><i style="width:${b[f] / mx * 100}%;background:var(--accent)"></i><small>${b[f].toFixed(1)}</small></div></div>`;
  }
  $('stripBars').innerHTML = html;
  const wl = (a.W / a.N).toFixed(1), el = (a.E / a.N).toFixed(1);
  $('hmText').innerHTML = `With the same large holes all round (A), the floor just inside the west glass takes <b>${wl}×</b> the heat of the north perimeter and the east takes <b>${el}×</b>. The west beam also reaches several metres into the plan. With the optimised F4 sizes (B), the west perimeter drops from <b>${a.W.toFixed(0)}</b> to <b>${b.W.toFixed(0)} kWh/m²</b> and the east from <b>${a.E.toFixed(0)}</b> to <b>${b.E.toFixed(0)}</b>. West stays the warmest band, because it is kept open enough to daylight its zone (tab 03).`;
}
function setupTips() {
  const tip = $('tip');
  for (const id of ['hmA', 'hmB']) {
    const cv = $(id);
    cv.addEventListener('mousemove', (e) => {
      const m = cv._meta; if (!m) return; const r = cv.getBoundingClientRect(); const k = cv.width / r.width;
      const px = (e.clientX - r.left) * k, py = (e.clientY - r.top) * k;
      const z = (px - m.pad) / m.sc, x = PX - (py - m.pad) / m.sc;
      if (z < 0 || z >= PZ || x < 0 || x >= PX) { tip.hidden = true; return; }
      const i = Math.floor(x / M.STEP), j = Math.floor(z / M.STEP); const v = m.data[i * M.NZ + j];
      const dist = { N: PX - x, S: x, E: PZ - z, W: z }; const f = Object.keys(dist).sort((a, b) => dist[a] - dist[b])[0];
      tip.textContent = `${v.toFixed(1)} kWh/m² · ${dist[f].toFixed(1)} m from ${FACE_NAME[f].toLowerCase()} glass`;
      tip.hidden = false; tip.style.left = Math.min(e.clientX + 14, innerWidth - 260) + 'px'; tip.style.top = (e.clientY + 14) + 'px';
    });
    cv.addEventListener('mouseleave', () => { tip.hidden = true; });
  }
}

/* ---------- monthly radiation chart ---------- */
function drawMonthly() {
  const svg = $('monthly'); svg.innerHTML = '';
  const data = MONTHS.map((_, m) => M.verticalIncident(m));
  const W = 560, Hh = 300, l = 44, r = 14, t = 14, b = 34; const iw = W - l - r, ih = Hh - t - b;
  let vmax = 0; data.forEach((d) => { for (const f in d) vmax = Math.max(vmax, d[f]); }); vmax = Math.ceil(vmax);
  const X = (i) => l + i / 11 * iw, Y = (v) => t + ih - v / vmax * ih;
  for (let v = 0; v <= vmax; v++) { svgEl('line', { x1: l, x2: W - r, y1: Y(v), y2: Y(v), stroke: 'var(--line)', 'stroke-width': 1 }, svg);
    const tx = svgEl('text', { x: l - 8, y: Y(v) + 4, 'font-size': 11, 'text-anchor': 'end', fill: 'var(--muted)' }, svg); tx.textContent = v; }
  const yl = svgEl('text', { x: l, y: t - 2, 'font-size': 11, fill: 'var(--muted)' }, svg); yl.textContent = '';
  MONTHS.forEach((mn, i) => { const tx = svgEl('text', { x: X(i), y: Hh - 12, 'font-size': 11, 'text-anchor': 'middle', fill: 'var(--muted)' }, svg); tx.textContent = mn; });
  for (const f of ['N', 'W', 'S', 'E']) {
    const d = data.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(v[f]).toFixed(1)).join('');
    svgEl('path', { d, fill: 'none', stroke: `var(${FACE_VAR[f]})`, 'stroke-width': f === 'E' ? 2 : 4, 'stroke-linejoin': 'round', 'stroke-dasharray': f === 'E' ? '7 5' : '' }, svg);
  }
  { const lt = svgEl('text', { x: X(4), y: Y(data[4].W) - 10, 'font-size': 11, 'text-anchor': 'middle', fill: 'var(--ink)' }, svg); lt.textContent = 'East = West (same angles)'; }
  const unit = svgEl('text', { x: l + 4, y: t + 10, 'font-size': 11, fill: 'var(--muted)' }, svg); unit.textContent = 'kWh/m² per day';
  // hover
  const guide = svgEl('line', { x1: 0, x2: 0, y1: t, y2: t + ih, stroke: 'var(--muted)', 'stroke-width': 1, opacity: 0 }, svg);
  const hit = svgEl('rect', { x: l, y: t, width: iw, height: ih, fill: 'transparent' }, svg);
  const tip = $('tip');
  hit.addEventListener('mousemove', (e) => { const r = svg.getBoundingClientRect(); const x = (e.clientX - r.left) * W / r.width; const i = Math.max(0, Math.min(11, Math.round((x - l) / iw * 11)));
    guide.setAttribute('x1', X(i)); guide.setAttribute('x2', X(i)); guide.setAttribute('opacity', 1);
    const d = data[i]; tip.textContent = `${MONTHS[i]} · N ${d.N.toFixed(1)} · W ${d.W.toFixed(1)} · S ${d.S.toFixed(1)} · E ${d.E.toFixed(1)}`;
    tip.hidden = false; tip.style.left = Math.min(e.clientX + 14, innerWidth - 300) + 'px'; tip.style.top = (e.clientY + 14) + 'px'; });
  hit.addEventListener('mouseleave', () => { guide.setAttribute('opacity', 0); tip.hidden = true; });
}

/* ---------- tab 3: per-facade optimisation ---------- */
const PREV = M.OPEN.prev, BUILT = M.OPEN.f4;
const DIA_MM = { N: 1000, S: 575, E: 550, W: 550 };
const OBJ = { N: 'daylight', S: 'energy', E: 'energy', W: 'energy' };
const FACE_DESC = { N: 'long face', S: 'long face', E: 'short face, signage', W: 'short face, back' };
function drawOptimum() {
  const res = {}; for (const f of ['N', 'S', 'E', 'W']) res[f] = M.optimise(f, 0.02, 0.6, 0.005, OBJ[f]);
  const at = (f, P) => M.faceStudy(f, P);
  const pc = (v, d = 1) => (v * 100).toFixed(d) + '%';
  // shared y scale for energy so faces compare directly
  let eMax = 0; for (const f in res) for (const r of res[f].rows) eMax = Math.max(eMax, r.total);
  eMax = Math.ceil(eMax / 10) * 10;
  // area-weighted totals (zone floor areas differ: long vs short faces)
  const zA = { N: M.PZ * 4.5, S: M.PZ * 4.5, E: M.PX * 4.5, W: M.PX * 4.5 };
  let eB = 0, eP = 0, eU = 0; let failP = 0, failU = 0;
  for (const f in res) { const b = at(f, BUILT[f]), p = at(f, PREV[f]), u = at(f, 0.31);
    eB += b.total * zA[f]; eP += p.total * zA[f]; eU += u.total * zA[f];
    if (!M.passes(p)) failP++; if (!M.passes(u)) failU++; }
  $('optStats').innerHTML = `
    <div class="stat"><b>4 of 4</b><span>Facades glare-free as built (daylight, direct sun and over-lit tests). The earlier heat-only split passed ${4 - failP} of 4, and 31% on every face passes ${4 - failU} of 4.</span></div>
    <div class="stat"><b>${pc(BUILT.N, 0)}</b><span>North openness (Ø1000): the largest the north face can open and stay glare-free. Above ${pc(res.N.hi, 1)} the zone is over-lit.</span></div>
    <div class="stat"><b>${Math.abs(1 - eB / eP) < 0.01 ? "≈ 0%" : (eB > eP ? "+" : "−") + Math.abs(Math.round((1 - eB / eP) * 100)) + "%"}</b><span>Perimeter cooling + lighting electricity compared with the earlier split. Shown for information: HVAC covers the heat.</span></div>`;

  const grid = $('optGrid'); grid.innerHTML = '';
  for (const f of ['N', 'S', 'E', 'W']) grid.appendChild(optCard(f, res[f], eMax, at, pc));

  // table
  let h = `<thead><tr><th>Facade</th><th>Glare-free range</th><th>Sweet spot</th><th>Recommended</th><th>As built</th><th>sDA / ASE / over-lit built</th><th>kWh/m²·yr built</th><th>Peak solar W/m²</th><th>Earlier split</th></tr></thead><tbody>`;
  for (const f of ['N', 'S', 'E', 'W']) {
    const o = res[f], b = at(f, BUILT[f]), p = at(f, PREV[f]);
    const why = [];
    if (p.sda < M.OPT.SDA_MIN) why.push(`sDA ${pc(p.sda, 0)}: too dark`);
    if (p.ase > M.OPT.ASE_MAX) why.push(`ASE ${pc(p.ase, 0)}: too much sun`);
    if (p.over > M.OPT.OVER_MAX) why.push(`over-lit ${pc(p.over, 0)}`);
    if (!why.length) why.push(OBJ[f] === 'daylight' ? `${pc(BUILT[f] - PREV[f], 0)} less daylight` : `+${Math.round((p.total / b.total - 1) * 100)}% energy`);
    h += `<tr><td><span class="sw" style="background:var(${FACE_VAR[f]})"></span>${FACE_NAME[f]}</td>
      <td class="n">${pc(o.lo, 1)} – ${pc(o.hi, 1)}</td>
      <td class="n">${o.objective === 'daylight' ? 'max glare-free' : pc(o.bandLo, 1) + ' – ' + pc(o.bandHi, 1)}</td>
      <td class="n"><b>${o.target}%</b></td>
      <td class="n">${pc(BUILT[f])} · Ø${DIA_MM[f]}</td>
      <td class="n">${pc(b.sda, 0)} / ${pc(b.ase, 0)} / ${pc(b.over, 0)}</td>
      <td class="n">${b.total.toFixed(1)}</td>
      <td class="n">${b.peak.toFixed(0)}</td>
      <td class="n">${pc(PREV[f])} · <span class="${!M.passes(p) ? 'bad' : ''}">${why.join(', ')}</span></td></tr>`;
  }
  $('optTable').innerHTML = h + '</tbody>';
}

function optCard(f, o, eMax, at, pc) {
  const card = document.createElement('div'); card.className = 'opt';
  const b = at(f, BUILT[f]), p = at(f, PREV[f]);
  card.innerHTML = `<div class="hd"><h3><span class="sw" style="background:var(${FACE_VAR[f]})"></span>${FACE_NAME[f]} <span class="muted" style="font:500 13px var(--body)">· ${FACE_DESC[f]}</span></h3><span class="pill">${pc(BUILT[f])} · Ø${DIA_MM[f]}</span></div>`;
  const W = 520, l = 40, r = 12, x0 = 0.02, x1 = 0.6; const iw = W - l - r;
  const X = (P) => l + (P - x0) / (x1 - x0) * iw;
  const rows = o.rows;
  const mk = (H, t, b, yMax, unit, ticks) => {
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img' });
    const ih = H - t - b; const Y = (v) => t + ih - v / yMax * ih;
    // bands
    if (o.lo != null) svgEl('rect', { x: X(o.lo), y: t, width: X(o.hi) - X(o.lo), height: ih, fill: 'var(--ink)', opacity: .07 }, svg);
    if (o.bandLo != null) svgEl('rect', { x: X(o.bandLo), y: t, width: Math.max(2, X(o.bandHi) - X(o.bandLo)), height: ih, fill: 'var(--ink)', opacity: .13 }, svg);
    for (const v of ticks) { svgEl('line', { x1: l, x2: W - r, y1: Y(v), y2: Y(v), stroke: 'var(--line)', 'stroke-width': 1 }, svg);
      const tx = svgEl('text', { x: l - 6, y: Y(v) + 4, 'font-size': 10.5, 'text-anchor': 'end', fill: 'var(--muted)' }, svg); tx.textContent = v; }
    const u = svgEl('text', { x: l + 4, y: t - 4, 'font-size': 10.5, fill: 'var(--muted)' }, svg); u.textContent = unit;
    return { svg, Y, ih, t };
  };
  const path = (svg, Y, key, scale, attrs) => { const d = rows.map((q, i) => (i ? 'L' : 'M') + X(q.P).toFixed(1) + ',' + Y(q[key] * scale).toFixed(1)).join('');
    return svgEl('path', Object.assign({ d, fill: 'none', 'stroke-linejoin': 'round' }, attrs), svg); };
  // --- energy chart
  const E = mk(200, 16, 6, eMax, 'kWh per m² of zone, per year', [0, 10, 20, 30, 40, 50].filter((v) => v <= eMax));
  E.svg.setAttribute('aria-label', `${FACE_NAME[f]} facade: annual lighting, cooling and total energy against openness`);
  path(E.svg, E.Y, 'light', 1, { stroke: 'var(--muted)', 'stroke-width': 2, 'stroke-dasharray': '2 3' });
  path(E.svg, E.Y, 'cool', 1, { stroke: 'var(--heat-2)', 'stroke-width': 2, 'stroke-dasharray': '6 3' });
  path(E.svg, E.Y, 'total', 1, { stroke: 'var(--ink)', 'stroke-width': 2.5 });
  // direct labels at right end
  const last = rows[rows.length - 1];
  { const q = rows[0], xx = X(q.P) + 2; const T = (y, txt) => { const t = svgEl('text', { x: xx, y, 'font-size': 10.5, fill: 'var(--ink)' }, E.svg); t.textContent = txt; };
    T(E.Y(q.total) - 7, 'total'); T(E.Y(q.light) + 15, 'lighting'); T(E.Y(q.cool) + 15, 'cooling'); }
  // built + previous markers
  svgEl('line', { x1: X(BUILT[f]), x2: X(BUILT[f]), y1: E.t, y2: E.t + E.ih, stroke: `var(${FACE_VAR[f]})`, 'stroke-width': 2 }, E.svg);
  svgEl('circle', { cx: X(BUILT[f]), cy: E.Y(b.total), r: 5, fill: `var(${FACE_VAR[f]})`, stroke: 'var(--paper)', 'stroke-width': 2 }, E.svg);
  svgEl('circle', { cx: X(PREV[f]), cy: E.Y(p.total), r: 5, fill: 'var(--paper)', stroke: 'var(--ink)', 'stroke-width': 1.5 }, E.svg);
  { const t = svgEl('text', { x: X(PREV[f]), y: E.Y(p.total) - 9, 'font-size': 10.5, 'text-anchor': 'middle', fill: 'var(--muted)' }, E.svg); t.textContent = 'earlier'; }
  { const t = svgEl('text', { x: X(BUILT[f]) + 5, y: E.t + 12, 'font-size': 10.5, 'font-weight': 600, fill: 'var(--ink)' }, E.svg); t.textContent = 'as built'; }
  // --- daylight chart
  const D = mk(150, 14, 26, 1, 'share of the zone', []);
  D.svg.setAttribute('aria-label', `${FACE_NAME[f]} facade: daylight autonomy and sunlight exposure against openness`);
  for (const v of [0, .5, 1]) { svgEl('line', { x1: l, x2: W - r, y1: D.Y(v), y2: D.Y(v), stroke: 'var(--line)' }, D.svg);
    const tx = svgEl('text', { x: l - 6, y: D.Y(v) + 4, 'font-size': 10.5, 'text-anchor': 'end', fill: 'var(--muted)' }, D.svg); tx.textContent = v * 100 + '%'; }
  // thresholds
  svgEl('line', { x1: l, x2: W - r, y1: D.Y(M.OPT.SDA_MIN), y2: D.Y(M.OPT.SDA_MIN), stroke: 'var(--glass)', 'stroke-width': 1, 'stroke-dasharray': '1 3' }, D.svg);
  svgEl('line', { x1: l, x2: W - r, y1: D.Y(M.OPT.ASE_MAX), y2: D.Y(M.OPT.ASE_MAX), stroke: 'var(--accent)', 'stroke-width': 1, 'stroke-dasharray': '1 3' }, D.svg);
  path(D.svg, D.Y, 'sda', 1, { stroke: 'var(--glass)', 'stroke-width': 2.5 });
  path(D.svg, D.Y, 'ase', 1, { stroke: 'var(--accent)', 'stroke-width': 2, 'stroke-dasharray': '6 3' });
  path(D.svg, D.Y, 'over', 1, { stroke: 'var(--heat-2)', 'stroke-width': 2, 'stroke-dasharray': '2 3' });
  { const q = rows.find((z) => z.sda >= .95) || rows[rows.length - 1]; const t = svgEl('text', { x: X(q.P) + 6, y: D.Y(1) + 12, 'font-size': 10.5, fill: 'var(--ink)' }, D.svg); t.textContent = 'sDA ≥ 55% needed'; }
  { const t = svgEl('text', { x: W - r - 2, y: D.Y(Math.max(last.ase, .1)) - 5, 'font-size': 10.5, 'text-anchor': 'end', fill: 'var(--ink)' }, D.svg); t.textContent = 'ASE ≤ 10% allowed'; }
  svgEl('line', { x1: X(BUILT[f]), x2: X(BUILT[f]), y1: D.t, y2: D.t + D.ih, stroke: `var(${FACE_VAR[f]})`, 'stroke-width': 2 }, D.svg);
  for (const v of [.1, .2, .3, .4, .5, .6]) { const tx = svgEl('text', { x: X(v), y: 150 - 8, 'font-size': 10.5, 'text-anchor': 'middle', fill: 'var(--muted)' }, D.svg); tx.textContent = Math.round(v * 100) + '%'; }
  card.appendChild(E.svg); card.appendChild(D.svg);
  // verdict
  const lim = o.limit === 'over' ? `Above ${pc(o.hi, 1)} more than 10% of the zone goes over 3000 lux for 10% of office hours (over-lit glare). Direct sun never limits this face: the slab edge stops the high north sun.`
    : `Above ${pc(o.hi, 1)} the low ${f === 'S' ? 'winter' : f === 'E' ? 'morning' : 'afternoon'} sun lands on desks for more than 250 h a year.`;
  const choice = o.objective === 'daylight' ? `Set to the glare-free maximum, <b style="color:var(--ink)">${o.target}%</b>, for the most daylight` : `Lowest energy inside the glare-free range at <b style="color:var(--ink)">${o.target}%</b>`;
  const pp = document.createElement('p');
  pp.innerHTML = `Below ${pc(o.lo, 1)} the zone fails sDA and runs on electric light. ${lim} ${choice}; built at ${pc(BUILT[f])}: sDA ${pc(b.sda, 0)}, ASE ${pc(b.ase, 0)}, over-lit ${pc(b.over, 0)}, ${b.total.toFixed(1)} kWh/m²·yr. Earlier value ${pc(PREV[f])}: sDA ${pc(p.sda, 0)}, ASE ${pc(p.ase, 0)}.`;
  card.appendChild(pp);
  // hover: crosshair on both charts + tooltip
  const tip = $('tip');
  const guides = [E, D].map((c) => svgEl('line', { x1: 0, x2: 0, y1: c.t, y2: c.t + c.ih, stroke: 'var(--ink)', 'stroke-width': 1, opacity: 0, 'pointer-events': 'none' }, c.svg));
  for (const c of [E, D]) {
    const hit = svgEl('rect', { x: l, y: 0, width: iw, height: c.svg.viewBox.baseVal.height, fill: 'transparent' }, c.svg);
    hit.addEventListener('pointermove', (e) => {
      const rc = c.svg.getBoundingClientRect(); const x = (e.clientX - rc.left) * W / rc.width;
      const P = Math.max(x0, Math.min(x1, x0 + (x - l) / iw * (x1 - x0)));
      const q = rows.reduce((a, z) => Math.abs(z.P - P) < Math.abs(a.P - P) ? z : a);
      guides.forEach((g) => { g.setAttribute('x1', X(q.P)); g.setAttribute('x2', X(q.P)); g.setAttribute('opacity', .5); });
      tip.textContent = `${FACE_NAME[f]} ${pc(q.P)} open (Ø${Math.round(q.d * 1000)}) · total ${q.total.toFixed(1)} · cooling ${q.cool.toFixed(1)} · light ${q.light.toFixed(1)} kWh/m² · sDA ${pc(q.sda, 0)} · ASE ${pc(q.ase, 0)}`;
      tip.hidden = false; tip.style.left = Math.max(8, Math.min(e.clientX + 14, innerWidth - 560)) + 'px'; tip.style.top = (e.clientY + 16) + 'px';
    });
    hit.addEventListener('pointerleave', () => { guides.forEach((g) => g.setAttribute('opacity', 0)); tip.hidden = true; });
  }
  return card;
}

function drawAll() {
  drawSunPath(); drawSections(); updateSun(); drawHeat(); drawMonthly();
}

computeHM();
drawKeyPlan(); drawStats(); setupControls(); setupTips();
route();
// redraw canvases on theme change
const mq = matchMedia('(prefers-color-scheme: dark)');
const redraw = () => { if (drawn) { updateSun(); drawHeat(); } };
mq.addEventListener?.('change', redraw);
new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
})();
