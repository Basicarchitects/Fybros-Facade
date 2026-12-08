"""Realistic day + night views (canvas screenshots incl. post FX). usage: python tools/views.py OUT_DIR"""
import base64, json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
V = {
    'corner': ([72.15, 19.117, 0.737], [41.755, 14.923, -24.926], 27.01),
    'north':  ([82.0, 14.0, -42.5], [22.5, 12.0, -42.5], 34.0),
    'aerial': ([58.0, 38.0, -8.0], [22.0, 9.0, -40.0], 40.0),
    'southwest': ([-30.0, 18.0, -95.0], [20.0, 10.0, -40.0], 38.0),
    'east':   ([22.0, 14.0, 20.0], [22.5, 11.0, -42.5], 34.0),
    'canopy': ([36.0, 3.6, -35.0], [29.0, 4.5, -45.0], 55.0),
}
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
h = lambda st: base64.urlsafe_b64encode(json.dumps(st).encode()).decode().rstrip('=')
with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--use-angle=d3d11'])
    pg = b.new_page(viewport={'width': 1920, 'height': 1080})
    pg.goto('http://localhost:5173/'); pg.wait_for_timeout(2000)
    for preset in ('ndCircle', 'ndCircleBand'):
      sig = pg.evaluate("async (p) => { const m = await import('/src/model/presets.ts'); return JSON.stringify(m.presets[p].patch); }", preset)
      for night in (False, True):
        st = {'preset': preset, 'sig': sig, 'view': 'orbit', 'style': 'realistic', 'environment': True, 'edges': False, 'night': night}
        pg.goto('about:blank'); pg.goto('http://localhost:5173/?d=new&clear=1&view=orbit&widget=1#s=' + h(st))
        pg.wait_for_function('window.__ready === true && !!window.__cam', timeout=300_000)
        pg.wait_for_timeout(4000)
        for v, (pos, tgt, fov) in V.items():
            pg.evaluate("([p,t,f]) => { const c = window.__cam; c.position.set(...p); c.fov = f; c.lookAt(...t); c.updateProjectionMatrix(); }", [pos, tgt, fov])
            pg.wait_for_timeout(2500)
            pg.locator('canvas').first.screenshot(path=str(out / f"{preset}_{'night' if night else 'day'}_{v}.png"))
            print(preset, v, night)
    b.close()
