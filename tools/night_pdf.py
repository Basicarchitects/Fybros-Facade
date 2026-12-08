"""New 1 / New 2 day + night booklet: overall, slab/panel close-ups, wall canopy (GRC + louvre) -> PDF.
usage: python tools/night_pdf.py OUT_DIR OUT_PDF   (dev server on :5173)"""
import base64, json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw, ImageFont

OPT = {'ndCircle': 'Option 1 · New 1 round punctures', 'ndWheel': 'Option 2 · New 2 chakra wheels'}
V = {   # name: (position, target, fov)
    'corner': ([72.15, 19.117, 0.737], [41.755, 14.923, -24.926], 27.01),
    'north':  ([82.0, 14.0, -42.5], [22.5, 12.0, -42.5], 34.0),
    'slab':   ([33.5, 8.2, -37.0], [27.6, 7.2, -40.5], 38.0),       # L2 slab edge behind the north panels
    'slabup': ([31.0, 1.6, -35.0], [27.8, 6.5, -39.0], 55.0),       # from below: L1 slab, return band, panel bottom
    'canopy': ([36.0, 3.6, -35.0], [29.0, 4.5, -45.0], 55.0),
    'under':  ([29.0, 1.8, -38.6], [29.2, 5.6, -46.5], 72.0),       # inside the passage, looking up
}
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
h = lambda st: base64.urlsafe_b64encode(json.dumps(st).encode()).decode().rstrip('=')
pages = []   # (title, [files])

with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--use-angle=d3d11'])
    pg = b.new_page(viewport={'width': 1600, 'height': 900})
    pg.goto('http://localhost:5173/')
    pg.wait_for_timeout(2000)

    def shoot(preset, shade, night, views):
        sig = pg.evaluate("async (p) => { const m = await import('/src/model/presets.ts'); return JSON.stringify(m.presets[p].patch); }", preset)
        st = {'preset': preset, 'sig': sig, 'view': 'orbit', 'style': 'realistic', 'environment': True, 'edges': False, 'night': night,
              'overrides': {'canopy': {'shade': shade}}}
        pg.goto('about:blank'); pg.goto('http://localhost:5173/?view=orbit#s=' + h(st))
        pg.wait_for_function('window.__ready === true && !!window.__cam', timeout=180_000)
        pg.wait_for_timeout(3000)
        files = []
        for v in views:
            pos, tgt, fov = V[v]
            pg.evaluate("([p,t,f]) => { const c = window.__cam; c.position.set(...p); c.fov = f; c.lookAt(...t); c.updateProjectionMatrix(); }", [pos, tgt, fov])
            pg.wait_for_timeout(1500)
            url = pg.evaluate("window.__fybrosExport('png', false)")
            f = out / f"{preset}_{shade}_{'night' if night else 'day'}_{v}.png"
            f.write_bytes(base64.b64decode(url.split(',', 1)[1])); files.append(f); print(f.name, flush=True)
        return files

    for p, label in OPT.items():
        for night in (False, True):
            fs = shoot(p, 'grc', night, ['corner', 'north', 'slab', 'slabup'])
            when = 'Night' if night else 'Day'
            pages.append((f'{label} — {when} · overall', fs[:2]))
            pages.append((f'{label} — {when} · close-up: slab edge and GRC panel', fs[2:]))
    for shade, sl in (('grc', 'GRC jaali shade'), ('louvre', 'Terracotta louvres')):
        for night in (False, True):
            fs = shoot('ndCircle', shade, night, ['canopy', 'under'])
            pages.append((f"Wall canopy — {sl} — {'Night' if night else 'Day'}", fs))
    b.close()

# compose: A3 landscape-ish 4200×2970 px pages, title bar + two images stacked
W, H, M = 4200, 2970, 90
try: font = ImageFont.truetype('arial.ttf', 70); small = ImageFont.truetype('arial.ttf', 40)
except OSError: font = small = ImageFont.load_default()
imgs = []
for i, (title, fs) in enumerate(pages, 1):
    pgimg = Image.new('RGB', (W, H), 'white'); d = ImageDraw.Draw(pgimg)
    d.text((M, 60), title, fill='#1d1d1b', font=font)
    d.text((W - M - 900, 80), f'FYBROS CHENNAI · views · {i}/{len(pages)}', fill='#777', font=small)
    cw, ch = (W - 3 * M) // 2, H - 260 - M
    for k, f in enumerate(fs):
        im = Image.open(f).convert('RGB'); s = min(cw / im.width, ch / im.height)
        im = im.resize((int(im.width * s), int(im.height * s)), Image.LANCZOS)
        pgimg.paste(im, (M + k * (cw + M), 230 + (ch - im.height) // 2))
    imgs.append(pgimg)
imgs[0].save(sys.argv[2], save_all=True, append_images=imgs[1:], resolution=150)
print('pdf', sys.argv[2], len(imgs))
