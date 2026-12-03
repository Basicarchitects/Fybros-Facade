"""Export check: drives the running app headless, exports GLB / OBJ+MTL / PNG through the same
code path as the GUI buttons, then validates them.

  - GLB loads in trimesh; reports nodes (layers), material names, triangle counts
  - skin panels: watertight shells, consistent winding, no degenerate faces
  - metadata hygiene: no 'claude' / 'anthropic' / 'three.js' / generator strings in any export

Usage:  .venv/Scripts/python -I tools/check_export.py [--preset curvesSwoop] [--url http://localhost:5173]
Writes out/exports/fybros_<preset>.{glb,obj,mtl,png} and out/exports/check_<preset>.json
"""
import argparse
import base64
import json
import re
import sys
from pathlib import Path

import numpy as np
import trimesh
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "out" / "exports"
BANNED = re.compile(rb"claude|anthropic|three\.js|threejs|GLTFExporter|generator", re.I)


def export(url: str, preset: str) -> dict:
    h = base64.urlsafe_b64encode(json.dumps({"preset": preset}).encode()).decode().rstrip("=")
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        pg = b.new_page(viewport={"width": 1280, "height": 800})
        pg.goto(f"{url}/?widget=1&view=master#s={h}")
        pg.wait_for_function("window.__ready === true && !!window.__fybrosExport", timeout=180_000)
        glb = pg.evaluate("() => window.__fybrosExport('glb', false)")
        objm = pg.evaluate("() => window.__fybrosExport('obj', false)")
        png = pg.evaluate("() => window.__fybrosExport('png', false)")
        b.close()
    stem = OUT / f"fybros_{preset}"
    files = {
        "glb": stem.with_suffix(".glb"), "obj": stem.with_suffix(".obj"),
        "mtl": stem.with_suffix(".mtl"), "png": stem.with_suffix(".png"),
    }
    files["glb"].write_bytes(base64.b64decode(glb))
    files["obj"].write_text(objm["obj"].replace("mtllib fybros.mtl", f"mtllib {stem.name}.mtl"))
    files["mtl"].write_text(objm["mtl"])
    files["png"].write_bytes(base64.b64decode(png.split(",", 1)[1]))
    return files


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--preset", default="curvesSwoop")
    ap.add_argument("--url", default="http://localhost:5173")
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    files = export(a.url, a.preset)

    scene = trimesh.load(files["glb"], force="scene")
    meshes = {}
    for node in scene.graph.nodes_geometry:
        _, gname = scene.graph[node]
        m = scene.geometry[gname]
        meshes[node] = m
    materials = sorted({getattr(m.visual.material, "name", None) or "?" for m in meshes.values() if hasattr(m.visual, "material")})

    skin = {}
    for name, m in meshes.items():
        if name.startswith("Skin_") or name == "Canopy_SkinPeel":
            mm = m.copy()
            mm.merge_vertices()
            degenerate = int((mm.area_faces < 1e-12).sum())
            skin[name] = {
                "triangles": int(len(mm.faces)),
                "watertight": bool(mm.is_watertight),
                "winding_consistent": bool(mm.is_winding_consistent),
                "degenerate_faces": degenerate,
            }

    hygiene = {k: len(BANNED.findall(p.read_bytes())) for k, p in files.items() if k != "png"}
    png_meta = BANNED.findall(files["png"].read_bytes()[:4096])
    hygiene["png_header"] = len(png_meta)

    report = {
        "preset": a.preset,
        "files": {k: f"{p.name} ({p.stat().st_size / 1e6:.1f} MB)" for k, p in files.items()},
        "glb_nodes": len(meshes),
        "glb_triangles": int(sum(len(m.faces) for m in meshes.values())),
        "materials": materials,
        "obj_groups": sorted(set(re.findall(r"^g (\S+)", files["obj"].read_text(), re.M))),
        "skin_checks": skin,
        "metadata_hits": hygiene,
        "pass": all(v["watertight"] and v["winding_consistent"] and v["degenerate_faces"] == 0 for v in skin.values())
        and sum(hygiene.values()) == 0,
    }
    (OUT / f"check_{a.preset}.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))
    return 0 if report["pass"] else 1


if __name__ == "__main__":
    sys.exit(main())
