"""Master-view comparison against the reference screenshot.

Renders http://localhost:5173/?widget=1&view=master at the reference size with Playwright,
then reports SSIM (grey + edge maps) and writes:
  out/<tag>.png           the render
  out/<tag>_overlay.png   50 % blend of render and reference
  out/<tag>_diff.png      edge overlay: reference edges red, render edges cyan

Usage:  .venv/Scripts/python -I tools/compare.py --tag phase1 [--style sketch] [--url http://localhost:5173]
The dev server must be running (npm run dev).
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
from skimage.feature import canny
from skimage.metrics import structural_similarity as ssim

ROOT = Path(__file__).resolve().parent.parent
REF = ROOT / "public" / "ref" / "master.png"
OUT = ROOT / "out"


def render(url: str, size: tuple[int, int], dest: Path) -> dict:
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        pg = b.new_page(viewport={"width": size[0], "height": size[1]}, device_scale_factor=1)
        pg.goto(url)
        pg.wait_for_function("window.__ready === true", timeout=120_000)
        pg.locator("canvas").screenshot(path=str(dest))
        stats = pg.evaluate("window.__stats")
        b.close()
    return stats


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--tag", default="compare")
    ap.add_argument("--style", default="sketch")
    ap.add_argument("--url", default="http://localhost:5173")
    ap.add_argument("--preset", default="baseline")
    a = ap.parse_args()
    OUT.mkdir(exist_ok=True)

    ref = Image.open(REF).convert("RGB")
    dest = OUT / f"{a.tag}.png"
    import base64
    h = base64.urlsafe_b64encode(json.dumps({"preset": a.preset}).encode()).decode().rstrip("=")
    stats = render(f"{a.url}/?widget=1&view=master&style={a.style}#s={h}", ref.size, dest)
    img = Image.open(dest).convert("RGB").resize(ref.size)

    g_ref = np.asarray(ref.convert("L"), dtype=float) / 255
    g_img = np.asarray(img.convert("L"), dtype=float) / 255
    s_grey = ssim(g_ref, g_img, data_range=1.0)
    e_ref, e_img = canny(g_ref, sigma=1.5), canny(g_img, sigma=1.5)
    # edge agreement: fraction of reference edges with a render edge within 3 px
    from scipy.ndimage import binary_dilation, distance_transform_edt
    near = binary_dilation(e_img, iterations=3)
    edge_recall = float((e_ref & near).sum() / max(e_ref.sum(), 1))
    dist = distance_transform_edt(~e_img)
    chamfer = float(dist[e_ref].mean())
    # silhouette: non-white pixels above the ground band
    sil_ref = g_ref < 0.93
    sil_img = g_img < 0.93
    iou = float((sil_ref & sil_img).sum() / max((sil_ref | sil_img).sum(), 1))

    Image.blend(ref, img, 0.5).save(OUT / f"{a.tag}_overlay.png")
    diff = np.full((*g_ref.shape, 3), 255, np.uint8)
    diff[e_ref] = (220, 30, 30)
    diff[e_img] = (0, 170, 200)
    diff[e_ref & e_img] = (20, 20, 20)
    Image.fromarray(diff).save(OUT / f"{a.tag}_diff.png")

    # colour swatches: mean colour of fixed regions, CIEDE2000 between reference and render
    from skimage.color import deltaE_ciede2000, rgb2lab
    regions = {"skin field (holes incl.)": (450, 300, 560, 420), "ground": (20, 690, 120, 740),
               "roof volume": (630, 105, 690, 125), "canopy top": (600, 565, 680, 578),
               "L1 glazing": (300, 590, 360, 630), "boundary wall": (90, 640, 150, 690)}
    sw = {}
    ra, ia = np.asarray(ref, float) / 255, np.asarray(img, float) / 255
    for k, (x0, y0, x1, y1) in regions.items():
        c_r, c_i = ra[y0:y1, x0:x1].reshape(-1, 3).mean(0), ia[y0:y1, x0:x1].reshape(-1, 3).mean(0)
        de = float(deltaE_ciede2000(rgb2lab(c_r[None, None]), rgb2lab(c_i[None, None]))[0, 0])
        hx = lambda c: "#" + "".join(f"{int(round(v * 255)):02x}" for v in c)
        sw[k] = {"ref": hx(c_r), "render": hx(c_i), "dE2000": round(de, 1), "ok": de < 8}
    report = {"swatches": sw, "ssim_grey": round(s_grey, 4), "edge_recall_3px": round(edge_recall, 4),
              "edge_chamfer_px": round(chamfer, 2), "silhouette_iou": round(iou, 4), "stats": stats}
    (OUT / f"{a.tag}_report.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
