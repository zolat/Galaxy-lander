/**
 * The only place compass degrees and radians meet.
 *
 * System data is authored in compass degrees: 0 is up and angles grow clockwise on screen.
 * Everything inside the simulation is radians in canvas orientation: +x right, +y down, so
 * angles also grow clockwise on screen and compass 0 is the direction (0, -1).
 *
 * These helpers take and return floats, so they are for build-time code and never for the step,
 * collision or prediction paths.
 */
import { DEG, PI, TAU } from './maths';

/**
 * `value` brought into `0 <= result < period`, for a positive period. A value already in range
 * comes back unchanged, bit for bit. NaN stays NaN so a bad input is not hidden.
 */
function wrap(value: number, period: number): number {
  const rest = value % period; // Carries the sign of `value`.
  if (rest < 0) {
    // A tiny negative remainder plus the period rounds up to the period itself, which is out of
    // range. That value sits one rounding step from a whole turn, so it wraps to 0.
    const wrapped = rest + period;
    return wrapped < period ? wrapped : 0;
  }
  // The remainder of a negative whole turn is -0. Callers print and compare these, so hand back +0.
  return rest === 0 ? 0 : rest;
}

/** Compass degrees to radians: `(deg - 90) * DEG`. Compass 0 (up) is -PI / 2. */
export function compassToRad(deg: number): number {
  return (deg - 90) * DEG;
}

/** Radians to compass degrees, `0 <= result < 360`. */
export function radToCompass(rad: number): number {
  return wrap(rad / DEG + 90, 360);
}

/** `a` plus or minus whole turns, `0 <= result < TAU`. */
export function wrapTau(a: number): number {
  return wrap(a, TAU);
}

/**
 * `a - b` as the shorter way round: `-PI <= result <= PI`. Positive when `a` is clockwise of `b`
 * on screen. Exactly half a turn apart can come back as either end of the range.
 */
export function angleDiff(a: number, b: number): number {
  let d = (a - b) % TAU;
  if (d > PI) d -= TAU;
  if (d < -PI) d += TAU;
  return d;
}
