/**
 * Bodies on rails: where every body of a system is, and how fast it moves, at a given tick.
 *
 * Nothing pushes a body. A root is fixed in space and a child runs round its parent on a circle
 * at a constant rate, so the state at any tick is a formula of that tick and not the sum of
 * earlier steps. That is what lets a preview, the autopilot and a replay jump to any tick and get the
 * same bodies, bit for bit, as play that stepped there. Lifted from Planet Golf as it is.
 *
 * Body state for one instant is a Float64Array of `[x, y, vx, vy]` per body, indexed `4 * i`.
 *
 * This is a hot-path file: `bodiesAt` runs every tick, for play and for every preview, and must
 * not allocate. Only `createBodies` may.
 */
import type { Tuning } from './config';
import { cos, sin } from './maths';
import type { System } from './types';

/** A zeroed buffer for the state of the system's bodies: four numbers per body. */
export function createBodies(system: System): Float64Array {
  return new Float64Array(4 * system.bodies.length);
}

/**
 * Writes the state of every body at `tick` into `out`: time is `tick * tuning.h` seconds from
 * tick 0. A negative tick is valid. Velocities are the exact derivative of the positions, so a
 * lander's motion relative to a body it is touching is right to the step, not a finite
 * difference.
 *
 * OPEN: the angle `phase + omega * t` grows with the tick and goes to `sin` and `cos` as it is.
 * docs/03 has `bodiesAt` reduce it to one turn with whole-number arithmetic on the tick before
 * then, which comes with the deterministic maths (step 5 at the latest).
 *
 * Throws RangeError if `out` is too short to hold every body. A typed array drops a write past
 * its end without a word, which would leave the last bodies wherever they were.
 */
export function bodiesAt(system: System, tuning: Tuning, tick: number, out: Float64Array): void {
  const bodies = system.bodies;
  const count = bodies.length;
  if (out.length < 4 * count) {
    throw new RangeError('the body buffer is too short for this system: it needs four per body');
  }
  const t = tick * tuning.h;
  // Parents come first in a compiled system, so a child's parent is already written when the
  // child reads it.
  for (let i = 0; i < count; i++) {
    const body = bodies[i];
    const k = 4 * i;
    if (body.parent < 0) {
      out[k] = body.x;
      out[k + 1] = body.y;
      out[k + 2] = 0;
      out[k + 3] = 0;
    } else {
      const j = 4 * body.parent;
      const angle = body.phase + body.omega * t;
      const c = cos(angle);
      const s = sin(angle);
      out[k] = out[j] + c * body.orbitR;
      out[k + 1] = out[j + 1] + s * body.orbitR;
      out[k + 2] = out[j + 2] - s * body.orbitR * body.omega;
      out[k + 3] = out[j + 3] + c * body.orbitR * body.omega;
    }
  }
}
