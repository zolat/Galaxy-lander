/**
 * The lander's drawn shape in its own frame, and where that puts its three discs in the world.
 * The view draws from these numbers, so what looks like touching is touching: the hull disc and
 * the two foot discs are the core's (`landerParts`), the legs and the bell sit inside their reach.
 * Pure: no pixi.js, so tests/render/landerShape.test.ts checks it against the core in Node.
 *
 * The drawing frame has the lander's up along -y and its right along +x, so the view's rotation
 * is the heading plus a quarter turn: a heading of -PI / 2 (screen up) draws it upright.
 */
import type { Tuning } from '../core/config';
import { RENDER } from '../core/feel';
import { cos, PI, sin } from '../core/maths';
import { hash32 } from '../core/rng';

/** Throttle steps in a full burn (docs/03, The input). */
const FULL_THROTTLE = 8;
/** 2^32, to turn a hash into a share. */
const U32 = 4294967296;
/** Salt for the flicker's hash, so it is not the wreck's or the stars' stream. */
const FLICKER_SALT = 0xf1a3e;

/** The view's rotation for a heading, radians. */
export function landerRotation(heading: number): number {
  return heading + PI / 2;
}

/** The discs in the drawing frame: [hx, hy, lx, ly, rx, ry], radii from the tuning. */
export function localParts(tuning: Tuning, out: Float64Array): void {
  out[0] = 0;
  out[1] = 0;
  out[2] = -tuning.footX;
  out[3] = tuning.footY;
  out[4] = tuning.footX;
  out[5] = tuning.footY;
}

/**
 * The drawn discs' world centres for a lander at (x, y) with `heading`, as the view places them:
 * [hx, hy, lx, ly, rx, ry], the layout of core's `landerParts`.
 */
export function drawnParts(
  x: number,
  y: number,
  heading: number,
  tuning: Tuning,
  out: Float64Array,
): void {
  localParts(tuning, out);
  const r = landerRotation(heading);
  const c = cos(r);
  const s = sin(r);
  for (let i = 0; i < 6; i += 2) {
    const lx = out[i];
    const ly = out[i + 1];
    out[i] = x + lx * c - ly * s;
    out[i + 1] = y + lx * s + ly * c;
  }
}

/**
 * The flame's length at a throttle (0 to 8, as the last tick burnt) and a world tick, u: 0 for no
 * burn. The flicker is a hash of the tick, so a screenshot at a given tick is always the same.
 */
export function flameLength(throttle: number, tick: number): number {
  if (!(throttle > 0)) return 0;
  const share = hash32(Math.floor(tick), FLICKER_SALT) / U32;
  const flicker = 1 - RENDER.flameFlicker + RENDER.flameFlicker * share;
  return (Math.min(throttle, FULL_THROTTLE) / FULL_THROTTLE) * RENDER.flameU * flicker;
}
