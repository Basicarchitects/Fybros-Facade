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

## Status
- P1 massing / glazing / site / camera ✔
- P2 real holes + materials ✔ (swatches ΔE2000 ≤ 5 vs reference)
- P3 graded apertures ✔ (preset "F3 Graded N→W": 0 ligament violations, max neighbour Δd 7.2 %)
- P4 curved zones, P5 canopy blend, P6 exports — pending

## Known gaps
- Wordmark is a placeholder font (TODO: `public/assets/logo.svg`).
- Faint diagonal shading lines inside curved corner panels with large holes (triangulation) — to fix.
- HDRI: Poly Haven "Kloofendal 48d Partly Cloudy (Pure Sky)", CC0.
