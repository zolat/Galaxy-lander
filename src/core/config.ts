/**
 * The simulation's numbers (hard rule 8): physics, terrain, system limits and the validator. Feel,
 * display and loop numbers, which cannot change what the simulation does, live in feel.ts.
 *
 * CONFIG is deep-frozen. Code never edits it: `deriveConfig` makes a changed copy, and
 * `resolveTuning` turns a config plus the dev multipliers into the flat, frozen record the step
 * reads. The world's values start from Planet Golf's (lifted at commit 870c50d); the lander's are
 * the first guesses of docs/03, there to be tuned by play. Units: u is a world unit, a tick is one
 * fixed step.
 *
 * `configHash` identifies a CONFIG. Compiled systems and tunings are stamped with it, and a world
 * refuses a system and a tuning whose hashes differ.
 */
import { cos, DEG } from './maths';
import { hashString } from './rng';
import { SURFACE_COUNT, SURFACE_KEYS } from './types';
import type { F64, SurfaceKey } from './types';

/** The limits of a good touchdown on one solid surface (docs/03, the landing rule). */
export interface LandingRow {
  /** Speed into the ground, at most, u/s. */
  readonly vn: number;
  /** Speed along the ground, at most, u/s. */
  readonly vt: number;
  /** Tilt against the ground normal, at most, degrees. */
  readonly tilt: number;
  /** Spin, at most, degrees per second. */
  readonly spin: number;
}

/** The surfaces a lander can land on. Water and lava have no row: they take it. */
export type SolidSurfaceKey = Exclude<SurfaceKey, 'water' | 'lava'>;

export interface Config {
  readonly sim: {
    /** Fixed step, s. */
    readonly h: number;
    /** Most pieces one step's drift is split into near a planet. */
    readonly maxSubMoves: number;
    /** Most bodies the step handles, so a set of bodies fits in one integer. */
    readonly maxBodies: number;
  };
  /**
   * The lander's shape and engine (docs/03, "The lander"). Every part is a disc: a hull at the
   * centre and two feet, in the lander's own frame with "up" along the heading.
   */
  readonly lander: {
    /** u. */
    readonly hullRadius: number;
    readonly footRadius: number;
    /** u: each foot's centre is this far either side of the centre line, and this far below. */
    readonly footX: number;
    readonly footY: number;
    /** Full-throttle acceleration along the heading, u/s^2. */
    readonly thrust: number;
    /** Full turn rate, degrees per second. */
    readonly turnRate: number;
    /** How fast the spin moves towards the commanded rate, degrees per second squared. */
    readonly turnAccel: number;
    /** Seconds of full thrust in a full tank. */
    readonly fuel: number;
  };
  /** The landing rule's limits (docs/03, "The judgement"), and rubber's bounce. */
  readonly landing: { readonly [K in SolidSurfaceKey]: LandingRow } & {
    /** Steepest ground a touchdown may be on, against the local vertical, degrees. */
    readonly maxSlope: number;
    /** Share of the speed into rubber that comes back. */
    readonly rubberBounce: number;
    /** A rebound off rubber slower than this is no bounce, u/s. */
    readonly rubberMin: number;
  };
  readonly pad: {
    /** Arc either side of a pad's angle that the compiler paints and levels, u. */
    readonly halfWidth: number;
  };
  readonly journey: {
    /** Ticks from a wreck to the respawn on the checkpoint pad. */
    readonly respawnTicks: number;
  };
  readonly gravity: {
    /** Gravity stops growing inside this fraction of a body's radius. */
    readonly softFrac: number;
  };
  readonly contact: {
    /** Contact begins this far outside touching, u. */
    readonly skin: number;
    /** Slack on the cheap distance test that skips far planets, u. */
    readonly broadMargin: number;
    /** A planet is near when the lander is within this many steps of travel of it. */
    readonly nearTravelFactor: number;
    /** Longest move of any disc between contact tests, as a fraction of the smallest disc's radius. */
    readonly maxTravelFrac: number;
    /** Sharpest inward corner a system's terrain may have, degrees. */
    readonly maxConcaveKinkDeg: number;
    /** Most two planets may move against each other in one step, u. */
    readonly railTravelMax: number;
    /** Cap on a rubber rebound, u/s. */
    readonly maxRebound: number;
  };
  readonly hazard: {
    /** A star kills inside this fraction of its radius. */
    readonly starKillFrac: number;
    /** Liquid surface height against the planet's nominal radius, u. */
    readonly liquidLevel: number;
  };
  readonly wormhole: {
    /** u. */
    readonly radius: number;
    /** Time after a warp before the lander can warp again, s. */
    readonly cooldown: number;
  };
  /** The coast prediction (docs/03, "Prediction"). */
  readonly preview: {
    /** Length of the coast line, s. */
    readonly horizon: number;
    /** Steps between recorded points. */
    readonly sampleEvery: number;
    /** Most wormhole breaks one line records. */
    readonly maxBreaks: number;
  };
  readonly orbit: {
    /** An orbit is closed when its lowest point clears the surface by this much, u. */
    readonly clearance: number;
  };
  /** The strand watch, in seconds. */
  readonly stranded: {
    readonly closedOrbit: number;
    readonly airborne: number;
    readonly orbitHint: number;
  };
  readonly events: {
    /** Events one step can report before it starts counting drops. */
    readonly capacity: number;
  };
  readonly eps: {
    /** Floor on squared distances in gravity and contact queries, u^2. */
    readonly dist2: number;
    /** Below this distance a contact normal is taken as radial, u. */
    readonly normal: number;
    /** Overlap vectors shorter than this are dropped, u. */
    readonly phasor: number;
    /** Floor on the peak that terrain noise is normalised by. */
    readonly noisePeak: number;
  };
  readonly terrain: {
    /** Target length of a surface segment, u. */
    readonly sampleSpacing: number;
    /** Fewest segments on any planet. */
    readonly minSamples: number;
    /** No vertex sits lower than this fraction of the nominal radius. */
    readonly floorFrac: number;
    /** Sine components summed for the noise, and how each is drawn. */
    readonly noiseComponents: number;
    readonly noiseFreqMin: number;
    readonly noiseFreqCount: number;
    readonly noiseAmpMin: number;
    readonly noiseAmpSpan: number;
    readonly noiseFalloff: number;
    /** Noise height when a system gives none, as a fraction of the radius. */
    readonly defaultAmpFrac: number;
    /** Arc over which the ground eases onto a flat pad, u. */
    readonly flatBlend: number;
    /** Deepest point of a dust hollow, u. */
    readonly dustDepth: number;
    /** Steepest wall of a dust hollow, rise over run. A narrow one is made shallower to keep to it. */
    readonly dustMaxSlope: number;
    /** Depth of a liquid basin, u, and the arc over which it reaches that depth, u. */
    readonly liquidDepth: number;
    readonly liquidBlend: number;
    /** A liquid's bed is at least this far under the nominal radius, u. */
    readonly shoreDepth: number;
    /** Height of the bank at a liquid's rim, u, and the arc it eases over, u. */
    readonly bankHeight: number;
    readonly bankBlend: number;
  };
  /** Padding around bodies and gates in a system's overview box, u. */
  readonly view: {
    readonly bodyPad: number;
    readonly atmoPad: number;
    readonly gatePad: number;
  };
  /** What a system file may contain. The schema reads these. */
  readonly limits: {
    readonly bodiesMax: number;
    readonly padsMax: number;
    readonly wormholesMax: number;
    readonly zonesMax: number;
    readonly featuresMax: number;
    /** u. */
    readonly radiusMin: number;
    readonly radiusMax: number;
    /** Surface gravity, u/s^2. */
    readonly gMax: number;
    /** u, either side of zero. */
    readonly coordMax: number;
    readonly orbitRMax: number;
    /** Largest `radius` a system may have, u. */
    readonly systemRMax: number;
    /** s. Periods are whole multiples of `periodStep`. */
    readonly periodMin: number;
    readonly periodMax: number;
    readonly periodStep: number;
    /** Atmosphere height, u. */
    readonly atmoHMin: number;
    readonly atmoHMax: number;
    /** Atmosphere drag, per s. */
    readonly atmoDragMax: number;
    /** Terrain noise height, u. */
    readonly ampMax: number;
    /** Feature width (sigma), degrees. */
    readonly featureWMin: number;
    readonly featureWMax: number;
    /** Feature height, u, either side of zero. */
    readonly featureHMax: number;
    /** Characters. */
    readonly nameMax: number;
    /** Largest dev multiplier. */
    readonly devMax: number;
  };
  /** Thresholds of the system validator. */
  readonly validate: {
    /** Smallest gap between two bodies, u. */
    readonly bodyGap: number;
    /** Smallest gap between two gates, u. */
    readonly gateGap: number;
    /** Longest joint period the overlap search marches through, s. */
    readonly maxJointPeriod: number;
    /** Smallest time step of that march, s. */
    readonly marchMinStep: number;
    /** Instants gravity at the pads is sampled at, per lap of the fastest orbit. */
    readonly gravitySamples: number;
    /** The most instants gravity is sampled at, whatever the orbits. */
    readonly gravityMaxSamples: number;
    /** Terrain may not dip below this fraction of the radius. */
    readonly minDepthFrac: number;
    /** A dry slope steeper than this draws a warning, degrees. */
    readonly steepDeg: number;
    /** Safety factor on the speed bound. */
    readonly speedMargin: number;
    /** Fewest segments in a liquid run and in a dust run before a warning. */
    readonly liquidMinSegments: number;
    readonly dustMinSegments: number;
    /** Most speed one step of surface gravity may give a lander, u/s. */
    readonly gravityStepMax: number;
    /** Arc between the flats of two pads on one body, at least, u. */
    readonly padGap: number;
    /** Widest a pad's flat may span of its body, degrees. */
    readonly padMaxDeg: number;
    /** Full thrust over the net gravity at a pad, at least. */
    readonly minThrustToWeight: number;
    /** A pad's body accelerating along its rail by more than this draws a warning, u/s^2. */
    readonly padRailAccel: number;
  };
  /** Defaults of the dev multipliers. */
  readonly dev: {
    readonly gravity: number;
    readonly thrust: number;
    readonly turn: number;
    readonly fuel: number;
    readonly preview: number;
    readonly limits: number;
  };
}

/** Changes to a config: for each group, any of its keys. */
export type ConfigPatch = { readonly [G in keyof Config]?: Partial<Config[G]> };

/** A frozen copy of plain data, all the way down. The argument is neither frozen nor kept. */
export function frozenCopy<T>(value: T): T;
export function frozenCopy(value: unknown): unknown {
  if (Array.isArray(value)) return Object.freeze(value.map((item) => frozenCopy<unknown>(item)));
  if (typeof value === 'object' && value !== null) {
    const copy: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) copy[key] = frozenCopy(item);
    return Object.freeze(copy);
  }
  return value;
}

export const CONFIG: Config = frozenCopy<Config>({
  sim: { h: 1 / 120, maxSubMoves: 32, maxBodies: 16 },
  // OPEN: the lander's shape and engine are docs/03's first guesses. A hull of 5 u and two feet
  // of 3 u centred 8 u either side of the centre line and 9 u below the centre, so the lander
  // stands 12 u below its centre with 7 u of clear space under the hull, 22 u across the feet
  // and 17 u tall, and its reach is hypot(8, 9) + 3 = 15.04 u. 150 u/s^2 of thrust, a turn of 200
  // degrees a second reached in about 0.08 s, and 5 s of full thrust in a tank (750 u/s of speed
  // change).
  lander: {
    hullRadius: 5,
    footRadius: 3,
    footX: 8,
    footY: 9,
    thrust: 150,
    turnRate: 200,
    turnAccel: 2400,
    fuel: 5,
  },
  // OPEN: every landing limit, the slope limit and rubber's numbers (docs/03's first guesses).
  landing: {
    pad: { vn: 28, vt: 16, tilt: 14, spin: 90 },
    rock: { vn: 22, vt: 12, tilt: 12, spin: 90 },
    dust: { vn: 36, vt: 20, tilt: 14, spin: 90 },
    ice: { vn: 24, vt: 4, tilt: 12, spin: 90 },
    rubber: { vn: 22, vt: 12, tilt: 12, spin: 90 },
    maxSlope: 20,
    rubberBounce: 0.9,
    rubberMin: 10,
  },
  // OPEN: the pad's width. 22 u of arc either side of its angle, a flat 44 u across.
  pad: { halfWidth: 22 },
  journey: { respawnTicks: 180 },
  gravity: { softFrac: 0.5 },
  contact: {
    skin: 0.25,
    broadMargin: 1,
    nearTravelFactor: 3,
    // 0.4 of the foot's 3 u is 1.2 u of travel per sub-move (docs/03, "Why it cannot tunnel").
    maxTravelFrac: 0.4,
    maxConcaveKinkDeg: 45,
    railTravelMax: 1.5,
    maxRebound: 420,
  },
  hazard: {
    starKillFrac: 0.92,
    // OPEN: a liquid takes a lander at the planet's nominal radius, before it reaches the basin
    // floor.
    liquidLevel: 0,
  },
  wormhole: { radius: 26, cooldown: 0.35 },
  // OPEN: the preview horizon. 6 s, 720 steps, times dev.preview.
  preview: { horizon: 6, sampleEvery: 2, maxBreaks: 8 },
  orbit: { clearance: 1 },
  stranded: { closedOrbit: 2.5, airborne: 30, orbitHint: 5 },
  events: { capacity: 16 },
  eps: { dist2: 1e-12, normal: 1e-6, phasor: 1e-9, noisePeak: 1e-9 },
  terrain: {
    sampleSpacing: 3.6,
    minSamples: 96,
    floorFrac: 0.5,
    noiseComponents: 5,
    noiseFreqMin: 2,
    noiseFreqCount: 7,
    noiseAmpMin: 0.4,
    noiseAmpSpan: 0.6,
    noiseFalloff: 0.7,
    defaultAmpFrac: 0.045,
    flatBlend: 14,
    // OPEN: dust lies in a shallow hollow, as Planet Golf's sand lay in a bunker, and the depth is
    // capped for a narrow one so its walls stay gentle.
    dustDepth: 4,
    dustMaxSlope: 0.5,
    liquidDepth: 7,
    liquidBlend: 10,
    shoreDepth: 1,
    bankHeight: 0.6,
    bankBlend: 10,
  },
  view: { bodyPad: 50, atmoPad: 20, gatePad: 50 },
  limits: {
    bodiesMax: 8,
    padsMax: 8,
    wormholesMax: 2,
    zonesMax: 24,
    featuresMax: 24,
    radiusMin: 20,
    radiusMax: 400,
    gMax: 10_000,
    coordMax: 100_000,
    orbitRMax: 20_000,
    systemRMax: 50_000,
    periodMin: 2,
    periodMax: 600,
    periodStep: 0.001,
    atmoHMin: 1,
    atmoHMax: 400,
    atmoDragMax: 20,
    ampMax: 40,
    featureWMin: 0.5,
    featureWMax: 90,
    featureHMax: 60,
    nameMax: 40,
    devMax: 4,
  },
  validate: {
    bodyGap: 12,
    gateGap: 10,
    maxJointPeriod: 3600,
    marchMinStep: 1 / 120,
    gravitySamples: 360,
    gravityMaxSamples: 100000,
    minDepthFrac: 0.6,
    steepDeg: 55,
    speedMargin: 2,
    liquidMinSegments: 4,
    dustMinSegments: 3,
    // OPEN: the ceiling on surface gravity. Planet Golf's came from its ball's contact (one step of
    // gravity under the speed that counts as an impact, about 1,200 u/s^2). Kept at the same
    // number until the landing rule says what a lander needs.
    gravityStepMax: 10,
    // OPEN: docs/04 asks for 10 u of arc between two pads' flats.
    padGap: 10,
    padMaxDeg: 60,
    minThrustToWeight: 1.25,
    // OPEN: how fast a pad's body may swing along its rail before the validator warns.
    padRailAccel: 20,
  },
  dev: { gravity: 1, thrust: 1, turn: 1, fuel: 1, preview: 1, limits: 1 },
});

/**
 * A new deep-frozen config: `base` with the keys in `patch` replaced. Groups are merged one level
 * deep, so a patch names only the keys it changes, and a nested value (a landing row) is replaced
 * whole. A key set to `undefined` is left as it is in `base`. Throws RangeError for a group or key
 * that `base` does not have, so a misspelt patch cannot pass as a no-op.
 */
export function deriveConfig(base: Config, patch: ConfigPatch): Config {
  const groups: Record<string, Record<string, unknown>> = {};
  for (const [group, values] of Object.entries(base)) groups[group] = { ...values };

  for (const [group, changes] of Object.entries(patch)) {
    // An own-key test, not a lookup: a patch read from JSON can carry a key such as "__proto__",
    // and a lookup of that name finds Object.prototype, which the loop below would then write to.
    if (!Object.hasOwn(groups, group)) throw new RangeError(`config has no group "${group}"`);
    const merged = groups[group];
    if (changes === undefined) continue;
    for (const [key, value] of Object.entries(changes)) {
      if (!Object.hasOwn(merged, key)) throw new RangeError(`config.${group} has no key "${key}"`);
      if (value !== undefined) merged[key] = value;
    }
  }
  // The loops above keep every group and key of `base` and add none, so this has Config's shape.
  return frozenCopy(groups) as unknown as Config;
}

/**
 * Eight lowercase hex digits that identify a config's values. Two configs with the same values
 * have the same hash, whichever objects hold them. The hash is of the JSON text, so it follows
 * key order: `deriveConfig` keeps the order of groups and keys, but a nested value in a patch (a
 * landing row) is taken with the key order it was written in.
 */
export function configHash(config: Config): string {
  return hashString(JSON.stringify(config)).toString(16).padStart(8, '0');
}

/** The fixed step, for code that needs only that. */
export const PHYSICS_STEP_SECONDS: number = CONFIG.sim.h;

/**
 * Multipliers from the Tuning panel (docs/03, "Configuration and tuning"). They scale a config's
 * numbers and never edit them. A game played with any of them off 1 banks no distance.
 */
export interface DevTuning {
  readonly gravity: number;
  readonly thrust: number;
  readonly turn: number;
  readonly fuel: number;
  readonly preview: number;
  /** Scales every solid surface's `vn`, `vt` and `tilt` limit alike (not spin, not slope). */
  readonly limits: number;
}

/** The dev tuning a config asks for when nobody has touched the Tuning panel. */
function defaultDev(config: Config): DevTuning {
  const { gravity, thrust, turn, fuel, preview, limits } = config.dev;
  return Object.freeze({ gravity, thrust, turn, fuel, preview, limits });
}

/** Every multiplier 1. */
export const DEFAULT_DEV: DevTuning = defaultDev(CONFIG);

/**
 * What the step, contact and prediction code read: a config and a dev tuning resolved into one
 * flat, frozen record, with times turned into whole steps, angles into radians and squares taken
 * where a value is only compared. Surface tables are indexed by SurfaceId.
 */
export interface Tuning {
  /** Hash of the config this was resolved from. A system compiled with another config is refused. */
  readonly configHash: string;
  readonly h: number;
  /** Dev multiplier on every body's mu. */
  readonly gravity: number;

  // The lander's shape (docs/03, "The lander").
  readonly hullR: number;
  readonly footR: number;
  readonly footX: number;
  readonly footY: number;
  /** The smallest and the largest of the discs' radii. */
  readonly minDiscR: number;
  readonly maxDiscR: number;
  /** The furthest any part of the lander is from its centre, u: the broad phase and clearances. */
  readonly reach: number;
  /** Full-throttle acceleration, u/s^2, with the dev multiplier. */
  readonly thrust: number;
  /** Full turn rate, rad/s, and the spin's rate of change, rad/s^2, with the dev multiplier. */
  readonly turnRate: number;
  readonly turnAccel: number;
  /**
   * A full tank, in whole fuel units: `round(lander.fuel * dev.fuel * 8 / h)`. Full throttle (8)
   * burns 8 units a tick, so this is `lander.fuel * dev.fuel` seconds of full thrust.
   */
  readonly fuelUnits: number;

  // The landing rule. Tables by SurfaceId; the liquids' entries are 0.
  /** u/s. */
  readonly landVn: F64;
  readonly landVt: F64;
  /** Radians. */
  readonly landTilt: F64;
  /** Radians per second. */
  readonly landSpin: F64;
  /** Radians. */
  readonly maxSlope: number;
  readonly rubberBounce: number;
  readonly rubberMin: number;
  readonly maxRebound: number;

  /** u of arc either side of a pad's angle. */
  readonly padHalfWidth: number;
  readonly respawnTicks: number;

  // Contact.
  readonly skin: number;
  readonly broadMargin: number;
  readonly nearTravelFactor: number;
  /** Longest move of any disc between contact tests, u. */
  readonly maxTravel: number;
  readonly maxSubMoves: number;

  readonly gateR2: number;
  readonly warpSteps: number;
  /** The coast line's length in steps, with the dev multiplier. */
  readonly previewSteps: number;
  readonly sampleEvery: number;
  readonly maxBreaks: number;
  readonly orbitClearance: number;
  readonly epsDist2: number;
  readonly epsNormal: number;
}

/** A set of bodies is one bit each in a small integer, which holds 30 bits without boxing. */
const BODY_MASK_BITS = 30;
/** Atmosphere drag is applied explicitly, once per step, and stays well behaved under this. */
const MAX_DRAG_PER_STEP = 0.25;

function invariant(holds: boolean, rule: number, text: string): void {
  if (!holds) throw new RangeError(`config invariant ${rule} broken: ${text}`);
}

/** The radii of the lander's discs: the smallest and the largest, and its reach. */
function discs(config: Config): { min: number; max: number; reach: number } {
  const { hullRadius, footRadius, footX, footY } = config.lander;
  const foot = Math.sqrt(footX * footX + footY * footY) + footRadius;
  return {
    min: Math.min(hullRadius, footRadius),
    max: Math.max(hullRadius, footRadius),
    reach: Math.max(hullRadius, foot),
  };
}

/**
 * The guarantees the contact code is built on (docs/03, "Why it cannot tunnel", written out in
 * full at the top of landing.ts), lifted from Planet Golf with the smallest of the lander's discs
 * (the foot) in place of the ball. Each comparison is written so that a NaN fails it.
 *
 * Checked against the step as built: the step counts the turn's sweep at the reach inside
 * `maxTravel` when it chooses its pieces, a foot that skims solid ground keeps its speed along it
 * (so the bounce in rules 1 and 2 is at least 1), and a push out moves every disc by the
 * penetration of the one pushed, which rule 2's margin covers. Rule 9 is the turn's share of the
 * most a step can be split into; the validator's `speed-bound` rule holds the speed's share to
 * `1 / speedMargin` of it.
 */
function checkInvariants(config: Config, dev: DevTuning): void {
  const { sim, contact, limits, landing, lander, pad, journey } = config;
  const { min, reach } = discs(config);
  const bounce = Math.max(1, landing.rubberBounce);
  const maxTravel = contact.maxTravelFrac * min;

  invariant(sim.h > 0, 7, 'sim.h must be above 0');
  invariant(
    lander.hullRadius > 0 &&
      lander.footRadius > 0 &&
      lander.footX >= 0 &&
      lander.footY >= 0 &&
      lander.thrust > 0 &&
      lander.turnRate > 0 &&
      lander.turnAccel > 0 &&
      lander.fuel >= 0 &&
      pad.halfWidth > 0 &&
      Number.isInteger(journey.respawnTicks) &&
      journey.respawnTicks >= 0,
    8,
    'the lander needs discs of some size, feet at no negative offset, thrust and turn above 0 and ' +
      'fuel of 0 or more; a pad needs some width and the respawn a whole number of ticks',
  );
  // The bound divides by the cosine of the kink, so it only means something below 90 degrees.
  // Past that the cosine is negative and the ratio would pass as a small number.
  const kinkCos = cos(contact.maxConcaveKinkDeg * DEG);
  invariant(
    kinkCos > 0 && (contact.maxTravelFrac * bounce) / kinkCos < 1,
    1,
    'a move after a bounce in the sharpest allowed corner must travel less than the smallest ' +
      'disc radius, and that corner must be under 90 degrees ' +
      '(contact.maxTravelFrac, landing.rubberBounce, contact.maxConcaveKinkDeg)',
  );
  invariant(
    maxTravel * bounce + contact.railTravelMax < min + contact.skin,
    2,
    'travel after a bounce plus rail travel must stay under the smallest disc radius plus the ' +
      'skin (contact.maxTravelFrac, landing.rubberBounce, contact.railTravelMax, contact.skin)',
  );
  invariant(
    limits.atmoDragMax * sim.h < MAX_DRAG_PER_STEP,
    3,
    `limits.atmoDragMax times sim.h must be under ${MAX_DRAG_PER_STEP}`,
  );
  invariant(
    sim.maxBodies <= BODY_MASK_BITS && limits.bodiesMax <= sim.maxBodies,
    5,
    `sim.maxBodies must be at most ${BODY_MASK_BITS} and limits.bodiesMax at most sim.maxBodies`,
  );
  const max = limits.devMax;
  invariant(
    dev.gravity >= 0 &&
      dev.gravity <= max &&
      dev.fuel >= 0 &&
      dev.fuel <= max &&
      dev.thrust > 0 &&
      dev.thrust <= max &&
      dev.turn > 0 &&
      dev.turn <= max &&
      dev.preview > 0 &&
      dev.preview <= max &&
      dev.limits > 0 &&
      dev.limits <= max,
    6,
    'dev gravity and fuel must be within 0..limits.devMax, and dev thrust, turn, preview and ' +
      'limits above 0 and at most limits.devMax',
  );
  // The turn's sweep at the reach in one tick, with the dev multiplier, must fit in what the
  // speed bound leaves of the most a step can be split into. The validator holds a lander's
  // travel at its system's speed bound to 1 / speedMargin of it, so the two together never need
  // more pieces than sim.maxSubMoves (landing.ts, rule 4).
  const sweep = lander.turnRate * DEG * dev.turn * reach * sim.h;
  const budget = sim.maxSubMoves * maxTravel;
  invariant(
    sweep <= budget * (1 - 1 / config.validate.speedMargin),
    9,
    "the turn's sweep at the lander's reach in one tick must fit in what the speed bound " +
      'leaves of sim.maxSubMoves pieces of maxTravel (lander.turnRate, dev.turn, ' +
      'validate.speedMargin, sim.maxSubMoves, contact.maxTravelFrac)',
  );
}

/**
 * Resolves a config and a dev tuning into the record the step reads. `config` defaults to CONFIG.
 * `dev` defaults to what that config asks for (its `dev` group), which for CONFIG is DEFAULT_DEV.
 * Throws RangeError if an invariant fails.
 */
export function resolveTuning(
  config: Config = CONFIG,
  dev: DevTuning = defaultDev(config),
): Tuning {
  checkInvariants(config, dev);
  const { sim, contact, eps, lander, landing, preview, wormhole } = config;
  const h = sim.h;
  const steps = (seconds: number): number => Math.round(seconds / h);
  const { min, max, reach } = discs(config);

  const landVn = new Float64Array(SURFACE_COUNT);
  const landVt = new Float64Array(SURFACE_COUNT);
  const landTilt = new Float64Array(SURFACE_COUNT);
  const landSpin = new Float64Array(SURFACE_COUNT);
  for (let id = 0; id < SURFACE_COUNT; id++) {
    const key = SURFACE_KEYS[id];
    if (key === 'water' || key === 'lava') continue;
    const row = landing[key];
    landVn[id] = row.vn * dev.limits;
    landVt[id] = row.vt * dev.limits;
    landTilt[id] = row.tilt * DEG * dev.limits;
    landSpin[id] = row.spin * DEG;
  }

  return Object.freeze({
    configHash: configHash(config),
    h,
    gravity: dev.gravity,
    hullR: lander.hullRadius,
    footR: lander.footRadius,
    footX: lander.footX,
    footY: lander.footY,
    minDiscR: min,
    maxDiscR: max,
    reach,
    thrust: lander.thrust * dev.thrust,
    // OPEN: the turn multiplier scales the rate and how fast it is reached alike.
    turnRate: lander.turnRate * DEG * dev.turn,
    turnAccel: lander.turnAccel * DEG * dev.turn,
    fuelUnits: Math.round((lander.fuel * dev.fuel * 8) / h),
    landVn,
    landVt,
    landTilt,
    landSpin,
    maxSlope: landing.maxSlope * DEG,
    rubberBounce: landing.rubberBounce,
    rubberMin: landing.rubberMin,
    maxRebound: contact.maxRebound,
    padHalfWidth: config.pad.halfWidth,
    respawnTicks: config.journey.respawnTicks,
    skin: contact.skin,
    broadMargin: contact.broadMargin,
    nearTravelFactor: contact.nearTravelFactor,
    maxTravel: contact.maxTravelFrac * min,
    maxSubMoves: sim.maxSubMoves,
    gateR2: wormhole.radius * wormhole.radius,
    warpSteps: steps(wormhole.cooldown),
    previewSteps: steps(preview.horizon * dev.preview),
    sampleEvery: preview.sampleEvery,
    maxBreaks: preview.maxBreaks,
    orbitClearance: config.orbit.clearance,
    epsDist2: eps.dist2,
    epsNormal: eps.normal,
  });
}

/** CONFIG with DEFAULT_DEV. */
export const DEFAULT_TUNING: Tuning = resolveTuning();
