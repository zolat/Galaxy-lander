/**
 * The lander's drawn shape in its own frame, and where that puts its three discs in the world.
 * The view draws from these numbers, so what looks like touching is touching: every solid part
 * (the cabin, the descent stage, the window, the bell, the foot pads) lies inside one of the
 * core's three discs (`landerParts`), and only the thin struts cross the space between them. The
 * pads' undersides touch the bottom of the foot discs, so a landed lander is drawn standing on
 * the ground. Pure: no pixi.js, so tests/render/landerShape.test.ts checks it in Node.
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
/** Points on a foot pad's curved underside. */
const PAD_STEPS = 10;
/** How far along the main strut, from the hull, the brace meets it. */
const BRACE_MEETS = 0.72;

/** One strut: a line from (x0, y0) to (x1, y1), `width` u wide. */
export interface Strut {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly width: number;
}

/** The lander's drawing in its own frame: polygons as flat x, y lists, in u. */
export interface LanderDrawing {
  /** The descent stage, the cabin above it, and the window in the cabin. In the hull disc. */
  readonly stage: readonly number[];
  readonly cabin: readonly number[];
  readonly window: readonly number[];
  /** The engine bell under the stage. In the hull disc. */
  readonly bell: readonly number[];
  /** y of the bell's mouth, where the flame starts. */
  readonly mouthY: number;
  /** The left and right foot pads: dishes, flat on top, their undersides on the foot discs. */
  readonly pads: readonly (readonly number[])[];
  /** Two main struts and two braces, from the hull out and down to the pads. */
  readonly struts: readonly Strut[];
  /** A panel line across the stage: x0, y0, x1, y1. */
  readonly panel: readonly number[];
}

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

/** Mirror a flat x, y list across the centre line, keeping its winding. */
function mirrored(points: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = points.length - 2; i >= 0; i -= 2) out.push(-points[i], points[i + 1]);
  return out;
}

/**
 * The drawing for a tuning's discs, from RENDER.lander's shares of the hull radius. A foot pad is
 * the part of its disc below a chord `padDepth` of the foot radius up from the bottom: flat on
 * top, its curved underside the disc's own edge, touching the ground at the disc's lowest point.
 */
export function landerDrawing(tuning: Tuning): LanderDrawing {
  const L = RENDER.lander;
  const r = tuning.hullR;
  const fr = tuning.footR;
  const fx = tuning.footX;
  const fy = tuning.footY;

  const stage = [
    -L.stageHalf * r,
    L.stageTop * r,
    L.stageHalf * r,
    L.stageTop * r,
    L.stageHalf * r,
    L.stageBottom * r,
    -L.stageHalf * r,
    L.stageBottom * r,
  ];
  const cabin = [
    -L.cabinHalf * r,
    L.stageTop * r,
    -L.cabinHalf * r,
    L.cabinShoulder * r,
    -L.roofHalf * r,
    L.cabinTop * r,
    L.roofHalf * r,
    L.cabinTop * r,
    L.cabinHalf * r,
    L.cabinShoulder * r,
    L.cabinHalf * r,
    L.stageTop * r,
  ];
  const window = [
    L.windowLeft * r,
    L.windowBottom * r,
    L.windowLeft * r,
    (L.windowTop + (L.windowBottom - L.windowTop) * 0.35) * r,
    (L.windowLeft + (L.windowRight - L.windowLeft) * 0.35) * r,
    L.windowTop * r,
    L.windowRight * r,
    L.windowTop * r,
    L.windowRight * r,
    L.windowBottom * r,
  ];
  const bell = [
    -L.bellThroat * r,
    L.stageBottom * r,
    L.bellThroat * r,
    L.stageBottom * r,
    L.bellMouthHalf * r,
    L.bellMouth * r,
    -L.bellMouthHalf * r,
    L.bellMouth * r,
  ];

  // The right pad: the disc's edge below the chord, from its right end round to its left end.
  const chord = fr * (1 - L.padDepth);
  const t0 = Math.asin(chord / fr);
  const right: number[] = [];
  for (let i = 0; i <= PAD_STEPS; i += 1) {
    const t = t0 + ((PI - 2 * t0) * i) / PAD_STEPS;
    right.push(fx + fr * cos(t), fy + fr * sin(t));
  }
  const left = mirrored(right);

  const padTop = fy + chord;
  const sx = L.strutRootX * r;
  const sy = L.strutRootY * r;
  const bx = L.braceRootX * r;
  const by = L.braceRootY * r;
  const mx = sx + (fx - sx) * BRACE_MEETS;
  const my = sy + (padTop - sy) * BRACE_MEETS;
  const struts: Strut[] = [];
  for (const side of [-1, 1]) {
    struts.push({ x0: side * sx, y0: sy, x1: side * fx, y1: padTop, width: L.strutU });
    struts.push({ x0: side * bx, y0: by, x1: side * mx, y1: my, width: L.braceU });
  }

  const panelY = (L.stageTop + (L.stageBottom - L.stageTop) * 0.45) * r;
  return {
    stage,
    cabin,
    window,
    bell,
    mouthY: L.bellMouth * r,
    pads: [left, right],
    struts,
    panel: [-L.stageHalf * r, panelY, L.stageHalf * r, panelY],
  };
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
