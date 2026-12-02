/**
 * Shared data shapes of the world. Types and small lookup tables only: nothing here computes.
 *
 * Enums are frozen `as const` objects with a derived id type. The ids are small integers so they
 * can index typed arrays (surface tables) and sit in bit masks.
 *
 * The lander's own types (its record, status, input and journey) are not here yet: they arrive
 * with the lander, beside these.
 */

/**
 * Surface ids (docs/03, "Two world changes"). The first five are solid. Water and lava are
 * liquids: they take a lander. `pad` is never authored: the compiler paints it at every pad.
 */
export const Surface = Object.freeze({
  pad: 0,
  rock: 1,
  dust: 2,
  ice: 3,
  rubber: 4,
  water: 5,
  lava: 6,
} as const);
export type SurfaceKey = keyof typeof Surface;
export type SurfaceId = (typeof Surface)[SurfaceKey];
/** Surface names by id: `SURFACE_KEYS[Surface.dust]` is `'dust'`. */
export const SURFACE_KEYS: readonly SurfaceKey[] = Object.freeze([
  'pad',
  'rock',
  'dust',
  'ice',
  'rubber',
  'water',
  'lava',
]);
export const SURFACE_COUNT = 7;

/** An anchor has no mass and no surface. It is only a centre for other bodies to orbit. */
export const BodyKind = Object.freeze({ planet: 0, sun: 1, blackhole: 2, anchor: 3 } as const);
export type BodyKindId = (typeof BodyKind)[keyof typeof BodyKind];

/**
 * Bits of a lander's `flags`: what its last step did (docs/03, "The step", bookkeeping). The
 * first six are Planet Golf's, the last two the lander's.
 */
export const Flag = Object.freeze({
  contact: 1,
  impact: 2,
  warped: 4,
  thrust: 8,
  fuelOut: 16,
  atmo: 32,
  landed: 64,
  liftoff: 128,
} as const);

export const EventKind = Object.freeze({ impact: 1, warp: 2 } as const);
export type EventKindId = (typeof EventKind)[keyof typeof EventKind];

export type LookKey = 'terra' | 'ocean' | 'dust' | 'ice' | 'moon' | 'magma' | 'heavy' | 'rubber';

/** Read-only view of a Float64Array. Typed arrays cannot be frozen, so the type does the work. */
export type F64 = { readonly length: number; readonly [i: number]: number };

/** A stretch of neighbouring segments with one surface: segments `first .. first + count - 1`. */
export interface TerrainRun {
  readonly surface: SurfaceId;
  readonly first: number;
  readonly count: number;
}

/** A planet's surface: a closed polyline around the body centre, one surface per segment. */
export interface Terrain {
  /** Number of segments, and of distinct vertices. */
  readonly n: number;
  /** `n / TAU`: segments per radian. */
  readonly invStep: number;
  /** [n + 1] vertex radius, with `r[n] = r[0]`. */
  readonly r: F64;
  /** [n + 1] body-local vertices. The closing vertex repeats vertex 0 bit for bit. */
  readonly x: F64;
  readonly y: F64;
  /** [n] 1 / |segment i|^2. */
  readonly invLen2: F64;
  /** [n] surface of segment i (vertex i to i + 1). Frozen. */
  readonly surf: readonly SurfaceId[];
  readonly runs: readonly TerrainRun[];
  readonly minR: number;
  readonly maxR: number;
  /** Nominal radius plus `hazard.liquidLevel`: a liquid takes a lander below this. */
  readonly liquidR: number;
  /**
   * Segments searched each side of a disc's own by the contact query, sized for the largest of
   * the lander's discs (the hull), so it serves every smaller one too.
   */
  readonly window: number;
  /** Radians, over vertices with at least one solid neighbour. */
  readonly maxConcaveKink: number;
  /** Radians: the steepest solid segment against the local tangent. */
  readonly maxDrySlope: number;
}

export interface Body {
  readonly id: string;
  readonly name: string;
  readonly kind: BodyKindId;
  /** A `LookKey` for a planet, '' otherwise. */
  readonly look: string;
  /** Index of the parent, -1 for a root. */
  readonly parent: number;
  /** Root position (0 for a child). */
  readonly x: number;
  readonly y: number;
  /** For a child: orbit radius, angular rate in rad/s (signed) and start angle in radians. */
  readonly orbitR: number;
  readonly omega: number;
  readonly phase: number;
  /** It or an ancestor orbits. */
  readonly moves: boolean;
  readonly R: number;
  /** `g * R^2`. 0 for an anchor or a body with g 0. */
  readonly mu: number;
  /** `(gravity.softFrac * R)^2`. */
  readonly soft2: number;
  /** `hazard.starKillFrac * R` for a star, else 0. */
  readonly killR: number;
  /** `terrain.maxR` for a planet, `R` for a star, 0 for an anchor. */
  readonly maxR: number;
  /** `R + atmo.h`, or 0 for no atmosphere. */
  readonly atmoTop: number;
  readonly atmoInvH: number;
  readonly atmoDrag: number;
  /** Non-null exactly for planets. */
  readonly terrain: Terrain | null;
}

/**
 * A pad, placed by the compiler. Every pad refuels. Its flat is the run of `pad` segments the
 * compiler painted and levelled `pad.halfWidth` of arc either side of its angle.
 */
export interface Pad {
  /** Its place in the system's `pads`, as authored. */
  readonly index: number;
  /** Compiled index of the planet it is on. */
  readonly body: number;
  /** Radians, screen orientation (compiled from the authored compass degrees). */
  readonly angle: number;
  /** Body-local surface point at the pad's angle: the middle of the flat. */
  readonly x: number;
  readonly y: number;
  /** Outward unit radial at the pad's angle: the local vertical at its middle. */
  readonly nx: number;
  readonly ny: number;
  /**
   * The terrain run that is the pad's flat: segments `run.first .. run.first + run.count - 1` of
   * the body's terrain, every one of them `pad`.
   */
  readonly run: TerrainRun;
}

export interface Gate {
  readonly x: number;
  readonly y: number;
  /** Index of the gate this one leads to. */
  readonly partner: number;
}

export interface ViewBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** A compiled system. Immutable during play. Coordinates are the system's own. */
export interface System {
  readonly id: string;
  readonly name: string;
  /** Hash of the Config it was compiled with. */
  readonly configHash: string;
  /** The system's whole extent from its centre, u, as authored. */
  readonly radius: number;
  /** Parents first, authored order otherwise. */
  readonly bodies: readonly Body[];
  /** Indices of planets, ascending. */
  readonly planets: readonly number[];
  /** Indices of suns and black holes, ascending. */
  readonly stars: readonly number[];
  /** In authored order: `pads[i].index === i`. The first is the system's home pad. */
  readonly pads: readonly Pad[];
  /** Gates 2k and 2k + 1 are a pair. */
  readonly gates: readonly Gate[];
  readonly view: ViewBox;
  /** Any body moves. */
  readonly moving: boolean;
}

/**
 * One thing the step reports. Records are preallocated and reused (events.ts), so every field is
 * always present. The fields of the other kind hold neutral values. The lander's events
 * (lift-off, landed, crash, banked) extend this with the lander.
 */
export interface SimEvent {
  kind: EventKindId;
  /** Impact: the contact point. Warp: the entry point. */
  x: number;
  y: number;
  /** Impact only: surface normal, speed into the surface, surface and body. */
  nx: number;
  ny: number;
  speed: number;
  surface: SurfaceId;
  body: number;
  /** Warp only: the exit point and the index of the entry gate. */
  x2: number;
  y2: number;
  gate: number;
}

/** `items[0 .. count - 1]` are this tick's events. `dropped` counts those that did not fit. */
export interface EventBuffer {
  count: number;
  dropped: number;
  readonly items: readonly SimEvent[];
}

export type IssueCode =
  | 'schema'
  | 'schema-too-new'
  | 'placement'
  | 'zone-empty'
  | 'duplicate-id'
  | 'unknown-parent'
  | 'parent-cycle'
  | 'unknown-body'
  | 'pad-not-planet'
  | 'bodies-overlap'
  | 'gate-in-body'
  | 'gates-overlap'
  | 'radius-exceeded'
  | 'pads-overlap'
  | 'pad-too-wide'
  | 'pad-on-liquid'
  | 'terrain-too-deep'
  | 'terrain-kink'
  | 'strong-surface-gravity'
  | 'gravity-outward'
  | 'weak-thrust'
  | 'speed-bound'
  | 'rail-speed'
  | 'zone-narrow'
  | 'steep-terrain'
  | 'rail-accel';

/** One finding from parsing or validating a system. */
export interface Issue {
  readonly severity: 'error' | 'warning' | 'info';
  readonly code: IssueCode;
  readonly message: string;
  readonly path: readonly (string | number)[];
  /** Seconds into the system's motion, for a scrubber. */
  readonly time?: number;
}
