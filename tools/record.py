"""Headless walkthrough recorder (F7).

Opens the app in ?record=1 mode, renders every frame deterministically through
window.__renderFrame(i) (time = i / fps, never real time), writes frame_00001.png …,
checks the sequence, then encodes it with tools/encode.ps1 (ffmpeg, H.264 MP4).

Usage:
  .venv/Scripts/python -I tools/record.py --preset tour                 # full tour, native length
  .venv/Scripts/python -I tools/record.py --preset approach --duration 10
Options: --fps 30 --size 1920x1080 --building canopyBlend --mb (motion blur) --hq --spp 64
         --url http://localhost:5173 (a dev server is started if none is running) --no-encode
Writes out/walkthrough/<preset>_<len>s/{frame_*.png, walkthrough_1080p.mp4, report.json}
"""
import argparse
import base64
import hashlib
import json
import math
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent


def server_up(url: str) -> bool:
    try:
        urllib.request.urlopen(url, timeout=2)
        return True
    except Exception:
        return False


def start_server(url: str):
    if server_up(url):
        return None
    npx = shutil.which("npx.cmd") or shutil.which("npx") or r"C:\Program Files\nodejs\npx.cmd"
    p = subprocess.Popen([npx, "vite", "--port", "5173", "--strictPort"], cwd=ROOT,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(120):
        if server_up(url):
            return p
        time.sleep(0.5)
    p.kill()
    raise SystemExit("dev server did not start")


def probe_mp4(mp4: Path) -> dict:
    """Decodes the whole MP4 and counts frames (imageio-ffmpeg ships no ffprobe)."""
    ff = shutil.which("ffmpeg")
    if not ff:
        import imageio_ffmpeg
        ff = imageio_ffmpeg.get_ffmpeg_exe()
    r = subprocess.run([ff, "-hide_banner", "-i", str(mp4), "-map", "0:v:0", "-f", "null", "-"],
                       capture_output=True, text=True)
    err = r.stderr
    frames = None
    for line in err.replace("\r", "\n").splitlines():
        if line.startswith("frame="):
            frames = int(line.split("frame=")[1].split()[0])
    # only the Input section describes the MP4 (the rest is ffmpeg's own null output)
    lines = err.splitlines()
    i0 = next((k for k, l in enumerate(lines) if l.startswith("Input #0")), 0)
    i1 = next((k for k, l in enumerate(lines) if l.startswith(("Stream mapping", "Output #0"))), len(lines))
    inp = lines[i0:i1]
    stream = next((l.strip() for l in inp if "Video:" in l), "")
    meta = [l.strip() for l in inp if l.strip().lower().startswith(("encoder", "title", "comment", "creation_time", "handler_name", "major_brand"))]
    return {"frames": frames, "stream": stream, "metadata_tags": meta}


def smoothness(samples: list, fps: int) -> dict:
    """Per-frame camera speed (eye and look target) and the largest frame-to-frame speed change."""
    def speeds(off):
        v = []
        for a, b in zip(samples, samples[1:]):
            v.append(math.dist(a[off:off + 3], b[off:off + 3]) * fps)
        return v
    out = {}
    for name, off in (("eye", 0), ("target", 3)):
        v = speeds(off)
        if len(v) < 2:
            continue
        mean = sum(v) / len(v)
        jumps = [abs(b - a) for a, b in zip(v, v[1:])]
        k = max(range(len(jumps)), key=jumps.__getitem__)
        out[name] = {"mean_mps": round(mean, 3), "max_mps": round(max(v), 3),
                     "max_accel_mps2": round(max(jumps) * fps, 3), "at_frame": k + 1,
                     "max_jump_vs_mean": round(max(jumps) / mean, 4) if mean else 0}
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--preset", default="tour", choices=["approach", "orbit", "rise", "tour"])
    ap.add_argument("--duration", type=float, default=0)
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--size", default="1920x1080")
    ap.add_argument("--building", default="curvesSwoop", help="building preset (F1–F5)")
    ap.add_argument("--mb", action="store_true", help="motion blur (accumulated subframes)")
    ap.add_argument("--sub", type=int, default=8)
    ap.add_argument("--hq", action="store_true", help="path traced frames")
    ap.add_argument("--spp", type=int, default=64)
    ap.add_argument("--url", default="http://localhost:5173")
    ap.add_argument("--out", default="")
    ap.add_argument("--gpu", default="d3d11", help="ANGLE backend: d3d11 (GPU) or swiftshader")
    ap.add_argument("--no-encode", action="store_true")
    a = ap.parse_args()
    w, h = (int(x) for x in a.size.lower().split("x"))

    srv = start_server(a.url)
    st = base64.urlsafe_b64encode(json.dumps({"preset": a.building}).encode()).decode().rstrip("=")
    q = f"record=1&preset={a.preset}&fps={a.fps}&duration={a.duration}&w={w}&h={h}&spp={a.spp}&sub={a.sub}"
    q += "&mb=1" if a.mb else ""
    q += "&hq=1" if a.hq else ""
    args = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] if a.gpu == "swiftshader" else \
        [f"--use-angle={a.gpu}", "--enable-gpu", "--ignore-gpu-blocklist"]
    t0 = time.time()
    with sync_playwright() as p:
        b = p.chromium.launch(args=args)
        pg = b.new_page(viewport={"width": 1280, "height": 800})
        pg.on("console", lambda m: m.type == "error" and print("  [page]", m.text, file=sys.stderr))
        pg.goto(f"{a.url}/?{q}#s={st}")
        pg.wait_for_function("window.__ready === true && !!window.__renderFrame && !!window.__walkInfo", timeout=300_000)
        gpu = pg.evaluate("""() => { const g = document.createElement('canvas').getContext('webgl2');
            const e = g && g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; }""")
        info = pg.evaluate("window.__walkInfo")
        clip = pg.evaluate("window.__walkClip()")
        samples = pg.evaluate("window.__walkSamples()")
        n = info["frames"]
        dur = info["duration"]
        out = Path(a.out) if a.out else ROOT / "out" / "walkthrough" / f"{a.preset}_{round(dur)}s"
        out.mkdir(parents=True, exist_ok=True)
        for f in out.glob("frame_*.png"):
            f.unlink()
        print(f"{a.preset}: {n} frames ({dur:.2f} s @ {a.fps} fps) {w}x{h} · renderer: {gpu}")
        if clip:
            print("  clip warnings:", *clip, sep="\n    ")
        hashes = []
        for i in range(n):
            url = pg.evaluate("i => window.__renderFrame(i)", i)
            data = base64.b64decode(url.split(",", 1)[1])
            (out / f"frame_{i + 1:05d}.png").write_bytes(data)
            hashes.append(hashlib.md5(data).hexdigest())
            if i % 30 == 0 or i == n - 1:
                el = time.time() - t0
                print(f"  frame {i + 1}/{n}  {el:.0f} s", flush=True)
        b.close()
    if srv:
        srv.kill()

    files = sorted(out.glob("frame_*.png"))
    dup = [i + 1 for i in range(1, len(hashes)) if hashes[i] == hashes[i - 1]]
    expected = round(dur * a.fps)
    report = {
        "preset": a.preset, "building": a.building, "fps": a.fps, "duration_s": dur, "size": [w, h],
        "renderer": gpu, "frames_expected": expected, "frames_written": len(files),
        "consecutive_duplicates": dup, "unique_frames": len(set(hashes)),
        "smoothness": smoothness(samples, a.fps),
        "yaw_peak_deg_s": round(info["maxYawRate"], 2), "yaw_limited_fraction": round(info["yawLimited"], 4),
        "clip_warnings": clip, "render_seconds": round(time.time() - t0, 1),
    }
    if not a.no_encode:
        mp4 = out / f"walkthrough_{h}p.mp4"
        subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(ROOT / "tools" / "encode.ps1"),
                        "-Frames", str(out), "-Out", str(mp4), "-Fps", str(a.fps)], check=True)
        report["mp4"] = str(mp4)
        report["mp4_bytes"] = mp4.stat().st_size
        report["mp4_probe"] = probe_mp4(mp4)
    (out / "report.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))
    ok = len(files) == expected == n and not dup and (a.no_encode or report["mp4_probe"]["frames"] == expected)
    print("ACCEPT" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
