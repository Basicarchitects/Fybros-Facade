"""Capture the Openness study panel: python tools/openness_shot.py OUT_DIR [preset]"""
import base64, json, sys
from playwright.sync_api import sync_playwright
h = lambda st: base64.urlsafe_b64encode(json.dumps(st).encode()).decode().rstrip('=')
with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--use-angle=d3d11'])
    pg = b.new_page(viewport={'width': 1600, 'height': 1400}, device_scale_factor=2)
    pg.goto('http://localhost:5173/?view=master#s=' + h({'preset': sys.argv[2] if len(sys.argv) > 2 else 'anjali2', 'view': 'master'}))
    pg.wait_for_function('window.__ready === true', timeout=180_000)
    pg.click('.open-toggle'); pg.wait_for_timeout(1500)
    pg.locator('.wt.openness').screenshot(path=sys.argv[1] + '/openness.png')
    b.close()
