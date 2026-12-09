"""Option 1 / Option 2 (band behind vs band over the GRC panel) booklet: overall views, band zoom-ins,
wall-canopy options (ref view along the passage), night views -> PDF.
usage: python tools/band_canopy_pdf.py OUT_DIR OUT_PDF [test]   (dev server on :5173)"""
import base64, json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw, ImageFont

OPT = {'ndCircle': ('Option 1', 'Band behind the GRC panel, 50 mm open groove'),
       'ndCircleBand': ('Option 2', 'Concrete band over the GRC panel edge, 40 mm proud')}
V = {   # name: (position, target, fov)
    'corner': ([72.15, 19.117, 0.737], [41.755, 14.923, -24.926], 27.01),
    'north':  ([82.0, 14.0, -42.5], [22.5, 12.0, -42.5], 34.0),
    'back':   ([32.0, 15.0, -112.0], [22.5, 12.0, -43.0], 32.0),
    'street': ([62.0, 1.7, -2.0], [27.0, 11.0, -36.0], 48.0),
    'band':   ([33.5, 8.2, -37.0], [27.6, 7.2, -40.5], 38.0),       # L2 band + panel edge
    'bandup': ([31.0, 1.6, -35.0], [27.8, 6.5, -39.0], 55.0),       # from below: L1 slab, band, panel bottom
    'bandz':  ([30.2, 10.6, -38.2], [27.4, 10.4, -40.2], 30.0),     # tight zoom on one band / panel joint
    'canopy': ([29.7, 1.6, -36.0], [29.3, 3.1, -52.0], 60.0),     # along the passage, ref image
    'canout': ([31.6, 5.8, -33.5], [29.2, 3.0, -46.0], 55.0),
    's2': ([78.0, 1.7, -22.0], [27.0, 12.0, -42.0], 42.0),
    's3': ([60.0, 1.7, -70.0], [25.0, 12.0, -42.0], 45.0),
    's4': ([45.0, 1.7, -15.0], [25.0, 12.0, -40.0], 55.0),
}
SHADE = {'none': 'Canopy A · glass + steel, tie rods', 'grc': 'Canopy B · GRC jaali shade under the glass',
         'louvre': 'Canopy C · terracotta louvres under the glass'}
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
TEST = len(sys.argv) > 3
h = lambda st: base64.urlsafe_b64encode(json.dumps(st).encode()).decode().rstrip('=')
pages = []   # (title, subtitle, [files])

with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--use-angle=d3d11'])
    pg = b.new_page(viewport={'width': 1600, 'height': 900})
    pg.goto('http://localhost:5173/'); pg.wait_for_timeout(2000)

    def shoot(preset, night, views, shade='none'):
        sig = pg.evaluate("async (p) => { const m = await import('/src/model/presets.ts'); return JSON.stringify(m.presets[p].patch); }", preset)
        st = {'preset': preset, 'sig': sig, 'view': 'orbit', 'style': 'realistic', 'environment': True, 'edges': False, 'night': night,
              'overrides': {'canopy': {'shade': shade, 'hang': 'rods'}}}
        pg.goto('about:blank'); pg.goto('http://localhost:5173/?view=orbit#s=' + h(st))
        pg.wait_for_function('window.__ready === true && !!window.__cam', timeout=180_000)
        pg.wait_for_timeout(3000)
        fs = []
        for v in views:
            pos, tgt, fov = V[v]
            pg.evaluate("([p,t,f]) => { const c = window.__cam; c.position.set(...p); c.fov = f; c.lookAt(...t); c.updateProjectionMatrix(); }", [pos, tgt, fov])
            pg.wait_for_timeout(1500)
            url = pg.evaluate("window.__fybrosExport('png', false)")
            f = out / f"{preset}_{shade}_{'night' if night else 'day'}_{v}.png"
            f.write_bytes(base64.b64decode(url.split(',', 1)[1])); fs.append(f); print(f.name, flush=True)
        return fs

    if TEST:
        shoot('ndCircle', False, ['canopy', 'canout', 's2', 's3', 's4']); shoot('ndCircle', True, ['canopy']); b.close(); sys.exit()

    shots = {p: {'day': shoot(p, False, ['corner', 'north', 'back', 'street', 'band', 'bandup', 'bandz']),
                 'night': shoot(p, True, ['corner', 'north', 'street', 'bandup'])} for p in OPT}
    can = {s: {'day': shoot('ndCircle', False, ['canopy', 'canout'], s), 'night': shoot('ndCircle', True, ['canopy', 'canout'], s)} for s in SHADE}
    b.close()

VN = {'corner': 'Corner view', 'north': 'North elevation view', 'back': 'Back view (west)', 'street': 'Eye level · from the street',
      'bandup': 'Eye level · looking up at the L1 band'}
for p, (o, d) in OPT.items():
    for i, v in enumerate(['corner', 'north', 'back', 'street']):
        pages.append((f'{o} · {d}', VN[v], [shots[p]['day'][i]]))
o1, o2 = (f'{OPT[p][0]} · {OPT[p][1]}' for p in OPT)
for i, v in ((4, 'band at the slab edge'), (5, 'band from below'), (6, 'zoom on one band / panel joint')):
    pages.append(('Band comparison · ' + v, f'left: {o1}   |   right: {o2}', [shots[p]['day'][i] for p in OPT]))
for s, lab in SHADE.items():
    pages.append((lab, 'Day · along the passage  |  from the drive', can[s]['day']))
for p, (o, d) in OPT.items():
    for i, v in enumerate(['corner', 'north', 'street', 'bandup']):
        pages.append((f'{o} · Night · {d}', VN[v], [shots[p]['night'][i]]))
for s, lab in SHADE.items():
    pages.append((lab + ' · Night', 'Night · along the passage  |  from the drive', can[s]['night']))

# compose: 13 × 8.5 in pages at 200 dpi, title + subtitle, one full image or two side by side
W, H, M = 2600, 1700, 70
try: tf = ImageFont.truetype('arialbd.ttf', 44); sf = ImageFont.truetype('arial.ttf', 30); ff = ImageFont.truetype('arial.ttf', 24)
except OSError: tf = sf = ff = ImageFont.load_default()
imgs = []
for n, (title, sub, fs) in enumerate(pages, 1):
    im0 = Image.new('RGB', (W, H), 'white'); d = ImageDraw.Draw(im0)
    d.text((M, 50), title, fill='#1d1d1b', font=tf); d.text((M, 112), sub, fill='#555', font=sf)
    d.text((M, H - 55), f'FYBROS Chennai · Option 1 / Option 2 + canopy · {n}/{len(pages)}', fill='#888', font=ff)
    top, bot, k = 175, H - 90, len(fs)
    cw = (W - (k + 1) * M) // k + (M if k == 1 else 0) - (M if k == 1 else 0)
    for j, f in enumerate(fs):
        im = Image.open(f).convert('RGB'); s = min(cw / im.width, (bot - top) / im.height)
        im = im.resize((int(im.width * s), int(im.height * s)), Image.LANCZOS)
        x = M + j * (cw + M) + (cw - im.width) // 2
        im0.paste(im, (x, top + (bot - top - im.height) // 2))
    imgs.append(im0)
imgs[0].save(sys.argv[2], save_all=True, append_images=imgs[1:], resolution=200)
print('pdf', sys.argv[2], len(imgs))
