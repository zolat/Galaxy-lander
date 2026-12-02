/**
 * The lander's record and its input (docs/03, "The lander" and "The input").
 *
 * The lander is a plain record of numbers (types.ts). Every part of it is a disc: a hull at the
 * centre and two feet, `footX` either side of the centre line and `footY` below the centre, in
 * the lander's own frame where "up" is the heading. Up is `(cos heading, sin heading)` in screen
 * orientation, and the lander's right is up turned a quarter turn clockwise on screen,
 * `(-sin heading, cos heading)`. The left foot is on the left of that frame.
 *
 * One tick's input is one small whole number: a turn of -8 to 8 eighths of the full turn rate
 * (negative is anticlockwise) and a throttle of 0 to 8 eighths of full thrust. It is packed as
 * `turn * 16 + throttle`, so the engine off with no turn is 0 and a run is a short list of small
 * numbers.
 *
 * This is a hot-path file: nothing in it may allocate except the create* functions.
 */
import type { Tuning } from './config';
import { cos, PI, sin } from './maths';
import { Status, Surface } from './types';
import type { Lander } from './types';

/** Largest turn either way, and largest throttle, in eighths. Part of the input format. */
export const TURN_STEPS = 8;
export const THROTTLE_STEPS = 8;

/** The throttle sits in the low four bits, the turn above them. */
const TURN_SHIFT = 4;
const THROTTLE_MASK = 15;

/**
 * One tick's input as one whole number. turn: -8..8 (negative anticlockwise). throttle: 0..8.
 * Throws RangeError for anything else: a controller that sends a fraction or an out-of-range
 * value has a bug, and silently clamping it would hide that.
 */
export function packInput(turn: number, throttle: number): number {
  if (!(Number.isInteger(turn) && turn >= -TURN_STEPS && turn <= TURN_STEPS)) {
    throw new RangeError('a turn is a whole number from -8 to 8');
  }
  if (!(Number.isInteger(throttle) && throttle >= 0 && throttle <= THROTTLE_STEPS)) {
    throw new RangeError('a throttle is a whole number from 0 to 8');
  }
  return turn * (THROTTLE_MASK + 1) + throttle;
}

/**
 * The turn of a packed input, -8..8. An input that `packInput` could not have made is read as
 * the nearest one it could, so the step never turns faster than the full rate.
 */
export function inputTurn(input: number): number {
  const turn = input >> TURN_SHIFT;
  return turn < -TURN_STEPS ? -TURN_STEPS : turn > TURN_STEPS ? TURN_STEPS : turn;
}

/** The throttle of a packed input, 0..8, read as `inputTurn` reads the turn. */
export function inputThrottle(input: number): number {
  const throttle = input & THROTTLE_MASK;
  return throttle > THROTTLE_STEPS ? THROTTLE_STEPS : throttle;
}

/** Turn 0, throttle 0: the engine off. */
export const INPUT_NONE: number = 0;

/** A lander nowhere in particular: flying, empty, still, upright on screen, touching nothing. */
export function createLander(): Lander {
  return {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    heading: -PI / 2,
    spin: 0,
    fuel: 0,
    status: Status.flying,
    body: -1,
    offX: 0,
    offY: 0,
    surface: Surface.rock,
    nx: 0,
    ny: -1,
    pad: -1,
    airTicks: 0,
    warpTicks: 0,
    dominant: -1,
    flags: 0,
    recoveries: 0,
  };
}

/** Makes `to` the same lander as `from`, field by field. */
export function copyLander(to: Lander, from: Lander): void {
  to.x = from.x;
  to.y = from.y;
  to.vx = from.vx;
  to.vy = from.vy;
  to.heading = from.heading;
  to.spin = from.spin;
  to.fuel = from.fuel;
  to.status = from.status;
  to.body = from.body;
  to.offX = from.offX;
  to.offY = from.offY;
  to.surface = from.surface;
  to.nx = from.nx;
  to.ny = from.ny;
  to.pad = from.pad;
  to.airTicks = from.airTicks;
  to.warpTicks = from.warpTicks;
  to.dominant = from.dominant;
  to.flags = from.flags;
  to.recoveries = from.recoveries;
}

/**
 * The world positions of the lander's three discs, worked out from its heading's up vector:
 * `out` gets `[hx, hy, lx, ly, rx, ry]`, the hull, the left foot and the right foot. Their radii
 * are `tuning.hullR` and `tuning.footR`. No allocation.
 */
export function landerParts(lander: Lander, tuning: Tuning, out: Float64Array): void {
  const ux = cos(lander.heading);
  const uy = sin(lander.heading);
  // The feet's line sits footY below the centre; the lander's right is up turned a quarter turn
  // clockwise on screen, (-uy, ux). The step works the parts out with the same arithmetic.
  const fx = lander.x - ux * tuning.footY;
  const fy = lander.y - uy * tuning.footY;
  const sx = uy * tuning.footX;
  const sy = ux * tuning.footX;
  out[0] = lander.x;
  out[1] = lander.y;
  out[2] = fx + sx;
  out[3] = fy - sy;
  out[4] = fx - sx;
  out[5] = fy + sy;
}
