"""Compose the options booklet PDF from tools/options_pdf.py renders + openness.png.
usage: python tools/compose_options.py DIR OUT.pdf [jaali]"""
import sys
from PIL import Image, ImageDraw, ImageFont

O, OUT = sys.argv[1], sys.argv[2]
W, M, gap, lab = 4961, 150, 60, 110
F = lambda s, b=False: ImageFont.truetype('C:/Windows/Fonts/' + ('arialbd.ttf' if b else 'arial.ttf'), s)
OPTS = [('anjali2', 'Fillet option 2', 'Filleted corners, curved panel edges at the stair'),
        ('anjali3', 'Fillet option 3', 'L4 cutout ends in a rounded nose · glass canopy on steel rods'),
        ('anjali2_glass', 'Fillet option 2 · glass canopy', 'Glass canopy hung on rods from the facade steel'),
        ('curvesWave', 'Wave', 'Curved skin edges · wave'),
        ('curvesArch', 'Soft arch', 'Curved skin edges · soft arch'),
        ('curvesSwoop', 'Asymmetric swoop', 'Curved skin edges · asymmetric swoop')]
JAALI = len(sys.argv) > 3 and sys.argv[3] == 'jaali'
if JAALI:   # GRC jaali booklet: (preset, title, subtitle); open % from the built geometry (tools: applyApertures)
    import json
    OPTS = [tuple(o) for o in json.load(open(f'{O}/opts.json', encoding='utf8'))]
RIGHT = [('side', 'Side view · north'), ('back', 'Back view · west')] + ([('detail', 'Close-up · north panels')] if JAALI else [])
n = len(RIGHT)
a, Cw = 16 / 9, W - 2 * M
Lh = int((n * (Cw - gap) / a + n * lab + (n - 1) * gap - lab) / (n + 1))   # corner height = the stacked right views
Lw = int(Lh * a); Rw = Cw - gap - Lw; Rh = int(Rw / a)
top = M + 260; H = top + Lh + lab + M


def page(title, sub, n):
    p = Image.new('RGB', (W, H), 'white'); d = ImageDraw.Draw(p)
    d.text((M, M - 20), title, font=F(110, True), fill='#222'); d.text((M, M + 110), sub, font=F(60), fill='#666')
    d.text((W - M, M + 110), f'FYBROS Chennai · facade options · {n}', font=F(45), fill='#999', anchor='rs')
    d.line((M, M + 210, W - M, M + 210), fill='#c96a3b', width=8)
    return p, d


pages = []
for i, (k, t, s) in enumerate(OPTS):
    p, d = page(t, s, i + 1)
    p.paste(Image.open(f'{O}/{k}_corner.png').resize((Lw, Lh), Image.LANCZOS), (M, top))
    d.text((M, top + Lh + 20), 'Corner view', font=F(50, True), fill='#444')
    y = top
    for v, l in RIGHT:
        p.paste(Image.open(f'{O}/{k}_{v}.png').resize((Rw, Rh), Image.LANCZOS), (M + Lw + gap, y))
        d.text((M + Lw + gap, y + Rh + 20), l, font=F(50, True), fill='#444')
        y += Rh + gap + lab
    pages.append(p)
from pathlib import Path
if Path(f'{O}/openness.png').exists():   # openness study page (options booklet only)
  im = Image.open(f'{O}/openness.png'); oh = H - top - M; r = oh / im.height
  im = im.resize((int(im.width * r), oh), Image.LANCZOS)
  p, d = page('Openness study', 'Chennai typical year · glare-free openness per facade (Fillet option 2 as built)', len(OPTS) + 1)
  p.paste(im, ((W - im.width) // 2, top)); pages.append(p)
pages[0].save(OUT, save_all=True, append_images=pages[1:], resolution=300)
for n in (0, 3)[:len(pages)]:
    pages[n].resize((1240, int(H * 1240 / W))).save(f'{O}/prev{n}.png')
print(OUT, W, H)
