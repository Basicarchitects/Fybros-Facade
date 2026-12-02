# Fybros Facade — parametric model

Browser-based parametric replica of the Fybros Chennai perforated-skin office block, with design edits
(graded apertures, curved zones, canopy blend). Runs locally; exports go back to Rhino.

## Run (Windows)
```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup.ps1   # Python tooling (.venv, playwright)
npm install
npm run dev                                                  # http://localhost:5173
```

## Structure
- `src/model/config.ts` — single typed `BuildingConfig`; every value tagged **M** (measured from the source OBJ) or **A** (assumed). Frame = source OBJ in metres (y up).
- `src/geometry/buildBuilding.ts` — the one pure geometry function; viewer, exports and checks all use it.
- `src/geometry/perimeter.ts` — unrolled facade coordinates (u along the perimeter incl. curved corners, y = height).
- `src/geometry/apertureField.ts` — F3 graded hole field (north → west, vertical, around, radial), ligament + neighbour-Δd checks.
- `tools/compare.py` — master-view render vs `public/ref/master.png` (SSIM, edges, silhouette IoU, ΔE swatches).
- `tools/solve_camera.mjs` — solves the master camera from 2D↔3D correspondences.

## Orientation
North = the long face with the Ø1000 holes (+x). West = back face (−z), east = signage face, south = left face.

## Presets
| Preset | What it shows |
|---|---|
| Baseline | measured replica (per-face hole types, rectilinear trims, white slab canopy) |
| F3 One size per facade · N large, S/E/W small | one hole per cell everywhere; **one aperture size per facade** (construction: the size cannot change within a facade), sized from the required openness: N Ø1000 · S Ø575 · E Ø550 · W Ø550 → N 50.2 % · S 17.4 % · E 15.8 % · W 16.0 % (required 49 / 17 / 15.5 / 15.5 %, from the glare-free openness study). See `docs/aperture-schedule.md` |
| F4 Curves · soft arch / asymmetric swoop / wave | Zones A and B as G2 curves (min radius ≥ 2.3 m) |
| F5 Canopy blended | the skin dips to a level peel line and rolls out into the canopy as one surface |

## Aperture sizing (one size per facade)
Construction rule: the aperture size cannot change within a facade. `skin.apertures.sizing = 'perFace'` (default) gives every
facade one size; corner panels take the size of the short face they turn from (FR/FL → East, BR/BL → West).
With `autoSize` on, each facade's size is solved for its **required openness** (`targetOpenness`, % of skin panel area,
from the per-facade openness study, ◐ Openness study panel: N 49 · S 17 · E 15.5 · W 15.5) and rounded **up** to the 25 mm tool step (`dRound`), so the
requirement is met. While auto-size is on, the Ø sliders show the solved sizes; dragging one switches auto-size off and uses your sizes (tick it again to re-solve). The panel shows only the sliders that act on the current mode: the Baseline (measured replica) has fixed measured holes, so tick *parametric* (or pick an F3–F5 preset) to size them. The canopy peel keeps the north size and
thins the holes out toward its tip instead of shrinking them. `sizing = 'field'` keeps the old continuous grading (concept only).
GUI → Readout shows *apertures per facade* and *open % achieved / required*.
Headless schedule for every preset:
```bash
npx esbuild tools/openness_report.ts --bundle --platform=node --outfile=tools/tmp/openness.cjs && node tools/tmp/openness.cjs
```

## Exports (GUI → Export)
- **GLB** for Rhino: one node per element, layers = Site / Massing / Glazing / Skin / CurveEdges / Canopy / Signage, named materials, asset block cleaned (no generator).
- **OBJ + MTL**: `g <Layer>` groups → use Rhino's "import OBJ groups as layers".
- **PNG** 1920×1080 of the current view.
- `tools/check_export.py --preset canopyBlend` exports headless and checks: watertight 50 mm panel shells, consistent winding, no degenerate faces, zero metadata hits.

## Walkthrough video (F7)
GUI: **▶ Walkthrough** (bottom left) → pick a preset, scrub / play, then **● Record walkthrough** (Chrome/Edge: pick a folder,
frames are written as `frame_00001.png …` with a progress bar and cancel) or **Quick WebM preview** (real time, preview only).
- Presets: 1 Approach (master camera → over the wall → under the canopy, 16 s) · 2 Corner orbit (signage corner, eye level, 14 s) ·
  3 Facade rise (crane up the north face to the Zone A curve / terrace, 14 s) · 4 Full tour (1 → 2 → 3, 59.5 s).
  Presets are built from the config (canopy, corner radius, Zone A, walls), so they follow design edits.
- Keyframes `{ t, position, target, fov, ease }` live in the URL hash. Editing (add key from current view in *free cam*, delete, reorder, times, fov, ease) turns the preset into *Custom*.
- Path: centripetal Catmull-Rom for eye and target; time → arc length is a monotone cubic per channel (eye, target, fov), so speed is continuous through keys and the clip eases in/out. Per segment: `smooth` (default), `ease in-out` (rests at both keys), `linear`.
- Max yaw rate (°/s, default 30): faster swings are rate-limited and smoothed. Clip check: warns where any geometry comes closer than 0.5 m to the eye (BVH distance, near plane 0.3 m).
- Recording is deterministic: clock paused, time = frame / fps, canvas fixed at the chosen size (default 1920×1080) whatever the window. Options: fps, duration (retimes the keys), size, motion blur (N accumulated subframes, 180° shutter), path traced (three-gpu-pathtracer, N spp; trees are not traced).
- Recording look (realistic style): N8AO, SMAA, bloom on the glass only, ACES.

Headless (renders and encodes in one go; GPU via ANGLE/D3D11, ~0.2 s per 1080p frame):
```powershell
.venv\Scripts\python -I tools/record.py --preset tour                    # out/walkthrough/tour_60s/walkthrough_1080p.mp4
.venv\Scripts\python -I tools/record.py --preset approach --duration 10  # 300 frames + checks (count, duplicates, smoothness)
powershell -ExecutionPolicy Bypass -File tools/encode.ps1 -Frames <folder>   # encode a folder recorded from the GUI
```
`encode.ps1`: H.264 High, CRF 18, yuv420p, +faststart, no metadata (uses ffmpeg on PATH, else the imageio-ffmpeg copy in .venv).
URL mode: `/?record=1&preset=tour&fps=30&duration=10&w=1920&h=1080[&mb=1&sub=8][&hq=1&spp=64]` exposes `window.__renderFrame(i)`.

## Status
- P1 massing / glazing / site / camera ✔
- P2 real holes + materials ✔ (swatches ΔE2000 ≤ 5 vs reference)
- P3 apertures ✔ one size per facade, every facade meets its required openness (all presets)
- P4 curved zones ✔ (3 presets, κ = 0 at joins, curvature comb)
- P5 canopy blend ✔
- P6 exports ✔
- P7 walkthrough video ✔ (10 s test: 300/300 frames, 0 duplicates, MP4 decodes to 300 frames)

## Known gaps
- Wordmark is a placeholder font (TODO: `public/assets/logo.svg`).
- OBJ export is large (~145 MB with all holes); GLB (~35 MB) is the recommended Rhino route.
- Orbit view: damped, pivots on the building, cannot go below ground.
- HDRI: Poly Haven "Kloofendal 48d Partly Cloudy (Pure Sky)", CC0.
