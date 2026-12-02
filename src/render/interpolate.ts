/**
 * Interpolation between the last two ticks (lifted from Planet Golf). The game keeps the state
 * before the last tick in `g.prev`; the picture is drawn `alpha` of the way from it to the world
 * as it is now. Sim state is only read here, never written. Pure: no pixi.js, so Node can load it.
 */
import { PI, TAU } from '../core/maths';
import { Status } from '../core/types';
import type { Game } from '../game/game';

/** Numbers per body in a body buffer: x, y, vx, vy (core/bodies.ts). */
const BODY_STRIDE = 4;

/** What the renderer draws this frame: the interpolated lander, bodies and camera. */
export interface InterpFrame {
  x: number;
  y: number;
  heading: number;
  /** 4 per body, blended, as World.bodies. */
  readonly bodies: Float64Array;
  camX: number;
  camY: number;
  /** px per u. */
  zoom: number;
  /** The tick drawn, fractional between the two. */
  tick: number;
  /** The alpha used, after the clamp to 0..1. */
  alpha: number;
}

/** A frame for a system of `bodyCount` bodies. Throws RangeError unless a whole number >= 0. */
export function createInterpFrame(bodyCount: number): InterpFrame {
  if (!(Number.isInteger(bodyCount) && bodyCount >= 0)) {
    throw new RangeError(`bodyCount must be a whole number >= 0, got ${String(bodyCount)}`);
  }
  return {
    x: 0,
    y: 0,
    heading: 0,
    bodies: new Float64Array(BODY_STRIDE * bodyCount),
    camX: 0,
    camY: 0,
    zoom: 1,
    tick: 0,
    alpha: 0,
  };
}

/** `b - a` as the shorter way round, in -PI..PI. */
function turn(a: number, b: number): number {
  let d = (b - a) % TAU;
  if (d > PI) d -= TAU;
  else if (d < -PI) d += TAU;
  return d;
}

/**
 * Writes the state `alpha` of the way from `g.prev` to the current world into `out`. `alpha` is
 * clamped to 0..1, and a NaN counts as 0. A landed lander is placed from the interpolated body
 * plus its stored offset, so it sits exactly on a moving moon instead of lagging it. The heading
 * turns the shorter way. The zoom is blended in log space. A lander or camera that jumped on the
 * last tick (a respawn) is drawn as it is. Allocates nothing. Throws RangeError when `out` was
 * built for another number of bodies.
 */
export function interpolate(g: Game, alpha: number, out: InterpFrame): void {
  const world = g.world;
  const cur = world.bodies;
  const prev = g.prev;
  const pb = prev.bodies;
  const ob = out.bodies;
  if (ob.length !== cur.length || pb.length !== cur.length) {
    throw new RangeError(
      `frame holds ${String(ob.length / BODY_STRIDE)} bodies, the world ${String(cur.length / BODY_STRIDE)}`,
    );
  }
  const a = alpha > 0 ? (alpha < 1 ? alpha : 1) : 0;
  out.alpha = a;
  const all = prev.jumpAll;
  out.tick = all ? world.tick : prev.tick + (world.tick - prev.tick) * a;

  if (all) {
    ob.set(cur);
  } else {
    for (let i = 0; i < cur.length; i += 1) ob[i] = pb[i] + (cur[i] - pb[i]) * a;
  }

  const l = g.lander;
  const jump = all || prev.jumpLander;
  if (l.status === Status.landed && l.body >= 0 && l.body * BODY_STRIDE < ob.length) {
    out.x = ob[BODY_STRIDE * l.body] + l.offX;
    out.y = ob[BODY_STRIDE * l.body + 1] + l.offY;
  } else if (jump) {
    out.x = l.x;
    out.y = l.y;
  } else {
    out.x = prev.x + (l.x - prev.x) * a;
    out.y = prev.y + (l.y - prev.y) * a;
  }
  out.heading = jump ? l.heading : prev.heading + turn(prev.heading, l.heading) * a;

  const cam = g.camera;
  if (all || cam.jumped) {
    out.camX = cam.x;
    out.camY = cam.y;
    out.zoom = cam.zoom;
  } else {
    out.camX = prev.camX + (cam.x - prev.camX) * a;
    out.camY = prev.camY + (cam.y - prev.camY) * a;
    // p (c / p)^a: exactly p at a = 0, and exactly p for any a when the zoom did not change.
    out.zoom = prev.camZoom * Math.pow(cam.zoom / prev.camZoom, a);
  }
}
