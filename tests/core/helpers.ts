import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../../src/core/config';
import type { Config } from '../../src/core/config';
import { hash32, hashString } from '../../src/core/rng';
import { parseSystem } from '../../src/core/schema';
import type { FeatureDoc, PlanetDoc, SystemDoc, ZoneDoc } from '../../src/core/schema';
import { compileSystem } from '../../src/core/system';
import { isLiquid, surfaceRadius } from '../../src/core/terrain';
import { Surface, SURFACE_KEYS } from '../../src/core/types';
import type { F64, System, Terrain } from '../../src/core/types';

/*
 * Shared by the core tests: the system files, system documents built in code, a hash of a
 * compiled system, and a disc aimed at a planet's surface. Lifted from Planet Golf's level
 * helpers.
 *
 * Property tests do not need system files. They build a document here, with exactly the bodies
 * the property is about. Every document this file hands out has been through `parseSystem`, so it
 * is one a system file could hold. It need not pass `validateSystem`: a star 6,000 u from its pad
 * is no place to fly.
 *
 * Each call returns a fresh, mutable document, so a test may change it before compiling. A
 * changed document should go through `parsed` again.
 */

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SYSTEMS_DIR = 'src/systems';
const FIXTURES_DIR = 'tests/fixtures/systems';

const filesIn = (folder: string, wanted: RegExp): string[] =>
  readdirSync(path.join(ROOT, folder))
    .filter((name) => wanted.test(name))
    .sort()
    .map((name) => `${folder}/${name}`);

/** The hand-made system files the game loads, sorted, as paths from the repo root. */
export const GAME_SYSTEM_FILES: readonly string[] = Object.freeze(filesIn(SYSTEMS_DIR, /\.json$/));
/** The home system. */
export const HOME_FILE = `${SYSTEMS_DIR}/home.json`;
/** The frozen test systems `fx-surfaces` and `fx-moon`. */
export const FIXTURE_FILES: readonly string[] = Object.freeze(
  filesIn(FIXTURES_DIR, /^fx-.+\.json$/),
);
/** Every system file: the game's, then the fixtures. */
export const SYSTEM_FILES: readonly string[] = Object.freeze([
  ...GAME_SYSTEM_FILES,
  ...FIXTURE_FILES,
]);

/** `raw` as a checked system document. Throws, with the issues, if `parseSystem` refuses it. */
export function parsed(raw: unknown): SystemDoc {
  const result = parseSystem(raw);
  if (!result.ok) {
    throw new Error(`not a system document: ${JSON.stringify(result.issues, null, 2)}`);
  }
  return result.doc;
}

/** Reads and parses a system file. `file` is a path from the repo root, as in `SYSTEM_FILES`. */
export function readSystemDoc(file: string): SystemDoc {
  try {
    return parsed(JSON.parse(readFileSync(path.join(ROOT, file), 'utf8')));
  } catch (error) {
    throw new Error(`${file} could not be loaded`, { cause: error });
  }
}

/** Reads, parses and compiles a system file. */
export function compileFile(file: string, config: Config = CONFIG): System {
  return compileSystem(readSystemDoc(file), config);
}

/** The planets of a document, in authored order. */
export function planetDocs(doc: SystemDoc): PlanetDoc[] {
  return doc.bodies.flatMap((body) => (body.kind === 'planet' ? [body] : []));
}

/** What a test may ask of a planet built here. Anything left out is the helper's default. */
export interface PlanetOptions {
  /** Nominal radius, u. */
  readonly R: number;
  /** Surface gravity, u/s^2. 0 makes the planet massless. */
  readonly g: number;
  /** Default 1. */
  readonly seed?: number;
  /** Noise height, u. The default is 0: a round planet. */
  readonly amp?: number;
  readonly base?: ZoneDoc['type'];
  readonly zones?: readonly ZoneDoc[];
  readonly features?: readonly FeatureDoc[];
  readonly atmo?: { readonly h: number; readonly drag: number };
}

/**
 * The terrain keys of a planet document. Only what the test asked for is written, as in a level
 * file, apart from `amp`: left out, the compiler would add noise, and a helper planet is round
 * unless asked.
 */
function terrainOf(options: PlanetOptions): PlanetDoc['terrain'] {
  const terrain: PlanetDoc['terrain'] = { seed: options.seed ?? 1, amp: options.amp ?? 0 };
  if (options.base !== undefined) terrain.base = options.base;
  if (options.zones !== undefined) terrain.zones = options.zones.map((zone) => ({ ...zone }));
  if (options.features !== undefined) {
    terrain.features = options.features.map((feature) => ({ ...feature }));
  }
  return terrain;
}

/** Compass angles of the two pads on a helper planet: left and right, half a turn apart. */
export const HELPER_PAD_AT = 270;
export const HELPER_PAD2_AT = 90;

/** Far enough for an escape test to reach ten radii of the largest planet a system may hold. */
const DEFAULT_SYSTEM_R = 5000;

export interface OnePlanetOptions extends PlanetOptions {
  /** The system's radius about the planet's centre. Default 5,000 u. */
  readonly radius?: number;
}

/**
 * A system with one planet, `ground`, at the origin. Its pads are at compass 270 and 90, so the
 * two flats sit at the planet's left and right. A test that wants bare ground keeps 40 u of arc
 * away from both: a pad reaches 22 u from its angle and the ground eases onto it over another
 * 14 u.
 *
 * With `amp` left at 0 this is the "round planet" of the test plan.
 */
export function onePlanetDoc(options: OnePlanetOptions): SystemDoc {
  const ground: PlanetDoc = {
    id: 'ground',
    kind: 'planet',
    name: 'Ground',
    R: options.R,
    g: options.g,
    x: 0,
    y: 0,
    terrain: terrainOf(options),
  };
  if (options.atmo !== undefined) ground.atmo = { ...options.atmo };
  return parsed({
    schema: 1,
    id: 'one-planet',
    name: 'One Planet',
    bodies: [ground],
    pads: [
      { body: 'ground', at: HELPER_PAD_AT },
      { body: 'ground', at: HELPER_PAD2_AT },
    ],
    radius: options.radius ?? DEFAULT_SYSTEM_R,
  });
}

/** How far the pad planet of `starDoc` is from the star, u. */
export const STAR_PAD_DISTANCE = 6000;

export interface StarOptions {
  readonly kind: 'sun' | 'blackhole';
  /** Nominal radius, u. The star kills inside `hazard.starKillFrac` of it. */
  readonly R: number;
  /** Surface gravity, u/s^2. */
  readonly g: number;
  /** The system's radius about the star. Default 8,000 u, which holds the pad. */
  readonly radius?: number;
}

/**
 * A star, `star`, alone at the origin, for orbit, flyby and star-death tests. Every system needs
 * a pad on a planet, so there is one, `pad`, at (6000, 0): it has no mass (`g: 0`), so it bends
 * nothing, and it is far enough away that a flight about the star never meets it.
 */
export function starDoc(options: StarOptions): SystemDoc {
  return parsed({
    schema: 1,
    id: 'star-and-pad',
    name: 'Star and Pad',
    bodies: [
      { id: 'star', kind: options.kind, name: 'Star', R: options.R, g: options.g, x: 0, y: 0 },
      {
        id: 'pad',
        kind: 'planet',
        name: 'Pad',
        R: 40,
        g: 0,
        x: STAR_PAD_DISTANCE,
        y: 0,
        terrain: { seed: 1, amp: 0 },
      },
    ],
    pads: [{ body: 'pad', at: HELPER_PAD_AT }],
    radius: options.radius ?? 8000,
  });
}

export interface RailOptions extends Partial<PlanetOptions> {
  /** Radius of the orbit, u. */
  readonly orbitR?: number;
  /** Seconds per lap. Negative runs the other way. */
  readonly period?: number;
  /** Compass degrees at time 0. */
  readonly phase?: number;
  /** The system's radius about the pivot. Default 5,000 u. */
  readonly radius?: number;
}

/**
 * A planet on a rail: `moon` circles `pivot`, an anchor at the origin, so the only mass in the
 * system is the one that moves. Anything not asked for is Planet Golf's rail helper: R 52, g 150,
 * an orbit of 400 u in 44 s from compass 300, rock, seed 9 and, unlike the other helpers, noise of
 * 2.5 u. The pads are at compass 270 and 90 on the moon.
 */
export function railDoc(options: RailOptions = {}): SystemDoc {
  const planet: PlanetOptions = {
    R: options.R ?? 52,
    g: options.g ?? 150,
    seed: options.seed ?? 9,
    amp: options.amp ?? 2.5,
    base: options.base ?? 'rock',
    zones: options.zones,
    features: options.features,
  };
  const moon: PlanetDoc = {
    id: 'moon',
    kind: 'planet',
    name: 'Moon',
    R: planet.R,
    g: planet.g,
    parent: 'pivot',
    orbitR: options.orbitR ?? 400,
    period: options.period ?? 44,
    phase: options.phase ?? 300,
    terrain: terrainOf(planet),
  };
  if (options.atmo !== undefined) moon.atmo = { ...options.atmo };
  return parsed({
    schema: 1,
    id: 'planet-on-a-rail',
    name: 'Planet on a Rail',
    bodies: [{ id: 'pivot', kind: 'anchor', x: 0, y: 0 }, moon],
    pads: [
      { body: 'moon', at: HELPER_PAD_AT },
      { body: 'moon', at: HELPER_PAD2_AT },
    ],
    radius: options.radius ?? DEFAULT_SYSTEM_R,
  });
}

/**
 * Moons of moons, for what depends on a chain of orbits: `hub` is fixed at (100, -50), `moon`
 * circles it, `mini` circles the moon the other way round, and `speck` circles `mini`. The three
 * periods (44 s, -7.5 s and 2.4 s) share no simple ratio but all repeat together every 660 s,
 * which is a whole number of ticks. A pad is on the hub and another on the moon.
 *
 * The bodies pass through each other. This is a system for the rails, not for a lander.
 */
export function nestedMoonsDoc(): SystemDoc {
  const terrain = (seed: number): PlanetDoc['terrain'] => ({ seed, amp: 0 });
  return parsed({
    schema: 1,
    id: 'nested-moons',
    name: 'Nested Moons',
    bodies: [
      {
        id: 'hub',
        kind: 'planet',
        name: 'Hub',
        R: 120,
        g: 250,
        x: 100,
        y: -50,
        terrain: terrain(1),
      },
      {
        id: 'moon',
        kind: 'planet',
        name: 'Moon',
        R: 52,
        g: 150,
        parent: 'hub',
        orbitR: 400,
        period: 44,
        phase: 300,
        terrain: terrain(2),
      },
      {
        id: 'mini',
        kind: 'planet',
        name: 'Mini',
        R: 24,
        g: 60,
        parent: 'moon',
        orbitR: 110,
        period: -7.5,
        phase: 120,
        terrain: terrain(3),
      },
      {
        id: 'speck',
        kind: 'planet',
        name: 'Speck',
        R: 20,
        g: 40,
        parent: 'mini',
        orbitR: 45,
        period: 2.4,
        phase: 200,
        terrain: terrain(4),
      },
    ],
    pads: [
      { body: 'hub', at: HELPER_PAD_AT },
      { body: 'moon', at: HELPER_PAD2_AT },
    ],
    radius: DEFAULT_SYSTEM_R,
  });
}

/**
 * Eight hex digits that change if anything in a compiled system changes: every number, down to
 * the sign of a zero, every element of every typed array, and every string and flag. Two systems
 * compiled from the same document with the same config have the same hash. The simulation must
 * never write to a system, so a test hashes before and after a long run and compares.
 */
export function hashSystem(system: System): string {
  const float = new Float64Array(1);
  const halves = new Uint32Array(float.buffer);
  let hash = 0;
  const mix = (word: number): void => {
    hash = hash32(hash, word);
  };
  const visit = (value: unknown): void => {
    if (typeof value === 'number') {
      // The bits of the double, so 0 and -0 differ and a NaN is a value like any other.
      float[0] = value;
      mix(halves[0]);
      mix(halves[1]);
    } else if (typeof value === 'string') {
      mix(hashString(value));
    } else if (typeof value === 'boolean') {
      mix(value ? 1 : 2);
    } else if (value === null) {
      mix(3);
    } else if (ArrayBuffer.isView(value)) {
      const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      mix(bytes.length);
      bytes.forEach(mix);
    } else if (Array.isArray(value)) {
      mix(value.length);
      value.forEach(visit);
    } else if (typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) {
        mix(hashString(key));
        visit(item);
      }
    } else {
      throw new TypeError(`a compiled system should not hold a ${typeof value}`);
    }
  };
  visit(system);
  return hash.toString(16).padStart(8, '0');
}

/** Where and how fast to set a disc flying. World frame. */
export interface Approach {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
}

export interface ApproachOptions {
  /** Polar angle about the planet's centre of the surface point aimed at, radians. */
  readonly angle: number;
  /** Angle of the path from the outward radial there, radians. 0 comes straight down. */
  readonly incidence: number;
  /** Speed relative to the planet, u/s. */
  readonly speed: number;
  /** Extra distance to start back along the path, u. Default 0. */
  readonly back?: number;
}

/** How far outside a planet's highest ground an approach starts, u, measured to the centre. */
export const APPROACH_CLEARANCE = 8;

/**
 * A point aimed at a planet's surface, for the contact tests: the straight line that would carry
 * it to the surface point at `angle`, arriving at `incidence` from the outward radial, at `speed`
 * relative to the planet. `bodies` is where the bodies are when it sets off.
 *
 * The start is where that line crosses the circle `APPROACH_CLEARANCE` outside the planet's
 * highest ground, plus `back` further out, so it starts clear of the terrain whatever its shape.
 * Moving the start back by a fraction of one step's travel changes where in a step it arrives and
 * nothing else. Gravity, if it is on, bends the line.
 */
export function approach(
  system: System,
  bodies: F64,
  body: number,
  options: ApproachOptions,
): Approach {
  const planet = system.bodies[body];
  const terrain = planet.terrain;
  if (terrain === null) throw new Error(`body ${body} is not a planet`);
  const k = 4 * body;
  const reach = surfaceRadius(terrain, options.angle);
  const sx = Math.cos(options.angle) * reach;
  const sy = Math.sin(options.angle) * reach;
  // The way it comes from: the outward radial, turned by the incidence.
  const ux = Math.cos(options.angle + options.incidence);
  const uy = Math.sin(options.angle + options.incidence);
  // |S + u * distance| = start radius, for the root on the outward side.
  const startR = planet.maxR + APPROACH_CLEARANCE;
  const along = sx * ux + sy * uy;
  const distance =
    -along + Math.sqrt(along * along + startR * startR - reach * reach) + (options.back ?? 0);
  return {
    x: bodies[k] + sx + ux * distance,
    y: bodies[k + 1] + sy + uy * distance,
    vx: bodies[k + 2] - ux * options.speed,
    vy: bodies[k + 3] - uy * options.speed,
  };
}

/** The point of a planet's outline nearest some point, in the body's own frame. */
export interface Nearest {
  /** Distance from the point to the outline, u. */
  readonly distance: number;
  /** The segment the nearest point is on. On a tie, the lowest index. */
  readonly seg: number;
  readonly x: number;
  readonly y: number;
  /**
   * Every segment that near, to within 1e-12 u, in index order. Two of them when the nearest
   * point is a vertex that two segments share.
   */
  readonly tied: readonly number[];
}

/**
 * The nearest point of a planet's outline to `(px, py)`, found by trying every segment. Slow
 * and plain on purpose: this is what the contact query's windowed search is checked against.
 */
export function nearestOnOutline(terrain: Terrain, px: number, py: number): Nearest {
  let best = { distance: Infinity, seg: -1, x: 0, y: 0 };
  const distances: number[] = [];
  for (let i = 0; i < terrain.n; i++) {
    const ax = terrain.x[i];
    const ay = terrain.y[i];
    const ex = terrain.x[i + 1] - ax;
    const ey = terrain.y[i + 1] - ay;
    const t = Math.min(1, Math.max(0, ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey)));
    const x = ax + ex * t;
    const y = ay + ey * t;
    const distance = Math.hypot(px - x, py - y);
    distances.push(distance);
    if (distance < best.distance) best = { distance, seg: i, x, y };
  }
  const tied = distances.flatMap((distance, i) => (distance - best.distance <= 1e-12 ? [i] : []));
  return { ...best, tied };
}

/**
 * Breaches of the terrain guarantees the contact code relies on (Planet Golf's M1 core contract,
 * D.1), as text. Empty when they all hold:
 *
 * - every vertex of a pad run is at one radius, exactly;
 * - both rim vertices of a liquid run are at or above the bank height;
 * - every vertex inside a liquid run is at or below the shore depth;
 * - the runs describe the painted surfaces with no gap or overlap.
 *
 * `R` is the planet's nominal radius. `config` is the one the terrain was built with.
 */
export function terrainBreaches(t: Terrain, R: number, config: Config = CONFIG): string[] {
  const tc = config.terrain;
  const n = t.n;
  const breaches: string[] = [];
  let covered = 0;
  t.runs.forEach((run, k) => {
    const name = `${SURFACE_KEYS[run.surface]} run at ${run.first}`;
    covered += run.count;
    for (let j = 0; j < run.count; j++) {
      if (t.surf[(run.first + j) % n] !== run.surface) {
        breaches.push(`${name}: segment ${j} is another surface`);
      }
    }
    // One surface all the way round is left unshaped: it has no edge, so no rim and no bed.
    if (t.runs.length === 1) return;
    const next = t.runs[(k + 1) % t.runs.length];
    if (next.first !== (run.first + run.count) % n) breaches.push(`${name}: a gap follows it`);
    if (next.surface === run.surface) breaches.push(`${name}: it should be one with the next`);

    if (run.surface === Surface.pad) {
      for (let j = 0; j <= run.count; j++) {
        const v = (run.first + j) % n;
        if (t.r[v] !== t.r[run.first]) breaches.push(`${name}: vertex ${v} is off level`);
      }
    }
    if (isLiquid(run.surface)) {
      for (const v of [run.first, (run.first + run.count) % n]) {
        if (!(t.r[v] >= R + tc.bankHeight)) breaches.push(`${name}: rim ${v} is under the bank`);
      }
      for (let j = 1; j < run.count; j++) {
        const v = (run.first + j) % n;
        if (!(t.r[v] <= R - tc.shoreDepth)) breaches.push(`${name}: bed ${v} is too shallow`);
      }
    }
  });
  if (covered !== n) breaches.push(`the runs cover ${covered} of ${n} segments`);
  return breaches;
}
