# Fybros Chennai: aperture schedule per facade

**Rule:** the aperture size cannot change within a facade (construction feasibility). Each facade therefore has
**one** aperture size. Corner panels take the size of the short face they turn from: the two east corners use
the east size and the two west corners use the west size.

**Required openness** is the open area as a % of skin panel area. It comes from the per-facade openness study,
built into the web app (**◐ Openness study** panel, `src/model/openness.ts`). Each facade is swept from 2 % to 70 % open
over a Chennai typical year, and the 4.5 m office zone behind it is tested at each step. A facade is **glare-free** when
it passes all three daylight tests:

- **Daylight:** sDA 300 lux / 50 % covers at least 55 % of the zone (LEED v4 / IGBC).
- **Direct sun:** ASE 1000 lux / 250 h stays at or below 10 % of the zone.
- **Over-lit glare:** no more than 10 % of the zone exceeds 3000 lux for 10 % or more of office hours.

Energy (cooling + lighting, COP 3.2, 7.5 W/m², dimming to 500 lux) is shown for information only, because HVAC covers it.

- **North** is set to the **largest glare-free openness**, for the most glare-free daylight. Direct sun barely reaches the
  north zone (the slab edge cuts it), so the limit is over-lit glare at 50.5 %.
- **South, east and west** let direct sun in, so they stay at the low-energy point inside their glare-free range.

| Facade | Glare-free range | Set to | Why | What stops it opening further |
|---|---|---|---|---|
| North | 11.5–50.5 % | **≈ 50 %** | Maximum glare-free daylight | Over-lit glare (> 3000 lux) |
| South | 10.5–19.0 % | 17.5 % | Lowest energy inside the range | Low winter sun (ASE) above 19 % |
| East | 11.5–24.5 % | 16.5 % | Lowest energy inside the range | Morning sun (ASE) above 24.5 % |
| West | 11.5–16.5 % | 16.5 % | Lowest energy inside the range | Afternoon sun (ASE) above 16.5 % |

Required values in the tool: **N 49 · S 17 · E 15.5 · W 15.5 %**. These are set back slightly so that the sizes,
rounded up, stay inside each range. The panel's "Max daylight" toggle would take S / E / W up to 19 / 24.5 / 16.5 %.

**Achieved** values are measured on the built model. They use the trimmed panel outlines, leave out holes cut off at
the trim edges, and leave out the open L4 terrace band. Sizes are rounded up to a 25 mm tool step, so each facade
meets or exceeds its requirement.

## Recommended scheme: F3, one size per facade (circular holes)

| Facade | Aperture | No. of apertures | Skin panel area | Open area | Required openness | Achieved openness | Status |
|---|---|---|---|---|---|---|---|
| North (long face, +x) | Ø1000 | 204 | 315.6 m² | 158.4 m² | 49 % | **50.2 %** | Glare-free max |
| South (long face) | Ø575 | 288 | 425.9 m² | 73.9 m² | 17 % | **17.4 %** | Glare-free |
| East (signage face + 2 corners) | Ø550 | 148 | 220.3 m² | 34.8 m² | 15.5 % | **15.8 %** | Glare-free |
| West (back face + 2 corners) | Ø550 | 146 | 214.5 m² | 34.3 m² | 15.5 % | **16.0 %** | Glare-free |
| **Total** | 3 sizes | 786 | 1176.3 m² | 301.4 m² | | 25.6 % | |

North Ø1000 is the same size as the existing measured design. Grid: one aperture per cell, about 1.19 m × 1.22 m
(3 apertures per 3.6 m panel), 40 mm minimum ligament.

## F4 options (curved zones): one size per facade

| Option | North | South | East | West | Achieved N / S / E / W (%) |
|---|---|---|---|---|---|
| F4 soft arch / swoop, F5 canopy blend | Ø1025 | Ø575 | Ø575 | Ø550 | 50.0–50.3 / 17.3 / 16.8–16.9 / 15.9 |
| F4 wave (circles) | Ø1025 | Ø575 | Ø550 | Ø550 | 50.0 / 17.3 / 15.9 / 15.8 |
| F4 wave, hexagons | 1100 | 625 | 600 | 600 | **47.6** / 17.1 / 15.7 / 15.7 |
| F4 wave, triangles / diamonds | 1100 | 725 | 700 | 700 | **36.7** / 17.7 / 16.4 / 16.5 |
| F4 wave, irregular rectangles | 1100 | 600 | 600 | 575 | 49.7 / 17.2 / 16.4 / 15.5 |
| F4 wave, barcode slots | 1075 | 600 | 575 | 575 | 50.3 / 17.8 / 16.0 / 16.2 |
| F4 wave, split rectangles | 1000 | 575 | 550 | 575 | 50.6 / 17.4 / 15.6 / **16.9** |

Non-circular shapes give their overall width (mm). All options are glare-free on every facade, with three exceptions:

- **Hexagons, triangles and diamonds** hit the 1100 mm cell limit on the north face, at 47.6 % and 36.7 %. Both are
  still glare-free, but they give less daylight than the circles.
- **Split rectangles:** the north face is at 50.6 %, just over the 50.5 % limit. The west face is at 16.9 %, over the
  16.5 % limit. Pin north to 975 and west to 550 if that option goes forward.
- **F5 canopy:** the holes keep the north size and become fewer toward the tip.

### Earlier splits (superseded)

- **N 31 · S 30 · E 8.5 · W 8.4 %**, set from solar heat alone. Failed on three facades: the south failed direct sun
  (ASE 33 %), and the east and west zones failed daylight (sDA 28 %).
- **N 20 · S 17 · E 15.5 · W 15.5 %**, set from minimum energy on every face. Replaced because HVAC covers the heat, so
  north now takes the maximum glare-free daylight instead.

## For reference: existing measured design (baseline)

| Facade | Apertures | Openness |
|---|---|---|
| North | Ø1000 | 50.2 % |
| South | Ø300 | 43.4 % |
| East | Ø150 (face), Ø300 (corners) | 44.1 % |
| West | Ø150 (face), Ø300 (corners) | 43.9 % |

North already matches the glare-free maximum (Ø1000). South, east and west let in about 2.5× to 3× the glare-free
limit, so their zones get direct-sun glare (ASE) and the most low-angle heat.

*Values from `tools/openness_report.ts` (headless, same geometry as the viewer and the exports).*
