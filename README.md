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
| F3 Graded · N+S large, E+W small | one hole per cell everywhere (seamless); mirrored bloom on the north and south faces (Ø1000) grading geometrically to Ø350 at the east and west face centres; openness N 31 % · S 30 % · E 8.5 % · W 8.4 % |
| F4 Curves · soft arch / asymmetric swoop / wave | Zones A and B as G2 curves (min radius ≥ 2.3 m) |
| F5 Canopy blended | the skin dips to a level peel line and rolls out into the canopy as one surface |

## Exports (GUI → Export)
- **GLB** for Rhino: one node per element, layers = Site / Massing / Glazing / Skin / CurveEdges / Canopy / Signage, named materials, asset block cleaned (no generator).
- **OBJ + MTL**: `g <Layer>` groups → use Rhino's "import OBJ groups as layers".
- **PNG** 1920×1080 of the current view.
- `tools/check_export.py --preset canopyBlend` exports headless and checks: watertight 50 mm panel shells, consistent winding, no degenerate faces, zero metadata hits.

## Status
- P1 massing / glazing / site / camera ✔
- P2 real holes + materials ✔ (swatches ΔE2000 ≤ 5 vs reference)
- P3 graded apertures ✔ (N+S bloom: 0 ligament violations, max neighbour Δd 7.5 %)
- P4 curved zones ✔ (3 presets, κ = 0 at joins, curvature comb)
- P5 canopy blend ✔
- P6 exports ✔

## Known gaps
- Wordmark is a placeholder font (TODO: `public/assets/logo.svg`).
- OBJ export is large (~145 MB with all holes); GLB (~35 MB) is the recommended Rhino route.
- Orbit view: damped, pivots on the building, cannot go below ground.
- HDRI: Poly Haven "Kloofendal 48d Partly Cloudy (Pure Sky)", CC0.
