"""Options booklet: realistic renders (corner / side / back) per preset + openness study page -> PDF.
usage: python tools/options_pdf.py OUT_DIR [preset ...]   (dev server on :5173)"""
import base64, json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

VIEWS = {   # name: (position, target, fov)
    'corner': ([72.15, 19.117, 0.737], [41.755, 14.923, -24.926], 27.01),   # = master camera
    'side':   ([82.0, 14.0, -42.5], [22.5, 12.0, -42.5], 34.0),            # north face
    'back':   ([32.0, 15.0, -112.0], [22.5, 12.0, -43.0], 32.0),           # west (back) face
    'detail': ([38.0, 9.0, -36.0], [27.0, 9.0, -40.0], 40.0),             # close-up of the north panels (jaali)
}
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
presets = sys.argv[2:]
h = lambda st: base64.urlsafe_b64encode(json.dumps(st).encode()).decode().rstrip('=')

with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--use-angle=d3d11'])
    pg = b.new_page(viewport={'width': 1600, 'height': 900})
    for p in presets:
        pg.goto('about:blank')
        pg.goto('http://localhost:5173/?view=master#s=' + h({'preset': p, 'view': 'master', 'style': 'realistic', 'environment': True}))
        pg.wait_for_function('window.__ready === true && !!window.__cam', timeout=180_000)
        pg.wait_for_timeout(3000)
        for v, (pos, tgt, fov) in VIEWS.items():
            pg.evaluate("""([p,t,f]) => { const c = window.__cam; c.position.set(...p); c.fov = f; c.lookAt(...t); c.updateProjectionMatrix(); }""", [pos, tgt, fov])
            pg.wait_for_timeout(1500)
            url = pg.evaluate("window.__fybrosExport('png', false)")
            (out / f'{p}_{v}.png').write_bytes(base64.b64decode(url.split(',', 1)[1]))
            print(p, v, flush=True)
    b.close()
