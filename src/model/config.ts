/**
 * Single source of truth for the Fybros facade model.
 *
 * Frame: identical to the source OBJ (SketchUp export) converted to metres.
 *   x  = across the short (signage) face        (OBJ X / 1000)
 *   y  = up                                      (OBJ Y / 1000)
 *   z  = along the long faces; front = -29.2     (OBJ Z / 1000)
 * Keeping the OBJ frame means GLB/OBJ exports drop straight back onto the Rhino/SketchUp model.
 *
 * Every value is tagged in a comment:  M = measured from 1.12.obj,  A = assumed.
 */

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

/** A profile over the unrolled skin: u = arc length along the perimeter (m), y = height (m). */
export type Profile = Vec2[];

export type HoleType = 'A' | 'B' | 'C';
export type FaceId =
  | 'front' | 'cornerFR' | 'right' | 'cornerBR'
  | 'back' | 'cornerBL' | 'left' | 'cornerFL';

export interface HoleLayout {
  /** hole diameter (m) */
  d: number;
  /** holes across one panel */
  cols: number;
  /** vertical hole pitch (m); rows per panel = round(panelHeight / pitch) */
  pitch: number;
}

export interface FaceSpec {
  id: FaceId;
  /** number of panel columns on this perimeter segment */
  cols: number;
  holeType: HoleType;
}

export type PaneSpec = number | [number, 'frost' | 'recess' | 'void'];

export interface RoundedRect {
  x0: number; x1: number; z0: number; z1: number;
  /** corner radius; per-corner override [FL, FR, BR, BL] */
  r: number | [number, number, number, number];
}

export type ViewId = 'master' | 'orbit' | 'human' | 'elevFront' | 'elevRight' | 'elevBack' | 'elevLeft' | 'plan';
export type StyleId = 'realistic' | 'diagram' | 'sketch';

export type FieldMode = "bloom" | "directional" | "vertical" | "around" | "radial";
export type Easing = "linear" | "smoothstep" | "easeIn" | "easeOut";
/** aperture outline; size d = width of the shape (fits the same cell + ligament as a circle of diameter d) */
export type ApertureShape = "circle" | "triangle" | "hexagon" | "diamond" | "rectIrregular" | "slots" | "split";

/** F3 — graded aperture field over the skin. */
/** the four facades; corner panels belong to the short face they turn from (FR/FL → E, BR/BL → W) */
export type Facade = "N" | "S" | "E" | "W";
export type PerFacade<T> = Record<Facade, T>;

export interface ApertureField {
  graded: boolean;            // false = measured per-face hole types (baseline)
  /**
   * perFace = ONE aperture size per facade (construction: the size cannot change within a facade);
   * field = size varies continuously with the field (concept only, not buildable).
   */
  sizing: "perFace" | "field";
  /** perFace: size each facade's aperture so its openness meets targetOpenness (rounded to dRound) */
  autoSize: boolean;
  /** perFace: required openness per facade, % of skin panel area (from the sun/heat study) */
  targetOpenness: PerFacade<number>;
  /** perFace, autoSize off: the aperture size of each facade (m) */
  facadeD: PerFacade<number>;
  /** perFace: fabrication step the sizes are rounded to (m) */
  dRound: number;
  mode: FieldMode;
  /** uniform = same hole grid on every panel, only diameters vary (seamless halftone); adaptive = density follows size */
  layout: "uniform" | "adaptive";
  holesAcross: number;        // uniform: holes across one panel
  rowDensity?: number;        // uniform: rows per panel relative to square cells (1 = square)
  holesAcrossNS?: number;     // uniform: holes across one N/S panel (0/undefined = same as holesAcross)
  interp: "geometric" | "linear";   // geometric = constant ratio per step (perceptually even)
  bloomCenter: Vec2;          // bloom: (u, y) of the largest holes
  bloomRadius: Vec2;          // bloom: falloff radii along u and y (m)
  bloomCore: number;          // bloom: fraction of the radius held at full size
  bloomCenterS?: number;     // bloom: u of the south (mirrored) centre; default = north centre + L/2
  bloomMirrorGain?: number;   // bloom: strength of the mirrored (south) bloom, 1 = same as north
  bloomMirror: boolean;       // bloom: second centre half the perimeter away (north + south large, east + west small)
  dMax: number;               // largest hole (m)
  dMin: number;               // smallest hole (m)
  invert: boolean;
  easing: Easing;
  steps: number;              // 0 = continuous
  minLigament: number;        // solid metal between hole and panel edge / neighbour (m)
  fill: number;               // target hole diameter / pitch
  aroundPeakU: number;        // "around": u of the largest holes
  radialCenter: Vec3;         // "radial": attractor point
  radialRadius: number;
  maxNeighbourDelta: number;  // acceptance: max relative Δd between neighbouring holes
  shape?: ApertureShape;      // undefined = circle (measured replica)
  /** GRC jaali: a lattice pattern tiled over every panel instead of the hole grid; pitch per facade from its openness target */
  jaali?: {
    enabled: boolean;
    pattern: 'petal' | 'quatrefoil' | 'star' | 'octagram' | 'hex' | 'rosette' | 'mesh' | 'circle' | 'cluster' | 'crescent' | 'scale' | 'truchet' | 'wheel' | 'phyllo' | 'halftone' | 'pill' | 'flow' | 'flap';
    /** size variation over each facade (New Design): 'rings' = concentric circles of large/small openings round the facade
     *  centre, 'flow' = soft drifting density (mesh). amp 0..1 = how much the openings shrink in the small bands, wave = band spacing (m) */
    vary?: { mode: 'rings' | 'flow'; amp: number; wave: number };
    rib: number;              // m: GRC rib between openings
    border: number;           // m: solid frame round each panel
    grad?: { d: PerFacade<number>; gap: number };   // one hole Ø per facade + clear gap, staggered (New 1)
    pitch?: Partial<PerFacade<number>>;   // m: pattern size (lattice pitch) per facade (else solved from targetOpenness)
    open?: Partial<PerFacade<number>>;    // %: opening per facade; each opening is scaled about its centre to hit it (rib = minimum rib)
    ribMin?: number;                    // m: floor for the rib when the solver thins it (default 15 mm)
    pitchMin: number; pitchMax: number;   // m: solver limits
  };
}

export type CurveShape = 'softArch' | 'swoop' | 'wave';

/** F4 — a curved replacement for a rectilinear trim zone, defined over unrolled u. */
export interface CurveZone {
  u0: number;            // start (tangent join) on the perimeter
  u1: number;            // end (tangent join)
  base: number;          // straight edge height outside the zone
  amp: number;           // peak offset from base (+ up, − down)
  shape: CurveShape;
  /** optional rise length in metres from u0 (overrides the shape's entry fraction) */
  rampIn?: number;
}

export interface MaterialSpec {
  name: string;          // exported material name
  color: string;         // sRGB hex
  roughness: number;
  metalness: number;
  opacity?: number;
}

export type PlanRect = { x0: number; x1: number; z0: number; z1: number };
/** plan beam line (grid centre) x0,z0 -> x1,z1, width w, depth d below its slab top */ type GridBeam = { x0: number; z0: number; x1: number; z1: number; w: number; d: number };

export interface BuildingConfig {
  meta: { name: string; units: 'm' };

  skin: {
    outline: RoundedRect;            // outer face of the skin
    off?: boolean;                   // plain glass facade: no GRC skin
    yBase: number;                   // bottom of row 1
    rowHeights: number[];            // bottom → top
    jointU: number;                  // vertical-joint gap between columns (along u)
    jointV: number;                  // horizontal-joint gap between rows
    thickness: number;               // panel thickness
    band?: { enabled: boolean; buffer: number; over?: boolean; proud?: number; groove?: number; thickness?: number };   // skin–glass closing band; over: on the panel edge, proud of the face; groove: open reveal GRC to band
    cornerArcDivisions: number;      // tessellation of one curved corner panel
    faces: FaceSpec[];               // perimeter order starting at the front-left tangent point
    holes: Record<HoleType, HoleLayout>;
    circleSegments: number;          // LOD for hole circles
    showHoles: boolean;
    apertures: ApertureField;
    /** Zone B — lower edge of the skin over the ground floor / entrance */
    bottomProfile: Profile;
    /** Zone A — upper edge of the skin (setback notch) */
    topProfile: Profile;
    /** unperforated open areas: no skin where a panel centre falls inside [u0,u1]×[y0,y1] */
    openings: { name: string; u0: number; u1: number; y0: number; y1: number }[];
    /** "Anjali comments": fillet the sharp corners of the Zone A/B edges and of the L4 cutout (nothing else changes) */
    fillet: { enabled: boolean; radius: number; topProfile?: Profile; minPiece?: number; minPieceDim?: number; openingU1?: number; openingRoundU1?: boolean; openingStretch?: number; openingRadius?: number; openingEnd?: 'stretch' | 'nose' | 'halfNose'; noseFillet?: number; noseU1?: number; sCurves?: [number, number][]; bottomSCurves?: [number, number][]; bottomDrop?: { u1: number; row: number } };
  };

  floors: {
    /** slab plates [bottom, top] */
    slabs: Vec2[];
    slabOutline: RoundedRect;
    /** downstand edge bands at the glass line [bottom, top] */
    bands: Vec2[];
    /** L01 slab edge band (stilt roof): ring inward from slabOutline, [bottom, top] */
    stiltBand?: { y: Vec2; width: number };
    /** 'Structure for beams.pdf' FIRST FLOOR PLAN: L01 450×450 edge beams on grids C / A (beams) and the 'RCC LUMP' (lump),
     *  a 150 strip cast onto the beams' outer faces, grid 1 → 5, both the full beam depth below L01 top of slab */
    rccLump?: { beams: { x0: number; x1: number; z0: number; z1: number }[]; lump: { x0: number; x1: number; z0: number; z1: number }[]; depth: number };
    /** floor finish thickness over each slab top (m) */
    finish?: number;
    /** 'Structure for beams.pdf' core: stair well + lift shaft (clear, slabs cut), 230 lift walls, lift roof slab top,
     *  internal RCC dog-leg stair, 100 sunk toilet panels, SL1 175 panels (thickened on the listed slab indices) */
    core?: {
      stairWell: { x0: number; x1: number; z0: number; z1: number };
      liftShaft: { x0: number; x1: number; z0: number; z1: number };
      liftMidX: number; wall: number; liftRoof: number;
      stair: { ffl: number[]; risers: number; zStart: number; landing: number; waist: number; x1: Vec2; x2: Vec2 };
      sunk: { x0: number; x1: number; z0: number; z1: number }[];
      thickPanels: { x0: number; x1: number; z0: number; z1: number }[];
      thick175: number[];
      /** roof slab: extra beams (top = terrace TOS), voids, sunk panel at its own TOC */
      roof: { beams: GridBeam[]; holes: PlanRect[]; sunk: PlanRect; sunkTop: number };
      /** stilt slab (TOS +525): beams at this top = gridBeams + these */
      stiltTop: number; stiltBeams: GridBeam[];
      mumtyBeam: { w: number; d: number };
      covers: { name: string; x: number; z: number; s: number; y: number }[];
    };
    /** spandrel zone over the listed slab indices (1 = L02): transom + spandrel glass + transom covering edge beam + slab */
    spandrel?: { slabs: number[]; transom: number; color?: string };
    /** perimeter edge beams (section ref): downstand ring just inside the glass line under each upper slab, slab top − depth */
    beams?: { enabled: boolean; width: number; depth: number };
    /** interior RC beams per 'Structure for beams.pdf' (same on L01-terrace): plan line x0,z0 -> x1,z1 (grid centre), width w, depth d below slab top */
    gridBeams?: { x0: number; z0: number; x1: number; z1: number; w: number; d: number }[];
    ceilings: Vec2[];
    glassLine: RoundedRect;          // outer face of floor glazing
    /** glazed storeys [bottom, top] */
    glazing: Vec2[];
    mullion: { width: number; depth: number };
    /** glass panes on each straight face in travel order (mm, scaled to the face): a number = clear glass,
     *  [w, 'frost'] = frosted pane in front of a column, [w, 'recess'] = solid wall set back 150, [w, 'void'] = open cutout (1350 deep).
     *  Every filleted corner is two curved panes split at 45°. */
    panes: Record<'front' | 'right' | 'back' | 'left', PaneSpec[]>;
    /** perimeter RC columns (plan boxes) behind the glass, from stilt FFL to the terrace slab */
    columns: { x0: number; x1: number; z0: number; z1: number }[];
    columnY: Vec2;
    frameLine: RoundedRect;          // line the mullions/bands sit on
  };

  top: {
    parapet: { outline: RoundedRect; y0: number; y1: number; thickness: number };
    volume: { outline: RoundedRect; y0: number; y1: number; roof?: { y: number; parapet: number } };
  };

  ground: {
    frame: RoundedRect;              // ground-floor frame line (columns + beams)
    columnSize: number;
    columnY: Vec2;
    beamY: Vec2;
    lobbyGlass: { z0: number; z1: number; y0: number; y1: number };
  };

  canopy: { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number; glass?: boolean;
    /** spider-glass roof from the boundary wall to the building slab; GRC shade (north jaali) hung flat below it. user 2026-12-07
     *  grc = shade length across the passage, gap = glass top to shade top */
    wall?: { grc: number; gap: number };
    /** user 2026-12-08: shade top measured down from the glass top (overrides wall.gap) */
    shadeDrop?: number;
    /** shade under the wall canopy: GRC jaali plates or horizontal terracotta louvres. user 2026-12-07 */
    shade: 'none' | 'grc' | 'louvre';
    /** user 2026-12-08: rods = masts + tie rods; none = masts, no rods; low = no rods, posts and jaali end at the glass level */
    hang?: 'rods' | 'none' | 'low';
    /** user 2026-12-08: vertical GRC panels on the boundary wall: north or east facade panel (hole Ø) */
    wallPanel?: 'N' | 'E' };   // user 2026-12-08: shade 'none' = glass + steel members only   // glass: hung glass canopy on tension rods

  /** F5 — canopy as a peel of the facade skin from the Zone B edge */
  canopyBlend: {
    enabled: boolean;
    u0: number; u1: number;      // extent along the facade (unrolled u)
    projection: number;          // horizontal reach beyond the skin (m)
    deckMode: 'follow' | 'level';  // follow the Zone B edge, or one level deck
    deckY: number;               // level mode: deck top (capped below the Zone B edge − bend radius)
    bendRadius: number;
    droop: number;               // drop at the tip (m)
    edgeThickness: number;       // fascia depth at the free edge
    endShape: 'straight' | 'rounded';
    endRadius: number;
    support: 'cantilever' | 'columns';
    openness: number;            // hole size factor reached at the tip (0 = solid edge for rain)
    rowPitch: number;            // panel row length on the canopy
    glass: boolean;              // glass layer under the deck
    /** canopy holes, every panel gets holes: field = old wall field; grid = n×n per panel; cascade = n grows wall → tip
     *  (more, smaller holes); gradient = n×n, size shrinks to openness × at the tip; hex = staggered rows */
    holeMode: 'field' | 'grid' | 'cascade' | 'gradient' | 'hex' | 'none';
    /** solid surface relief (0 on the wall → full at the tip): ripple = rings from the entrance centre;
     *  swell = long waves along the length (wavy free edge); flute = corrugation running over the bend;
     *  interference = two ripple sources overlapping */
    wave: 'none' | 'ripple' | 'swell' | 'flute' | 'interference';
    waveAmp: number;             // m
    waveLength: number;          // m
    holesWall: number;           // holes across one panel at the wall
    holesTip: number;            // cascade: holes across one panel at the tip
    holeFill: number;            // hole diameter / cell size
  };

  signage: { x0: number; x1: number; y0: number; y1: number; zFace: number; depth: number; text: string };

  /** basement under the stilt floor (A-000 basement plan). user 2026-12-08 */
  basement: { enabled: boolean; x0: number; x1: number; z0: number; z1: number; floorY: number; wall: number; slab: number };
  /** slab cutouts (plan rects) in the ground (stilt) slab and the L1 slab: double-height entrance lobby. user 2026-12-08 */
  slabCutouts: { enabled: boolean; ground: { x0: number; x1: number; z0: number; z1: number }[]; l1: { x0: number; x1: number; z0: number; z1: number }[] };

  site: {
    ground: { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number };
    plinth: { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number };
    wallY: Vec2;
    /** closed wall footprints in plan (x,z) */
    walls: Vec2[][];
    /** north arm: solid up to y0, then a steel grill to wallY[1]; line = arm centreline (plan). user 2026-12-08 */
    grill?: { y0: number; line: Vec2[]; t: number };
    gate: { a: Vec2; b: Vec2; posts: number[]; height: number; thickness: number; post: number };
    guard: {
      floorY: number; height: number; sill: number; head: number;
      roof: { t: number; poly: Vec2[] };
      solid: Vec2[][];
      windows: [number, number, number, number][];
      doors: [number, number, number, number][];
    };
  };

  materials: Record<
    'skin' | 'glass' | 'glassFrosted' | 'mullion' | 'slab' | 'slabEdge' | 'concrete' | 'wall' | 'ground' | 'canopy' | 'signage' | 'volume' | 'support' | 'stair' | 'catwalk' | 'partition' | 'door' | 'terracotta',
    MaterialSpec
  >;

  camera: {
    master: { position: Vec3; target: Vec3; fov: number; aspect: number; refImage: string };
  };

  curves: {
    enabled: boolean;      // false = measured rectilinear trims (baseline)
    zoneA: CurveZone;      // top-right setback notch
    zoneB: CurveZone;      // ground-level lift-off over the entrance
    minRadius: number;     // acceptance: min radius of curvature (m)
    edgeBand: number;      // depth of the fascia that follows the curved edge (m)
    comb: boolean;         // curvature-comb debug overlay
    combScale: number;
  };

  /** MS dog-leg staircase outside the back (west) face; the skin stops at its sides */
  stair: {
    x0: number; x1: number;          // plan extent along the back face (outer stringer faces)
    z0: number; z1: number;          // z0 = outer face, z1 = building edge
    cornerR: number;                 // plan radius of the two outer corners
    floorLandingX: Vec2;             // landing at each floor (door side)
    midLandingX: Vec2;               // half-landing
    flightX: Vec2;                   // treads span
    innerFlightZ: Vec2;              // flight next to the building (rises floor → half-landing)
    outerFlightZ: Vec2;              // outer flight (rises half-landing → next floor)
    treads: number;                  // treads per flight
    levels: number[];                // landing FFLs, bottom → top (model y)
    landingThickness: number;
    treadThickness: number;
    stringer: Vec2;                  // [width, depth]
    railHeight: number;
    skinCutTop: number;              // skin removed over the stair from the ground up to this height
    /** Anjali option 2: radii (m) rounding the stair cut's top corners and flaring its base out */
    cutFillet?: { top: number; bottom: number };
    /** extra back-face panel columns removed past the stair's half-landing end (user 2026-12-03: the 2 beyond the stair) */
    cutExtend?: number;
  };

  /** overhead water tanks on the mumty roof */
  oht: { centres: Vec2[]; diameter: number; y0: number; height: number };
  /** drop every building level above `above` (model y) by dy; heights in this config stay as drawn (L01 +3600) */
  levelShift?: { above: number; dy: number; cap?: number };

  /** north direction in plan (x,z unit vector); west = north rotated 90° (seen from above) */
  north: Vec2;
}

/* -------------------------------------------------------------------------- */

const FLOOR = 3.8;                                   // user 2026-12-09: TOS → TOS 3625 on every floor
const lvl = (k: number, a: number, b: number): Vec2 => [a + FLOOR * k, b + FLOOR * k];

export const baselineConfig: BuildingConfig = {
  meta: { name: 'Fybros Chennai — facade', units: 'm' },

  skin: {
    outline: { x0: 17.103, x1: 27.813, z0: -56.390, z1: -29.200, r: 2.4 },            // user 2026-12-09: facade finish (outer face) 600 out from the glass line, concentric R2400; 2026-12-03: skin outer face 600 outside the plan slab edge, concentric R3000 (was M 17.103…27.813, −56.390…−29.200, r 2.425)
    yBase: 3.522,                                                                     // M
    rowHeights: [3.6733, 3.7486, 3.7486, 3.6736, 3.6736, 1.1743],                    // user 2026-12-03: panel joints on slab mid-lines; user 2026-12-08: top row −125 to PDF parapet +23575
    jointU: 0.050,                                                                    // M horizontal joint (pitch 1.244 − 1.194)
    jointV: 0.0514,                                                                   // M vertical joint (5 joints close 3.522 → 23.471)
    thickness: 0.05,                                                                  // user: 50 mm panels
    band: { enabled: true, buffer: 0.01, groove: 0.05, thickness: 0.15 },   // user 2026-12-08: band 150 thick
      // user 2026-12-07: band 10 mm short of the glass, 50 mm groove to the GRC
    cornerArcDivisions: 9,                                                            // M (OBJ corner panels: 9 facets)
    faces: [
      { id: 'front',    cols: 5,  holeType: 'C' },                                    // M
      { id: 'cornerFR', cols: 3,  holeType: 'B' },                                    // M
      { id: 'right',    cols: 18, holeType: 'A' },                                    // M
      { id: 'cornerBR', cols: 3,  holeType: 'B' },                                    // M
      { id: 'back',     cols: 5,  holeType: 'C' },                                    // M
      { id: 'cornerBL', cols: 3,  holeType: 'B' },                                    // M
      { id: 'left',     cols: 18, holeType: 'B' },                                    // M
      { id: 'cornerFL', cols: 3,  holeType: 'B' },                                    // M
    ],
    holes: {
      A: { d: 1.0,  cols: 1, pitch: 3.645 / 3 },                                      // M Ø1000, 3 per tall panel
      B: { d: 0.30, cols: 3, pitch: 3.645 / 9 },                                      // M Ø300, 3×9
      C: { d: 0.15, cols: 6, pitch: 3.645 / 18 },                                     // M Ø150, 6×18
    },
    circleSegments: 24,                                                               // A (OBJ: 48 / 36; LOD)
    showHoles: true,
    // M: north row 4 cols 12–18, the whole back-right corner row 4, back face row 4 cols 1–2 → open L4 band
    openings: [{ name: 'L4 terrace band', u0: 26.619, u1: 37.552, y0: 14.966, y1: 18.841 }], // D A-201/A-203: L04 FFL → terrace FFL
    fillet: {
      enabled: false, radius: 2.5,
      // Zone A with the baseline's 50° / 56° lines carried straight to the ledge: the two small steps (20.798 → 20.284) go, so the fillet reads as one smooth cut
      topProfile: [[0.000, 23.471], [21.273, 23.471], [24.200, 20.544], [37.344, 20.544], [40.271, 23.471], [71.636, 23.471]], // D, one low ledge
      openingU1: 39.333,             // user 2026-12-03: L4 cutout runs on to the 3rd back-face joint, square at the stair (no curved leftover)
      openingEnd: 'stretch',         // user 2026-12-03: options 1/2 = stretched fillet ends; option 3 = 'halfNose' (rounded nose in half the end panel)
      noseU1: 36.950,                // west nose in the last back-face column before the stair (39.333 lies in the stair void)
      noseFillet: 0.3,               // m: fillet where the nose meets the cutout's top / bottom edge
      openingStretch: 3,             // user 2026-12-03: more curvature: cutout corners run 3× longer along the facade than their height
      sCurves: [[17.8, 25.0]],
      bottomSCurves: [[0.0, 4.5]],   // user 2026-12-03: base of the east ground-floor cut sweeps off the slab in one curve       // user 2026-12-03: north-east end of the top cutout = one smooth S-curve, not fillets on a diagonal
      minPiece: 0.2,                 // m²: trimmed leftovers smaller than this are dropped …
      minPieceDim: 0.15,             // … only if also thinner than this (m): wedges where the cutout crosses a row joint are kept
    },                                          // A (limited per corner to half the shorter edge)
    apertures: {
      graded: false,
      sizing: "perFace",              // boss 2026-12-02: aperture size cannot change within a facade (construction)
      autoSize: true,                 // size each facade from its required openness
      targetOpenness: { N: 49, S: 17, E: 15.5, W: 15.5 },   // required %: N = max glare-free daylight (builds Ø1000 ≈ 50 %, limit 50.5 %), S/E/W = energy optimum inside the glare-free range (src/model/openness.ts, Openness study panel)
      facadeD: { N: 0.80, S: 0.80, E: 0.40, W: 0.40 },     // used when autoSize is off
      dRound: 0.025,                  // A: 25 mm punching-tool step
      mode: "bloom",                  // user: north + south large, east + west small
      layout: "uniform",
      holesAcross: 1,                 // one continuous grid on every face (a density switch reads as a hard break)
      rowDensity: 1.0,                // square cells: 1 × 3 holes on a 3.6 m panel, so a 1 m hole fits with its ligament
      interp: "geometric",
      bloomCenter: [19.84, 11.0],     // N bloom 1 m toward east → west is the furthest face (smallest holes)
      bloomRadius: [18.5, 30.0],      // east/west face centres (17.9 m round the perimeter) reach the small end
      bloomCore: 0.0,
      bloomMirror: true,              // second bloom on the south face
      bloomCenterS: 57.66,            // S bloom also 1 m toward east (S centre 56.66)
      bloomMirrorGain: 0.9,           // user: N slightly larger than S
      dMax: 1.033,                    // user: north holes 1 m (the field peak falls between cells → largest built hole = 1.00 m)
      dMin: 0.30,                     // user: smallest (west) holes 300 mm
      invert: false,
      easing: "linear",               // linear on a geometric size scale = the most even blend (smoothstep steepens the mid-band)
      steps: 0,
      minLigament: 0.04,
      fill: 0.82,                     // M  ≈ measured A/B/C fill (0.84 / 0.75 / 0.79)
      aroundPeakU: 20.84,             // centre of the north face
      radialCenter: [27.8, 12, -42.8],
      radialRadius: 30,
      maxNeighbourDelta: 0.08,
      shape: "circle",                // A: aperture outline (F4 wave options: triangle / hexagon / diamond)
      jaali: { enabled: false, pattern: "petal", rib: 0.04, border: 0.075, pitch: { N: 0.5, S: 0.3, E: 0.28, W: 0.28 }, open: { N: 45, S: 32, E: 29, W: 25 }, pitchMin: 0.12, pitchMax: 0.6 },   // GRC jaali options (user 2026-12-07; S/E/W 32/29/25 per DWG)
    },
    // Zone B, measured from trimmed panel extents. Lines run at slope 1.027 (≈45.8°).
    // D = "Fybros architecture drawing.pdf" A-201 north / A-203 east elevations (1:100), 45° cuts; heights off the L01 band (FFL +3600 = 3.496)
    bottomProfile: [
      [0.000, 3.522], [0.285, 3.522],      // east face, cut starts                    D
      [5.887, 9.090],                      // reaches the north-east corner            D
      [9.647, 9.090],                      // flat across the corner                   D
      [12.772, 5.962],                     // lintel start, north face                 D
      [26.923, 5.962],                     // lintel end (canopy top flush below)      D
      [29.396, 3.522],                     // back to row-1 base                       D
      [71.636, 3.522],
    ],
    // Zone A, measured from trimmed panel extents.
    topProfile: [                          // D A-201 / A-203: drops measured from the skin top
      [0.000, 23.471], [21.273, 23.471],   // north face, full height                  D
      [23.614, 21.130],                    // 45° down (2466)                          D
      [32.009, 21.130], [32.009, 20.544],  // step at the north-west corner (3052 below top on the west face) D
      [37.344, 20.544],                    // west face                                D
      [40.271, 23.471],                    // 45° up                                   D
      [71.636, 23.471],
    ],
  },

  floors: {
    slabs: [[3.391, 3.566], lvl(1, 3.416, 3.566), lvl(2, 3.416, 3.566), lvl(3, 3.416, 3.566), [18.691, 18.841]]   // user 2026-12-09: stilt clear 2750 to L01 soffit, TOS 3625 apart (stored +145: levelShift drops them); was   // user 2026-12-08: L01 (stilt roof) slab 450 deep; D terrace FFL +18725 (3725 above L04, not 3800)
      .map((s, i) => (i === 0 ? s : [s[0], s[0] + 0.15])) as Vec2[],                 // M (L1 526 mm, others 150 mm)
    slabOutline: { x0: 17.103, x1: 27.813, z0: -56.390, z1: -29.200, r: 2.4 },        // D 10.710 × 27.190, R2400 slab edge on L01–L04 plans (was M 10.61 × 27.09, r 2.375)
    bands: [lvl(0, 3.416, 3.616), lvl(1, 3.416, 3.616), lvl(2, 3.416, 3.616), lvl(3, 3.416, 3.616)], // M
    finish: 0.075,
    spandrel: { slabs: [1], transom: 0.075 },   // user 2026-12-09: L02 slab: transom top + bottom, spandrel glass between, over the edge beam
    // user 2026-12-09: 'Structure for beams.pdf' (levels there: FFL +3600/7400/11200/15000/18875, TOS 75 below → stored +0.041 = −0.104 datum +0.145 levelShift)
    core: {
      stairWell: { x0: 18.439, x1: 21.310, z0: -48.208, z1: -44.258 },          // C col face → grid 2 B col, grid 2 → floor landing at the lifts
      liftShaft: { x0: 18.669, x1: 21.409, z0: -42.964, z1: -41.314 },          // two cars between grids 3' and 3, C → B (clear inside 230 walls)
      liftMidX: 20.04, wall: 0.23, liftRoof: 23.691,                             // lift roof slab TOS +23650
      stair: { ffl: [0.496, 3.641, 7.441, 11.241, 15.041, 18.916], risers: 11, zStart: -44.258, landing: 1.2, waist: 0.15, x1: [18.439, 19.789], x2: [19.96, 21.31] },
      sunk: [{ x0: 18.439, x1: 21.787, z0: -41.084, z1: -37.465 }],             // 100 SUNK (C–B, grids 3–4)
      thickPanels: [{ x0: 18.064, x1: 26.824, z0: -53.708, z1: -48.498 }, { x0: 18.064, x1: 26.824, z0: -37.128, z1: -31.918 }], // SL1 175
      thick175: [1],                                                             // L02 (L01 already 175 throughout)
      // roof slab plan: grid 1/5 C–B 600×800, 450×725 south end beam, 230×425 B cantilever past grid 5,
      // 3050 × 4610 void (B–A, grids 1–2, 1305 off the B column), TOC +18525 panel (B–A, grids 4–5)
      roof: {
        beams: [
          { x0: 18.064, z0: -53.708, x1: 21.939, z1: -53.708, w: 0.6, d: 0.8 },
          { x0: 18.064, z0: -31.918, x1: 21.939, z1: -31.918, w: 0.6, d: 0.8 },
          { x0: 19.503, z0: -30.205, x1: 25.413, z1: -30.205, w: 0.45, d: 0.725 },
          { x0: 21.939, z0: -31.918, x1: 21.939, z1: -30.430, w: 0.23, d: 0.425 },
        ],
        holes: [{ x0: 23.549, x1: 26.599, z0: -53.408, z1: -48.798 }],
        sunk: { x0: 22.239, x1: 26.599, z0: -36.828, z1: -32.218 }, sunkTop: 18.566,   // TOC +18525
      },
      // stilt floor plan (TOS +525): cantilever end beam, 1910 line + its stubs, 2070 line, MS bridge edges
      stiltTop: 0.421,
      stiltBeams: [
        { x0: 18.064, z0: -55.210, x1: 26.824, z1: -55.210, w: 0.6, d: 0.525 },
        { x0: 18.064, z0: -51.798, x1: 26.824, z1: -51.798, w: 0.23, d: 0.45 },
        { x0: 19.930, z0: -51.798, x1: 19.930, z1: -48.498, w: 0.23, d: 0.45 },
        { x0: 21.700, z0: -51.798, x1: 21.700, z1: -48.498, w: 0.33, d: 0.45 },
        { x0: 18.064, z0: -39.288, x1: 26.824, z1: -39.288, w: 0.23, d: 0.45 },
        { x0: 22.010, z0: -39.288, x1: 22.010, z1: -37.128, w: 0.23, d: 0.45 },
        { x0: 24.670, z0: -41.358, x1: 24.670, z1: -39.288, w: 0.23, d: 0.45 },
        { x0: 25.249, z0: -45.615, x1: 26.599, z1: -45.615, w: 0.15, d: 0.3 },
        { x0: 25.249, z0: -43.865, x1: 26.599, z1: -43.865, w: 0.15, d: 0.3 },
      ],
      mumtyBeam: { w: 0.23, d: 0.45 },
      covers: [                                                                  // sump (SL 200, TOC +300) south of grid 5
        { name: 'Sump_TrapDoor', x: 19.73, z: -28.88, s: 1.5, y: 0.496 },
        { name: 'Manhole', x: 23.35, z: -29.08, s: 0.6, y: 0.496 }, { name: 'Manhole', x: 25.36, z: -29.08, s: 0.6, y: 0.496 },
        { name: 'Manhole', x: 26.60, z: -29.36, s: 0.6, y: 0.496 }, { name: 'Manhole', x: 23.35, z: -27.07, s: 0.6, y: 0.496 },
      ],
    },                   // user 2026-12-09: 75 flooring over TOS on every level
    stiltBand: { y: [3.116, 3.566], width: 0.75 },   // PDF: 750×450 podium band all round   // user 2026-12-09: 450 L01 edge band round the building, 2475 clear above site (+0.496) after the −145 levelShift
    // user 2026-12-10: RCC lump protrudes 150 from the L01 edge beams (PDF: 2nd line 3.14 pt = 150 outside the slab edge of
    // the upper floors, first floor plan only), whole beam depth; beams flush with the column outer faces, grid 1 → 5 outer faces
    rccLump: {
      beams: [{ x0: 17.839, x1: 18.289, z0: -54.008, z1: -31.617 }, { x0: 26.599, x1: 27.049, z0: -54.008, z1: -31.617 }],
      lump: [{ x0: 17.689, x1: 17.839, z0: -54.008, z1: -31.617 }, { x0: 27.049, x1: 27.199, z0: -54.008, z1: -31.617 }],
      depth: 0.45,
    },
    beams: { enabled: true, width: 0.45, depth: 0.45 },   // user 2026-12-09: 450×450 per 'Structure for beams.pdf' (was 600×450)               // user 2026-12-08: 'for canopy and facade ref.pdf' 600 × 450 edge beams, behind the glass
    // user 2026-12-09: interior beams from 'Structure for beams.pdf' (typical floor, repeated L01 → terrace); perimeter = EdgeBeams ring
    // grids: C x 18.064, B 22.019 (+3955), A 26.824 (+4805); 1 z −53.708, 2 −48.498, 3' −43.053, 3 −41.358, 4 −37.128, 5 −31.918
    gridBeams: [
      { x0: 18.064, z0: -53.708, x1: 26.824, z1: -53.708, w: 0.6, d: 0.525 },   // grid 1 600×525
      { x0: 18.064, z0: -31.918, x1: 26.824, z1: -31.918, w: 0.6, d: 0.525 },   // grid 5 600×525
      { x0: 18.064, z0: -48.498, x1: 22.019, z1: -48.498, w: 0.23, d: 0.45 },   // grid 2 C–B 230×450 (landing beam)
      { x0: 22.019, z0: -48.498, x1: 26.824, z1: -48.498, w: 0.6, d: 0.45 },    // grid 2 B–A 600×450
      { x0: 18.064, z0: -43.053, x1: 22.019, z1: -43.053, w: 0.23, d: 0.45 },   // grid 3' C–B 230×450 (lift)
      { x0: 18.064, z0: -41.358, x1: 22.019, z1: -41.358, w: 0.23, d: 0.45 },   // grid 3 C–B 230×450
      { x0: 22.019, z0: -41.358, x1: 26.824, z1: -41.358, w: 0.6, d: 0.45 },    // grid 3 B–A 600×450
      { x0: 18.064, z0: -37.128, x1: 22.019, z1: -37.128, w: 0.23, d: 0.45 },   // grid 4 C–B 230×450
      { x0: 22.019, z0: -37.128, x1: 26.824, z1: -37.128, w: 0.6, d: 0.45 },    // grid 4 B–A 600×450
      { x0: 21.534, z0: -48.498, x1: 21.534, z1: -42.894, w: 0.23, d: 0.45 },   // grid B 2 → 3' 230×450 (on the grid 2 B column)
      { x0: 21.939, z0: -42.894, x1: 21.939, z1: -37.165, w: 0.23, d: 0.45 },   // grid B 3' → 4 230×450
      { x0: 20.041, z0: -43.053, x1: 20.041, z1: -41.358, w: 0.23, d: 0.45 },   // between the lifts 230×450
      { x0: 24.650, z0: -48.498, x1: 24.650, z1: -41.358, w: 0.6, d: 0.45 },    // shaft edge 2 → 3 600×450
    ],    ceilings: [],                    // D section: no ceiling plates (were M 26 mm plates at +6080 … read as extra slabs)
    glassLine: { x0: 17.703, x1: 27.213, z0: -55.790, z1: -29.800, r: 1.8 },          // D R1800 glass line, 600 in from the slab edge (plans; elevations: 541 + 1259 corner panes)
    glazing: [lvl(0, 3.618, 7.214), lvl(1, 3.618, 7.214), lvl(2, 3.618, 7.214), [15.018, 18.689]], // M; L4 stops under the terrace slab (D)
    mullion: { width: 0.05, depth: 0.075 },   // user 2026-12-10: 50 wide                                          // M
    panes: {                         // D elevations without skin (north A-202, east/west A-203, south A-204), typical floor
      front: [1182, 1182, 1182, 1182, 1182],                                                              // east
      right: [[550, 'frost'], 1165, 1165, 1165, 1165, [550, 'frost'], 1227, 1227, 1227, [550, 'frost'],
              941, 941, 941, 941, 941, 941, 941, [550, 'frost'], 1165, 1165, 1165, 1165, [550, 'frost']],  // north
      back: [892, 892, 950, 1058, 1058, 1058],                                                           // west
      left: [[550, 'frost'], 1175, 1571, 855, [1035, 'recess'], [425, 'frost'], 1308, 1307, 1308, 1332, [2010, 'recess'],
             1140, 935, 1205, [550, 'void'], [425, 'frost'], 1159, 1159, 1158, 1159, [600, 'frost']],    // south (−150 walls, 1350 cutout)
    },
    columns: [                       // D plans (same grid on every floor)
      { x0: 17.839, x1: 18.439, z0: -54.008, z1: -53.408 }, { x0: 17.839, x1: 18.439, z0: -48.797, z1: -48.347 },
      { x0: 17.839, x1: 18.439, z0: -43.167, z1: -42.567 }, { x0: 17.839, x1: 18.439, z0: -41.657, z1: -41.057 },
      { x0: 17.839, x1: 18.439, z0: -37.277, z1: -36.827 }, { x0: 17.839, x1: 18.439, z0: -32.217, z1: -31.617 },
      { x0: 26.449, x1: 27.049, z0: -54.008, z1: -53.408 }, { x0: 26.599, x1: 27.049, z0: -48.797, z1: -48.197 },
      { x0: 26.599, x1: 27.049, z0: -41.657, z1: -41.057 }, { x0: 26.599, x1: 27.049, z0: -37.427, z1: -36.827 },
      { x0: 26.449, x1: 27.049, z0: -32.217, z1: -31.617 },
      // user 2026-12-09: interior grid B columns per 'Structure for beams.pdf' (grids 2, 3', 3, 4)
      { x0: 21.310, x1: 21.758, z0: -48.808, z1: -48.208 }, { x0: 21.639, x1: 22.239, z0: -43.194, z1: -42.594 },
      { x0: 21.639, x1: 22.239, z0: -41.684, z1: -41.084 }, { x0: 21.787, x1: 22.234, z0: -37.465, z1: -36.865 },
    ],
    columnY: [0.496, 18.691],        // D stilt FFL → terrace slab underside
    frameLine: { x0: 17.703, x1: 27.213, z0: -55.790, z1: -29.800, r: 1.4 },          // M
  },

  top: {
    parapet: { outline: { x0: 17.703, x1: 27.213, z0: -55.790, z1: -29.800, r: 1.4 }, y0: 18.766, y1: 20.591, thickness: 0.23 }, // M (thickness A)
    volume: { outline: { x0: 17.501, x1: 23.106, z0: -53.566, z1: -29.597, r: [1.59, 0, 0, 0] }, y0: 18.916, y1: 23.616, roof: { y: 22.716, parapet: 0.23 } },   // user 2026-12-10 per 'section for ref.pdf': room FFL +18875, mumty FFL +22675 (stored = drawing +0.041)        // M; roof D: mumty FFL +22675 inside a 230 parapet up to +23575 (holds the OHT)
  },

  // A-000 (Fybros plans.pdf): basement FFL -3000 (stilt FFL +600 = y 0.496), 230 RC walls, grids C-A x stair (N of grid 1) to 1.5 m S of grid 5
  basement: { enabled: true, x0: 17.839, x1: 27.049, z0: -58.2, z1: -30.44, floorY: -3.104, wall: 0.23, slab: 0.3 },
  // A-000: lobby cutouts 1350 wide on the grid-A column line; L1 = 1350 x 6540 between the grid 2 and 3 columns;
  // stilt slab = two cutouts either side of the MS bridge + one south of the grid 3 column
  slabCutouts: {
    enabled: true,
    ground: [{ x0: 25.249, x1: 26.599, z0: -48.197, z1: -45.69 }, { x0: 25.249, x1: 26.599, z0: -43.79, z1: -41.657 },
             { x0: 25.249, x1: 26.599, z0: -41.657, z1: -39.25 }],
    l1: [{ x0: 25.249, x1: 26.599, z0: -48.197, z1: -41.657 }],
  },

  ground: {
    frame: { x0: 17.703, x1: 27.213, z0: -55.790, z1: -29.800, r: 0 },               // M
    columnSize: 0.30,                                                                 // M
    columnY: [0.496, 2.970],                                                          // M
    beamY: [2.970, 3.296],                                                            // M
    lobbyGlass: { z0: -51.294, z1: -36.909, y0: 0.496, y1: 3.021 },                   // M
  },

  // ref "for canopy and facade ref.pdf" (section, 1:75): canopy top +5994 / soffit +5844 (150), 2850 out from the glass line → model y = FFL − 0.104
  // A-201: canopy centred at z −44.910 (drawn 6644 long; kept 7740), top flush under the skin lintel
  canopy: { x0: 27.176, x1: 30.026, z0: -48.780, z1: -41.040, y0: 3.15, y1: 3.3, glass: true, shade: 'none', shadeDrop: 0.25, hang: 'low', wallPanel: 'E' }, // user 2026-12-07: glass in every option unless it blends with the facade; // user 2026-12-03: 7740 long (z, same centre) × 2250 wide (x, same building edge); was M 9125 × 3000

  canopyBlend: {
    enabled: false,
    u0: 19.084, u1: 26.824,      // D A-201 canopy centre u 22.954, 7740 long      // 7740 long, same centre as the measured canopy (z −39.424 … −48.549)
    projection: 2.25,            // user 2026-12-03: canopy width 2250
    deckMode: 'level',
    deckY: 5.962,                // D: canopy top = skin lintel
    bendRadius: 1.2,             // A
    droop: 0.12,                 // A
    edgeThickness: 0,            // the 50 mm panel edge is the edge (fascia optional)
    endShape: 'rounded',
    endRadius: 2.0,              // A — plan taper + skin-edge blend length
    support: 'cantilever',
    openness: 0.45,              // A — perforation thins towards the tip; glass below keeps rain off
    rowPitch: 1.215,             // M type-A hole pitch
    glass: false,                // user 2026-12-03: no glass under the canopy
    holeMode: 'field',
    holesWall: 3,
    holesTip: 6,
    holeFill: 0.62,
    wave: 'none',
    waveAmp: 0.06,
    waveLength: 0.9,
  },

  signage: { x0: 19.936, x1: 24.894, y0: 18.559, y1: 20.034, zFace: -29.200, depth: 0.05, text: 'fybros' }, // M (glyphs TODO: logo.svg)

  site: {
    ground: { x0: 1.747, x1: 47.780, z0: -77.593, z1: -2.053, y0: 0, y1: 0.496 },      // M
    plinth: { x0: 17.103, x1: 27.813, z0: -56.390, z1: -29.200, y0: 0.296, y1: 0.496 }, // M
    wallY: [0.346, 2.746],
    grill: { y0: 0.496 + 0.6, t: 0.23, line: [[27.579, -58.633], [29.857, -58.530], [30.282, -53.836], [30.844, -48.082], [32.905, -25.208], [32.895, -24.597]] },   // user 2026-12-08: 600 above ground                                                            // M
    walls: [
      // U-shaped boundary wall (outer line then inner line): OBJ trace moved +0.585 x / −0.569 z onto
      // A-000/A-101 stilt plan (left+rear match the plan line to 5 mm; right arm lands on the guard room back wall)
      [
        [14.689, -25.386], [14.606, -31.735], [14.568, -34.596], [14.517, -37.394], [14.471, -40.471],
        [14.431, -43.299], [14.406, -46.102], [14.438, -49.119], [14.490, -51.860], [14.588, -56.365],
        [14.689, -59.294], [18.617, -59.154], [22.553, -58.995], [24.511, -58.919], [27.585, -58.748],
        [29.962, -58.640], [30.396, -53.846], [30.958, -48.092], [33.020, -25.213], [33.014, -24.592],
        [32.776, -24.602], [32.786, -24.832], [32.790, -25.203], [30.729, -48.071], [30.167, -53.825],
        [29.751, -58.419], [27.573, -58.518], [24.500, -58.689], [22.544, -58.765], [18.609, -58.924],
        [14.910, -59.056], [14.818, -56.359], [14.720, -51.855], [14.668, -49.116], [14.636, -46.101],
        [14.661, -43.301], [14.701, -40.475], [14.747, -37.398], [14.798, -34.600], [14.836, -31.738],
        [14.916, -25.606], [14.906, -25.376],
      ],
      // short wall left of the main gate, A-101
      [[14.920, -25.420], [16.660, -25.350], [16.660, -25.580], [14.920, -25.650]],
    ],
    /** main gate along the plan gate line (A-101); the OBJ's solid front wall was a gate on the drawings */
    gate: { a: [16.66, -25.535], b: [30.244, -24.955], posts: [16.66, 18.85, 21.37, 23.93, 26.5, 30.244], height: 2.1, thickness: 0.05, post: 0.12 },
    /** guard room + HT meter room block at the gate (A-101, 230 walls), FFL+600 = ground top */
    guard: {
      floorY: 0.496, height: 2.85, sill: 0.9, head: 2.1,          // A: heights not drawn; 2.85 clear + 150 roof slab
      roof: { t: 0.15, poly: [[29.944, -32.392], [32.383, -32.392], [32.968, -25.901], [29.944, -25.901]] },   // A: 300 overhang, flush with the boundary
      // solid full-height walls (plan polygons)
      solid: [
        [[30.244, -32.092], [30.736, -32.092], [30.736, -31.862], [30.474, -31.862], [30.474, -31.459], [30.244, -31.459]],
        [[31.936, -32.092], [32.410, -32.092], [32.941, -26.201], [32.302, -26.201], [32.302, -26.431], [32.689, -26.431], [32.198, -31.861], [31.936, -31.862]],
        [[30.244, -30.309], [30.474, -30.309], [30.474, -30.090], [30.244, -30.090]],
        [[30.244, -29.176], [30.474, -29.176], [30.474, -29.061], [32.460, -29.061], [32.460, -28.831], [30.474, -28.831], [30.474, -28.716], [30.244, -28.716]],
        [[30.244, -26.431], [31.102, -26.431], [31.102, -26.201], [30.244, -26.201]],
      ],
      // openings [x0, x1, z0, z1]
      windows: [[30.244, 30.474, -31.459, -30.309], [30.244, 30.474, -27.816, -26.431], [30.736, 31.936, -32.092, -31.862], [31.102, 32.302, -26.431, -26.201]],
      doors:   [[30.244, 30.474, -30.090, -29.176], [30.244, 30.474, -28.716, -27.816]],
    },
  },

  materials: {
    skin:     { name: 'Skin_GRC_Orange',      color: '#ffa16f', roughness: 0.9,  metalness: 0.0 },   // M Kd; GRC finish (matte, non-metallic) — user 2026-12-03
    glassFrosted: { name: 'Glass_Frosted', color: '#d9dde0', roughness: 0.55, metalness: 0.0, opacity: 0.93 },  // A — pane in front of each column
    glass:    { name: 'Glass_Grey',           color: '#868b90', roughness: 0.05, metalness: 0.0, opacity: 0.8 },     // tuned to ref ΔE
    mullion:  { name: 'Mullion_Black',        color: '#15171a', roughness: 0.4,  metalness: 0.6 },
    slab:     { name: 'Slab_Concrete',        color: '#c8c8cb', roughness: 0.8,  metalness: 0.0 },   // M Kd
    slabEdge: { name: 'Slab_Edge_White',      color: '#f2f2f0', roughness: 0.9,  metalness: 0.0 },
    concrete: { name: 'Concrete_Polished',    color: '#c8c8cb', roughness: 0.6,  metalness: 0.0 },   // M Kd
    wall:     { name: 'Concrete_Form',        color: '#a7aaa8', roughness: 0.9,  metalness: 0.0 },   // M Kd
    ground:   { name: 'Ground',               color: '#838383', roughness: 1.0,  metalness: 0.0 },   // sampled (SketchUp FrontColor as displayed)
    canopy:   { name: 'Canopy',               color: '#868686', roughness: 0.8,  metalness: 0.0 },   // M FrontColor as displayed (sampled)
    signage:  { name: 'Signage_Red',          color: '#e00000', roughness: 0.2,  metalness: 0.1 },   // M Kd
    volume:   { name: 'Roof_Volume',          color: '#c8c8cb', roughness: 0.8,  metalness: 0.0 },
    stair:    { name: 'Stair_MS_Red',         color: '#9b1c16', roughness: 0.35, metalness: 0.75 },   // user 2026-12-03: MS stair, metallic red
    catwalk:  { name: 'Catwalk_SS_Perforated', color: '#b4b8bc', roughness: 0.32, metalness: 0.9 },    // user 2026-12-10: 6 mm SS 316 perforated plate (Ø15 @ 24 staggered, 35 % open)
    partition:{ name: 'Wall_Plaster_White',   color: '#e9e6df', roughness: 0.9,  metalness: 0.0 },    // A — internal block walls, plastered
    terracotta: { name: 'Terracotta_Louvre', color: '#b0603a', roughness: 0.85, metalness: 0.0 }, // user 2026-12-07: wall canopy louvres
    door:     { name: 'Door_Leaf',            color: '#6b5a48', roughness: 0.6,  metalness: 0.1 },    // A — door leaves (schedule FD/D/SD/LD)
    support:  { name: 'Facade_Support_Steel', color: '#3b3e42', roughness: 0.5,  metalness: 0.6 },   // A — skin posts, cleats, braces
  },

  camera: {
    // solved from 2D↔3D correspondences on public/ref/master.png (tools/solve_camera.mjs)
    // rms reprojection error 9.8 px over 12 points (P1)
    master: { position: [72.15, 19.117, 0.737], target: [41.755, 14.923, -24.926], fov: 27.01, aspect: 991 / 750, refImage: 'ref/master.png' },
  },

  curves: {
    enabled: false,
    // extents = the measured trim zones (tangent points of the baseline profiles)
    zoneA: { u0: 20.018, u1: 39.374, base: 23.471, amp: -3.312, shape: 'swoop' },   // M extents/depth
    // user: east face fully open below the curve → the rise happens round the front-left corner (7.3 m ramp, R ≥ 2 m)
    zoneB: { u0: -7.6, u1: 28.842, base: 3.522, amp: 5.644, shape: 'swoop', rampIn: 7.3 },
    minRadius: 2.0,                                                                      // A
    edgeBand: 0.6,                                                                       // M skin → glass line cavity
    comb: false,
    combScale: 20,
  },

  // D = read from "Fybros architecture drawing.pdf" (A-102 L01 plan, A-104 roof plan, A-203 west elevation), 1:100.
  // Plan frame: plan slab edge (C −975 → x 17.103, back slab edge → z −56.390); skin outer face sits 600 outside; y_model = FFL − 0.104
  // (L01 FFL +3600 → 3.496 = model L1 slab top).
  stair: {
    x0: 19.504, x1: 23.653,          // D 4150 overall (950 half-landing + 9×250 treads + 950 landing)
    z0: -57.921, z1: -55.770,        // D 2150 deep, 1530 beyond the skin face, inner face on the building line
    cornerR: 0.55,                   // D
    floorLandingX: [22.704, 23.653], // D door side (north end)
    midLandingX: [19.504, 20.453],   // D
    flightX: [20.453, 22.704],       // D 2250 (09 eq.)
    innerFlightZ: [-56.740, -55.840],// D 900 wide, "UP"
    outerFlightZ: [-57.872, -56.969],// D 900 wide, "DN"; 230 well between
    treads: 9,                       // D T-250
    levels: [0.496, 3.641, 7.441, 11.241, 15.041],   // D stilt FFL +600 → L04 FFL +15000 (A-203: stair ends at L04)
    landingThickness: 0.15,          // A
    treadThickness: 0.04,            // A
    stringer: [0.05, 0.2],           // A (50 mm stringer zone, D)
    railHeight: 1.1,                 // A (enclosed guard, 1100)
    skinCutTop: 14.896,              // user 2026-12-03: skin resumes at the top (L04) landing, row 4 behind it is covered
  },

  oht: {
    // D A-104 roof plan: 7 tanks Ø1800 × H2200 (4 + 3 grid, 2100 c/c) between grids C and B
    // set out from the inside corner of the mumty parapet (D: col 1089 / 3189, row 949 + n×2100), applied to the model mumty
    centres: [
      [18.820, -52.387], [18.820, -50.287], [18.820, -48.187], [18.820, -46.087],
      [20.920, -52.387], [20.920, -50.287], [20.920, -48.187],
    ],
    diameter: 1.8,
    y0: 22.716,                      // user 2026-12-10: on the mumty FFL +22675 (stored +0.041, shifted with the building); was 22.571. D mumty FFL +22675 = 900 below parapet (+23575 = model volume top 23.471, user 2026-12-08: dropped 125 to the PDF)
    height: 2.2,
  },


  levelShift: { above: 2.75, dy: -0.145, cap: 2.901 },   // user 2026-12-08: walkway → slab soffit 2400 clear (was 2020 at dy −0.525); L01 TOS +3380 above site, was +3525; all above −145; stilt interiors capped at the 450 slab soffit
  north: [1, 0],                                                                      // user: face with the largest holes (x = 27.813) is north → west = −z (back face)
};
