/**
 * The orbit readout: the path the lander would follow about one body if that body were alone and
 * the engine stayed off. It is Planet Golf's two-body estimate from the lander's position and
 * velocity against the body that pulls hardest, so it is exact only far from every other body.
 * It drives the HUD's flight state and the stranded watch. It never moves the lander: the step
 * does that, with every body's gravity.
 *
 * The game calls it every frame, so it allocates nothing and writes into the caller's record.
 */
import { BodyKind, Status } from './types';
import type { Lander } from './types';
import type { World } from './world';

export interface OrbitInfo {
  /** The body the orbit is about (`lander.dominant`), -1 for none. */
  body: number;
  /** The two-body energy is negative: on its own the lander would never get away. */
  bound: boolean;
  /** Bound, and the lowest point clears the body: an orbit that comes round again. */
  closed: boolean;
  /** Lowest and highest distance from the body's centre, u. 0 unless `bound`. */
  periapsis: number;
  apoapsis: number;
  /** Distance from the body's nominal surface, u. 0 when there is no body. */
  altitude: number;
}

/** A record for `orbitInfo` to fill, with no body. */
export function createOrbitInfo(): OrbitInfo {
  return { body: -1, bound: false, closed: false, periapsis: 0, apoapsis: 0, altitude: 0 };
}

/**
 * Fills `out` with the lander's orbit about its dominant body, against the world's bodies.
 * Returns false, with `out.body` -1, both flags false and every distance 0, when there is no
 * dominant body. The dominant body is the one the last flying step found. Gravity is the body's
 * mass times the dev multiplier, as the step feels it.
 *
 * The lowest point must clear a planet's highest ground by the lander's reach and
 * `orbit.clearance`, and any air, which would drag it down over a few laps. A star needs only its
 * surface, which is outside its kill radius.
 */
export function orbitInfo(world: World, lander: Lander, out: OrbitInfo): boolean {
  const i = lander.dominant;
  out.body = i;
  out.bound = false;
  out.closed = false;
  out.periapsis = 0;
  out.apoapsis = 0;
  out.altitude = 0;
  if (i < 0) return false;

  const body = world.system.bodies[i];
  const bodies = world.bodies;
  const tuning = world.tuning;
  const k = 4 * i;
  const mu = body.mu * tuning.gravity;
  const rx = lander.x - bodies[k];
  const ry = lander.y - bodies[k + 1];
  const vx = lander.vx - bodies[k + 2];
  const vy = lander.vy - bodies[k + 3];
  const r = Math.sqrt(rx * rx + ry * ry);
  out.altitude = r - body.R;
  // Written so that a NaN state is not bound either.
  if (!(mu > 0)) return true;
  const eps = (vx * vx + vy * vy) / 2 - mu / r;
  if (!(eps < 0)) return true;

  // Specific angular momentum, and from it and the energy the eccentricity and semi-major axis.
  // The max guards a rounding error that would put a circular orbit a hair under e = 0.
  const hh = rx * vy - ry * vx;
  const e2 = 1 + (2 * eps * hh * hh) / (mu * mu);
  const e = Math.sqrt(e2 > 0 ? e2 : 0);
  const a = -mu / (2 * eps);
  const periapsis = a * (1 - e);
  out.bound = true;
  out.periapsis = periapsis;
  out.apoapsis = a * (1 + e);
  let floor: number;
  if (body.kind === BodyKind.planet) {
    floor = body.maxR + tuning.reach + tuning.orbitClearance;
    if (body.atmoTop > 0) floor += body.atmoTop - body.R;
  } else {
    floor = body.R;
  }
  out.closed = periapsis > floor;
  return true;
}

export const FlightState = Object.freeze({
  landed: 0,
  suborbital: 1,
  orbit: 2,
  escaping: 3,
} as const);
export type FlightStateId = (typeof FlightState)[keyof typeof FlightState];

/** Scratch for `flightState`. */
const ORBIT = createOrbitInfo();

/**
 * Against the dominant body: the two-body estimate Planet Golf's `flightStatus` makes. A lander
 * that is not flying (landed, or a wreck) reads `landed`. A flying one is escaping when it is not
 * bound, in orbit when its orbit is closed, and suborbital when it will come down.
 */
export function flightState(world: World, lander: Lander): number {
  if (lander.status !== Status.flying) return FlightState.landed;
  orbitInfo(world, lander, ORBIT);
  if (!ORBIT.bound) return FlightState.escaping;
  return ORBIT.closed ? FlightState.orbit : FlightState.suborbital;
}
