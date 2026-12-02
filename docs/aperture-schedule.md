# Fybros Chennai: aperture schedule per facade

**Rule:** the aperture size cannot change within a facade (construction feasibility). Each facade therefore has
**one** aperture size. Corner panels take the size of the short face they turn from: the two east corners use
the east size and the two west corners use the west size.

**Required openness** is the open area as a % of skin panel area. It comes from the F4 sun/heat study
(`docs/analysis`): large openings on the long north and south faces for daylight and views (the slab edge
blocks the high sun there), small openings on the short east and west faces to cut low-angle sun and heat.

**Achieved** values are measured on the built model. They use the trimmed panel outlines, leave out holes cut off at
the trim edges, and leave out the open L4 terrace band. Sizes are rounded up to a 25 mm tool step, so each facade
meets or exceeds its requirement.

## Recommended scheme: F3, one size per facade (circular holes)

| Facade | Aperture | No. of apertures | Skin panel area | Open area | Required openness | Achieved openness | Status |
|---|---|---|---|---|---|---|---|
| North (long face, +x) | Ø800 | 205 | 315.6 m² | 101.9 m² | 31 % | **32.3 %** | OK |
| South (long face) | Ø775 | 288 | 425.9 m² | 134.3 m² | 30 % | **31.5 %** | OK |
| East (signage face + 2 corners) | Ø400 | 151 | 220.3 m² | 18.8 m² | 8.5 % | **8.5 %** | OK |
| West (back face + 2 corners) | Ø400 | 146 | 214.5 m² | 18.1 m² | 8.4 % | **8.5 %** | OK |
| **Total** | 3 sizes | 790 | 1176.3 m² | 273.1 m² | | 23.2 % | |

Grid: one aperture per cell, about 1.19 m × 1.22 m (3 apertures per 3.6 m panel), 40 mm minimum ligament.

## F4 options (curved zones): one size per facade

| Option | North | South | East | West | Achieved N / S / E / W (%) |
|---|---|---|---|---|---|
| F4 soft arch / swoop, F5 canopy blend | Ø800 | Ø775 | Ø425 | Ø400 | 31.2–31.4 / 31.5 / 9.2 / 8.4–8.5 |
| F4 wave (circles) | Ø800 | Ø775 | Ø425 | Ø400 | 31.7 / 31.4 / 9.6 / 8.4 |
| F4 wave, hexagons | 875 | 850 | 450 | 450 | 31.1 / 31.6 / 9.0 / 8.9 |
| F4 wave, triangles / diamonds | 1025 | 950 | 500 | 500 | 32.2 / 30.4 / 8.5 / 8.4 |
| F4 wave, irregular rectangles | 850 | 800 | 450 | 425 | 31.2 / 30.5 / 9.4 / 8.6 |
| F4 wave, barcode slots | 850 | 775 | 425 | 400 | 32.0 / 30.1 / 9.4 / 8.5 |
| F4 wave, split rectangles | 800 | 750 | 475 | 475 | 33.0 / 30.7 / 11.4 / 11.2 |

Non-circular shapes give their overall width (mm). Every option meets the required openness on all four facades.
On the F5 canopy, the holes keep the north size and become fewer toward the tip.

## For reference: existing measured design (baseline)

| Facade | Apertures | Openness |
|---|---|---|
| North | Ø1000 | 50.2 % |
| South | Ø300 | 43.4 % |
| East | Ø150 (face), Ø300 (corners) | 44.1 % |
| West | Ø150 (face), Ø300 (corners) | 43.9 % |

The baseline lets in roughly 1.5× (north/south) to 5× (east/west) the open area the study requires, so the
east and west glass takes the most low-angle sun and heat.

*Values from `tools/openness_report.ts` (headless, same geometry as the viewer and the exports).*
