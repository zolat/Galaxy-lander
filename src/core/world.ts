/**
 * A world: one compiled system in play, the tuning, the tick, and where the bodies are at that
 * tick. Landers are not in it: they are the caller's, and any number may be stepped against one
 * world's bodies, since landers never read one another (hard rule 5).
 *
 * `advance` is the one ordering of a tick, used by play, the fuzz and the tests alike: the tick
 * counts on, the bodies move to it, the lander steps against them, and the journey watches.
 *
 * This is a hot-path file: `advance`, `copyWorld`, `seek` and `placeOnPad` must not allocate.
 * Only `createWorld` may.
 */
import { bodiesAt, createBodies } from './bodies';
import type { Tuning } from './config';
import { clearEvents } from './events';
import { watchJourney } from './journey';
import type { Journey } from './journey';
import { standOnPad } from './landing';
import { step } from './step';
import type { EventBuffer, Lander, System } from './types';

export interface World {
  readonly system: System;
  readonly tuning: Tuning;
  tick: number;
  /** [x, y, vx, vy] per body at `tick`. */
  readonly bodies: Float64Array;
}

/**
 * A new world at tick 0. Throws RangeError if the system was compiled with a different config
 * from the one the tuning was resolved from: its terrain and the contact code would then disagree
 * about the numbers they share.
 */
export function createWorld(system: System, tuning: Tuning): World {
  if (system.configHash !== tuning.configHash) {
    throw new RangeError(
      'the system and the tuning come from different configs: ' +
        'compile the system and resolve the tuning with the same one',
    );
  }
  const bodies = createBodies(system);
  bodiesAt(system, tuning, 0, bodies);
  return { system, tuning, tick: 0, bodies };
}

/**
 * Makes `to` the same moment as `from`: the tick and the bodies. Throws RangeError unless the two
 * are worlds of one system with one tuning, since bodies of one mean nothing in another.
 */
export function copyWorld(to: World, from: World): void {
  if (to.system !== from.system || to.tuning !== from.tuning) {
    throw new RangeError('a world can only be copied into a world of the same system and tuning');
  }
  to.tick = from.tick;
  to.bodies.set(from.bodies);
}

/**
 * Jumps the world to `tick` without stepping: the bodies go where that tick puts them. A landed
 * lander catches up with its body on its next step. Throws RangeError unless `tick` is a whole
 * number (a negative tick is valid: docs/03, "The world").
 */
export function seek(world: World, tick: number): void {
  if (!Number.isInteger(tick)) throw new RangeError('a tick is a whole number');
  world.tick = tick;
  bodiesAt(world.system, world.tuning, tick, world.bodies);
}

/**
 * Put the lander on a pad: landed, full tank, riding the body, upright on the pad. Throws
 * RangeError if the system has no such pad.
 */
export function placeOnPad(lander: Lander, world: World, pad: number): void {
  if (!(Number.isInteger(pad) && pad >= 0 && pad < world.system.pads.length)) {
    throw new RangeError('no such pad in this system');
  }
  standOnPad(lander, world.system, world.tuning, world.bodies, pad);
  lander.fuel = world.tuning.fuelUnits;
}

/**
 * One tick: add 1 to the tick, move the bodies, step the lander, watch the journey. Clears
 * `events` first, so it holds this tick's events until the next call.
 */
export function advance(
  world: World,
  lander: Lander,
  journey: Journey,
  input: number,
  events: EventBuffer | null,
): void {
  if (events !== null) clearEvents(events);
  world.tick += 1;
  bodiesAt(world.system, world.tuning, world.tick, world.bodies);
  step(lander, world, input, events);
  watchJourney(journey, lander, world, events);
}
