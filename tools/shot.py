"""Scripted camera shots: python tools/shot.py out.png px py pz tx ty tz [fov] [w h]"""
import sys
from playwright.sync_api import sync_playwright

out, *v = sys.argv[1:]
p, t = [float(x) for x in v[:3]], [float(x) for x in v[3:6]]
fov = float(v[6]) if len(v) > 6 else 45
w, h = (int(v[7]), int(v[8])) if len(v) > 8 else (1200, 750)
with sync_playwright() as pw:
    b = pw.chromium.launch(args=["--use-angle=d3d11"])
    pg = b.new_page(viewport={"width": w, "height": h})
    import os; pg.goto("http://localhost:5173/?view=master" + os.environ.get("Q", ""))
    pg.wait_for_function("window.__ready === true && !!window.__cam", timeout=120_000)
    pg.evaluate("""([p,t,f]) => { const c = window.__cam; c.position.set(...p); c.fov = f; c.lookAt(...t);
                   c.updateProjectionMatrix(); }""", [p, t, fov])
    pg.wait_for_timeout(1500)
    pg.locator("canvas").screenshot(path=out)
    b.close()
