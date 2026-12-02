/**
 * The flight runner: one flight played from a lander's state to its end, with the statistics the
 * fuzz and the tests read. Lifted from Planet Golf's `runFlight`, with a list of inputs in place of
 * the shot.
 *
 * It is the one place a whole flight is run headless. Each tick is `advance`, the same tick play
 * uses, so a flight here is a flight in the game. The game itself does not call this: it advances
 * one tick a frame and reads the same flags and events as they come.
 *
 * Not a hot-path file for the lint, but the fuzz runs millions of ticks through it, so the tick
 * loop allocates nothing: the result record, its events and its orbit readout are the caller's.
 */
import { createEvents } from './events';
import type { Journey } from './journey';
import { INPUT_NONE } from './lander';
import { createOrbitInfo, orbitInfo } from './orbit';
import type { OrbitInfo } from './orbit';
import { EventKind, Fail, Flag, isWrecked, Status } from './types';
import type { EventBuffer, FailId, Lander } from './types';
import { advance } from './world';
import type { World } from './world';

/** How a flight ended. The values from `landed` to `blackhole` are the `Status` values. */
export const Outcome = Object.freeze({
  landed: 1,
  crashed: 2,
  water: 3,
  lava: 4,
  sun: 5,
  blackhole: 6,
  /** Still flying at the end, on a closed orbit. */
  orbit: 7,
  /** Still flying at the end, not bound to the body that pulls hardest. */
  escaping: 8,
  /** Still flying at the end, bound and coming down, or on an orbit that grazes the ground. */
  timeout: 9,
  /** The position or velocity stopped being a number. */
  nan: 10,
} as const);
export type OutcomeId = (typeof Outcome)[keyof typeof Outcome];

/** Outcome names by id. Index 0 is not an outcome. */
export const OUTCOME_KEYS: readonly string[] = Object.freeze([
  '',
  'landed',
  'crashed',
  'water',
  'lava',
  'sun',
  'blackhole',
  'orbit',
  'escaping',
  'timeout',
  'nan',
]);
export const OUTCOME_COUNT = 11;

/** What one flight did. Filled by `runFlight`, which resets every field first. */
export interface FlightResult {
  outcome: OutcomeId;
  /** Ticks run. */
  ticks: number;
  /** World tick at the end. */
  endTick: number;
  liftoffs: number;
  bounces: number;
  warps: number;
  /** Ticks on which the engine fired, and the fuel units it burned. */
  burnTicks: number;
  fuelUsed: number;
  /** Ticks that began inside an atmosphere. */
  atmoTicks: number;
  /** Largest world-frame speed after any tick, u/s. */
  maxSpeed: number;
  /** Bit `1 << surface` for each surface a disc touched. */
  surfaces: number;
  /** A landing: the pad, or -1 for open ground or no landing. */
  pad: number;
  /** A crash: the limit broken first. */
  fail: FailId;
  /** `lander.recoveries` gained over the flight. Must be 0. */
  recoveries: number;
  /** The orbit readout at the end, filled when the flight runs to `maxTicks`; neutral otherwise. */
  readonly orbit: OrbitInfo;
  /** Scratch: the events of the tick last run. */
  readonly events: EventBuffer;
}

/** A result record for `runFlight` to fill and reuse. */
export function createFlightResult(): FlightResult {
  return {
    outcome: Outcome.timeout,
    ticks: 0,
    endTick: 0,
    liftoffs: 0,
    bounces: 0,
    warps: 0,
    burnTicks: 0,
    fuelUsed: 0,
    atmoTicks: 0,
    maxSpeed: 0,
    surfaces: 0,
    pad: -1,
    fail: Fail.none,
    recoveries: 0,
    orbit: createOrbitInfo(),
    events: createEvents(),
  };
}

function resetResult(out: FlightResult): void {
  out.outcome = Outcome.timeout;
  out.ticks = 0;
  out.endTick = 0;
  out.liftoffs = 0;
  out.bounces = 0;
  out.warps = 0;
  out.burnTicks = 0;
  out.fuelUsed = 0;
  out.atmoTicks = 0;
  out.maxSpeed = 0;
  out.surfaces = 0;
  out.pad = -1;
  out.fail = Fail.none;
  out.recoveries = 0;
  const orbit = out.orbit;
  orbit.body = -1;
  orbit.bound = false;
  orbit.closed = false;
  orbit.periapsis = 0;
  orbit.apoapsis = 0;
  orbit.altitude = 0;
  out.events.count = 0;
  out.events.dropped = 0;
}

/**
 * Flies `lander` in `world` for at most `maxTicks` ticks, tick `k` with input `inputs[k]` (the
 * engine off past the list's end), and fills `out` with how it went. The flight ends at the first
 * landing, at a wreck, or at `maxTicks`. A lander still flying then is in orbit when the readout
 * says bound and closed, escaping when it says not bound, and timed out otherwise. A lander that
 * starts landed and never lifts off ends landed at `maxTicks`.
 *
 * The world and the lander are left where the flight ended. Throws RangeError unless `maxTicks` is
 * a whole number of 0 or more.
 */
export function runFlight(
  world: World,
  lander: Lander,
  journey: Journey,
  inputs: ArrayLike<number>,
  maxTicks: number,
  out: FlightResult,
): void {
  if (!(Number.isInteger(maxTicks) && maxTicks >= 0)) {
    throw new RangeError('a flight runs a whole number of ticks, 0 or more');
  }
  resetResult(out);
  const events = out.events;
  const startRecoveries = lander.recoveries;
  let maxSpeed2 = 0;
  let k = 0;
  let ended = false;
  let outcome: OutcomeId = Outcome.timeout;
  while (k < maxTicks) {
    const input = k < inputs.length ? inputs[k] : INPUT_NONE;
    const fuel = lander.fuel;
    advance(world, lander, journey, input, events);
    k += 1;

    const flags = lander.flags;
    if ((flags & Flag.thrust) !== 0) {
      out.burnTicks += 1;
      // A pad landing refuels in the same tick, so the burn is read from the flag's tick only
      // while the tank did not grow.
      if (lander.fuel <= fuel) out.fuelUsed += fuel - lander.fuel;
    }
    if ((flags & Flag.atmo) !== 0) out.atmoTicks += 1;
    if ((flags & Flag.contact) !== 0) out.surfaces |= 1 << lander.surface;
    for (let i = 0; i < events.count; i++) {
      const event = events.items[i];
      if (event.kind === EventKind.liftoff) out.liftoffs += 1;
      else if (event.kind === EventKind.bounce) out.bounces += 1;
      else if (event.kind === EventKind.warp) out.warps += 1;
      else if (event.kind === EventKind.wrecked) out.fail = event.fail;
    }
    const speed2 = lander.vx * lander.vx + lander.vy * lander.vy;
    if (speed2 > maxSpeed2) maxSpeed2 = speed2;

    // Written so that a NaN fails it: an infinity minus itself is a NaN as well.
    if (!(
      lander.x - lander.x === 0 &&
      lander.y - lander.y === 0 &&
      lander.vx - lander.vx === 0 &&
      lander.vy - lander.vy === 0
    )) {
      outcome = Outcome.nan;
      ended = true;
      break;
    }
    if (isWrecked(lander.status) || (flags & Flag.landed) !== 0) {
      // Every status but flying is an outcome of the same number.
      outcome = lander.status as OutcomeId;
      if (lander.status === Status.landed) out.pad = lander.pad;
      ended = true;
      break;
    }
  }

  if (!ended) {
    if (lander.status === Status.landed) {
      outcome = Outcome.landed;
      out.pad = lander.pad;
    } else {
      orbitInfo(world, lander, out.orbit);
      if (!out.orbit.bound) outcome = Outcome.escaping;
      else if (out.orbit.closed) outcome = Outcome.orbit;
      else outcome = Outcome.timeout;
    }
  }
  out.outcome = outcome;
  out.ticks = k;
  out.endTick = world.tick;
  out.maxSpeed = Math.sqrt(maxSpeed2);
  out.recoveries = lander.recoveries - startRecoveries;
}
