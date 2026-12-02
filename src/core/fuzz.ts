/**
 * The fuzz (docs/03, "How it is tested"): many flights of seeded random inputs on one system, each
 * flown to its end by `runFlight` and sorted by how it ended. It is what shows the contact code
 * never needs its failsafe, never loses a lander to a NaN, and that every flight ends: landed,
 * wrecked, in a true orbit or escaping.
 *
 * Half the cases lift off a random pad at full throttle and then fly random inputs. The other
 * half start in the air above a random planet, at a random height, speed, heading, spin and fuel,
 * and fly random inputs from there. The inputs are held for random stretches: a random turn, and
 * a throttle that is off half the time.
 *
 * Every case seeds its own stream from the options' seed, the system's id and its index, so any
 * case can be flown again on its own, and a failure the fuzz reports can be pasted into a test.
 *
 * Build-time code: it runs in tests and tools, and may allocate per case. The flights themselves
 * reuse one world, one lander and one result.
 */
import { bodiesAt, createBodies } from './bodies';
import { CONFIG } from './config';
import type { Config, Tuning } from './config';
import { createFlightResult, Outcome, OUTCOME_COUNT, runFlight } from './flight';
import { createJourney } from './journey';
import { createLander, packInput, THROTTLE_STEPS, TURN_STEPS } from './lander';
import { cos, sin, TAU } from './maths';
import { createRng, hash32, hashString, nextFloat } from './rng';
import { Status } from './types';
import type { System } from './types';
import { speedBound } from './validate';
import { copyWorld, createWorld, placeOnPad } from './world';

/**
 * The fuzz's own numbers. They shape the test, not the game, so they are options with a default
 * and not part of the hashed config.
 */
export interface FuzzOptions {
  readonly seed: number;
  readonly cases: number;
  /** Length of every flight, s. */
  readonly seconds: number;
  /** Longest and shortest stretch an input is held for, s. */
  readonly holdMin: number;
  readonly holdMax: number;
  /** Longest full-throttle lift-off from a pad, s. */
  readonly liftMax: number;
  /** Highest an air start may be above a planet's highest ground, past the lander's reach, u. */
  readonly heightMax: number;
  /** Fastest an air start may move against its planet, as a share of circular speed there. */
  readonly speedShare: number;
  /** Fewest u/s an air start's speed range reaches, for a planet with little gravity. */
  readonly speedFloor: number;
  /** Air starts tried before a case gives up on finding clear space. */
  readonly tries: number;
  /**
   * Longest a flight still coming down at the end may coast on, engine off, to finish its orbit,
   * s. One that comes all the way round without touching anything is in a true orbit.
   */
  readonly settleMax: number;
}

export const DEFAULT_FUZZ: FuzzOptions = Object.freeze({
  seed: 1,
  cases: 100,
  seconds: 120,
  holdMin: 0.05,
  holdMax: 1.5,
  liftMax: 1.5,
  heightMax: 300,
  speedShare: 1.5,
  speedFloor: 40,
  tries: 32,
  settleMax: 3600,
});

/** One fuzz case: where it starts and the inputs it flies. */
export interface FuzzCase {
  readonly index: number;
  /** The pad it lifts off, or -1 for an air start. */
  readonly pad: number;
  /** An air start: the lander's state at tick 0. */
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly heading: number;
  readonly spin: number;
  readonly fuel: number;
  /** One packed input per tick. */
  readonly inputs: Int32Array;
}

/** What a fuzz run found. */
export interface FuzzReport {
  /** Flights run, and cases skipped because no clear air start was found. */
  flights: number;
  skipped: number;
  /** Flights by how they ended, indexed by OutcomeId. */
  readonly outcomes: Int32Array;
  /** Flights in which the radial failsafe ran. */
  recoveries: number;
  /** Flights faster than `validate.speedMargin` times the system's speed bound. */
  overspeed: number;
  /**
   * Flights that were still coming down at the end and were coasted on to finish their orbit.
   * Their outcome is how that ended.
   */
  settled: number;
  /** The fastest flight's largest world-frame speed, and the system's speed bound, u/s. */
  maxSpeed: number;
  speedBound: number;
  /** The first 12 cases that ended in a NaN, a timeout, a recovery or too fast. */
  readonly worst: FuzzCase[];
}

/** How many failing cases a report keeps. */
const WORST_KEPT = 12;

/** A whole number from `lo` to `hi`, uniform. */
function between(rng: ReturnType<typeof createRng>, lo: number, hi: number): number {
  return lo + Math.min(hi - lo, Math.floor(nextFloat(rng) * (hi - lo + 1)));
}

/** Fills `inputs` from `from` on with random stretches of held input. */
function randomInputs(
  rng: ReturnType<typeof createRng>,
  inputs: Int32Array,
  from: number,
  tuning: Tuning,
  options: FuzzOptions,
): void {
  const holdMin = Math.max(1, Math.round(options.holdMin / tuning.h));
  const holdMax = Math.max(holdMin, Math.round(options.holdMax / tuning.h));
  let k = from;
  while (k < inputs.length) {
    const hold = between(rng, holdMin, holdMax);
    const turn = nextFloat(rng) < 0.4 ? 0 : between(rng, -TURN_STEPS, TURN_STEPS);
    const throttle = nextFloat(rng) < 0.5 ? 0 : between(rng, 1, THROTTLE_STEPS);
    const input = packInput(turn, throttle);
    const end = Math.min(inputs.length, k + hold);
    for (; k < end; k++) inputs[k] = input;
  }
}

/** The lander's reach clears every planet's highest ground and every star's kill radius. */
function inClearSpace(
  system: System,
  bodies: Float64Array,
  x: number,
  y: number,
  tuning: Tuning,
): boolean {
  for (let i = 0; i < system.bodies.length; i++) {
    const body = system.bodies[i];
    if (body.maxR === 0) continue;
    const dx = x - bodies[4 * i];
    const dy = y - bodies[4 * i + 1];
    const clear = body.maxR + tuning.reach + tuning.broadMargin;
    if (dx * dx + dy * dy <= clear * clear) return false;
  }
  for (const gate of system.gates) {
    const dx = x - gate.x;
    const dy = y - gate.y;
    if (dx * dx + dy * dy <= tuning.gateR2) return false;
  }
  return true;
}

/**
 * Case `index` of a fuzz run, or null when no clear air start was found in `options.tries`. The
 * case's stream is seeded by `options.seed`, the system's id and `index` alone, so it is the same
 * however many cases ran before it.
 */
export function fuzzCase(
  system: System,
  tuning: Tuning,
  options: FuzzOptions,
  index: number,
): FuzzCase | null {
  const rng = createRng(hash32(hash32(options.seed, hashString(system.id)), index));
  const ticks = Math.round(options.seconds / tuning.h);
  const inputs = new Int32Array(ticks);
  if (nextFloat(rng) < 0.5 && system.pads.length > 0) {
    const pad = between(rng, 0, system.pads.length - 1);
    const lift = Math.min(ticks, between(rng, 1, Math.round(options.liftMax / tuning.h)));
    inputs.fill(packInput(0, THROTTLE_STEPS), 0, lift);
    randomInputs(rng, inputs, lift, tuning, options);
    return { index, pad, x: 0, y: 0, vx: 0, vy: 0, heading: 0, spin: 0, fuel: 0, inputs };
  }

  const bodies = createBodies(system);
  bodiesAt(system, tuning, 0, bodies);
  const planets = system.planets;
  for (let attempt = 0; attempt < options.tries; attempt++) {
    const p = planets[between(rng, 0, planets.length - 1)];
    const body = system.bodies[p];
    const angle = nextFloat(rng) * TAU;
    const r = body.maxR + tuning.reach + tuning.broadMargin + nextFloat(rng) * options.heightMax;
    const x = bodies[4 * p] + cos(angle) * r;
    const y = bodies[4 * p + 1] + sin(angle) * r;
    const circular = Math.sqrt((body.mu * tuning.gravity) / r);
    const speed = nextFloat(rng) * Math.max(options.speedFloor, options.speedShare * circular);
    const dir = nextFloat(rng) * TAU;
    const heading = nextFloat(rng) * TAU - TAU / 2;
    const spin = (nextFloat(rng) * 2 - 1) * tuning.turnRate;
    const fuel = Math.floor(nextFloat(rng) * (tuning.fuelUnits + 1));
    randomInputs(rng, inputs, 0, tuning, options);
    if (!inClearSpace(system, bodies, x, y, tuning)) continue;
    return {
      index,
      pad: -1,
      x,
      y,
      vx: bodies[4 * p + 2] + cos(dir) * speed,
      vy: bodies[4 * p + 3] + sin(dir) * speed,
      heading,
      spin,
      fuel,
      inputs,
    };
  }
  return null;
}

/**
 * Flies `options.cases` cases of `fuzzCase` on `system`, each from a fresh world at tick 0, for
 * `options.seconds`, and tallies how they ended.
 */
export function fuzzSystem(
  system: System,
  tuning: Tuning,
  options: FuzzOptions = DEFAULT_FUZZ,
  config: Config = CONFIG,
): FuzzReport {
  const fresh = createWorld(system, tuning);
  const world = createWorld(system, tuning);
  const lander = createLander();
  const result = createFlightResult();
  const after = createFlightResult();
  const ticks = Math.round(options.seconds / tuning.h);
  const none = new Int32Array(0);
  const bound = speedBound(system, config);
  const tooFast = config.validate.speedMargin * bound;
  const report: FuzzReport = {
    flights: 0,
    skipped: 0,
    outcomes: new Int32Array(OUTCOME_COUNT),
    recoveries: 0,
    overspeed: 0,
    settled: 0,
    maxSpeed: 0,
    speedBound: bound,
    worst: [],
  };

  for (let index = 0; index < options.cases; index++) {
    const fuzzed = fuzzCase(system, tuning, options, index);
    if (fuzzed === null) {
      report.skipped += 1;
      continue;
    }
    copyWorld(world, fresh);
    const journey = createJourney();
    const recoveries = lander.recoveries;
    if (fuzzed.pad >= 0) {
      placeOnPad(lander, world, fuzzed.pad);
    } else {
      Object.assign(lander, createLander(), {
        x: fuzzed.x,
        y: fuzzed.y,
        vx: fuzzed.vx,
        vy: fuzzed.vy,
        heading: fuzzed.heading,
        spin: fuzzed.spin,
        fuel: fuzzed.fuel,
        status: Status.flying,
        recoveries,
      });
    }
    runFlight(world, lander, journey, fuzzed.inputs, ticks, result);
    let outcome = result.outcome;
    let maxSpeed = result.maxSpeed;
    let recovered = result.recoveries > 0;
    if (outcome === Outcome.timeout && result.orbit.apoapsis > system.radius) {
      // Bound by a hair: its orbit reaches past the edge of the system, hours out. It has left.
      outcome = Outcome.escaping;
    } else if (outcome === Outcome.timeout) {
      // Bound and coming down, or grazing: coast on for one whole lap of the two-body orbit. A
      // lap that comes round without touching anything repeats, so it is a true orbit.
      report.settled += 1;
      const orbit = result.orbit;
      const body = system.bodies[orbit.body];
      const a = (orbit.periapsis + orbit.apoapsis) / 2;
      const lap = TAU * Math.sqrt((a * a * a) / (body.mu * tuning.gravity));
      const settle = Math.ceil(Math.min(lap, options.settleMax) / tuning.h);
      runFlight(world, lander, journey, none, settle, after);
      outcome =
        after.outcome === Outcome.timeout && lap <= options.settleMax
          ? Outcome.orbit
          : after.outcome;
      if (after.maxSpeed > maxSpeed) maxSpeed = after.maxSpeed;
      recovered = recovered || after.recoveries > 0;
    }

    report.flights += 1;
    report.outcomes[outcome] += 1;
    if (maxSpeed > report.maxSpeed) report.maxSpeed = maxSpeed;
    const overspeed = maxSpeed > tooFast;
    if (recovered) report.recoveries += 1;
    if (overspeed) report.overspeed += 1;
    const failed = recovered || overspeed || outcome === Outcome.nan || outcome === Outcome.timeout;
    if (failed && report.worst.length < WORST_KEPT) report.worst.push(fuzzed);
  }
  return report;
}
