/**
 * The journey (docs/03, "The journey"): the checkpoint pad and the furthest distance banked.
 *
 * Banking is in the core, not the game layer, so the fuzz, a replay and later a server all read
 * the same distance. Distance is banked by landing on a pad and by nothing done in the air (hard
 * rule 6).
 *
 * Step 1 has one system, so a checkpoint is a pad index. From step 3 it names a sector and a
 * system too.
 *
 * This is a hot-path file: `watchJourney` runs every tick and must not allocate.
 */
import { nextEvent } from './events';
import { standOnPad } from './landing';
import { EventKind, Flag } from './types';
import type { EventBuffer, Lander, System } from './types';
import type { World } from './world';

export interface Journey {
  /** Pad index of the checkpoint: the last pad landed on. Starts as pad 0, the home pad. */
  checkpoint: number;
  /** Furthest banked distance from home, in u. */
  best: number;
}

/** A journey at its start: the home pad, nothing banked. */
export function createJourney(): Journey {
  return { checkpoint: 0, best: 0 };
}

/**
 * Runs after the step. On the tick the lander lands on a pad: the tank is filled, the pad becomes
 * the checkpoint, and if its distance from home is more than the best, it is the new best and a
 * `banked` event carries the gain. A landing on open ground does none of these.
 */
export function watchJourney(
  journey: Journey,
  lander: Lander,
  world: World,
  events: EventBuffer | null,
): void {
  if ((lander.flags & Flag.landed) === 0 || lander.pad < 0) return;
  const pad = lander.pad;
  lander.fuel = world.tuning.fuelUnits;
  journey.checkpoint = pad;
  const distance = padDistance(world, pad);
  if (!(distance > journey.best)) return;
  const gain = distance - journey.best;
  journey.best = distance;
  if (events === null) return;
  const event = nextEvent(events, EventKind.banked);
  if (event === null) return;
  const p = world.system.pads[pad];
  const k = 4 * p.body;
  event.x = world.bodies[k] + p.x;
  event.y = world.bodies[k + 1] + p.y;
  event.nx = p.nx;
  event.ny = p.ny;
  event.body = p.body;
  event.surface = lander.surface;
  event.pad = pad;
  event.value = gain;
}

/** Back on the checkpoint pad: landed, full tank. The game calls it after `tuning.respawnTicks`. */
export function respawn(lander: Lander, journey: Journey, world: World): void {
  standOnPad(lander, world.system, world.tuning, world.bodies, journey.checkpoint);
  lander.fuel = world.tuning.fuelUnits;
}

/**
 * The root of a body's chain of rails: the fixed point the body and every parent above it circle.
 * A body with no parent is its own root.
 */
function rootOf(system: System, body: number): number {
  let i = body;
  while (system.bodies[i].parent >= 0) i = system.bodies[i].parent;
  return i;
}

/**
 * Straight-line distance from the home pad's body to this pad's body, at their rails' centres.
 * A body on a rail is taken at the fixed centre its chain of rails circles, so a moon's orbit does
 * not make the number wobble. Pads on the home body, or on a moon of it, are at distance 0.
 */
export function padDistance(world: World, pad: number): number {
  // OPEN: a moon is taken at its parent's place, so landing on a moon of the home planet banks
  // nothing. Step 3's distances are between systems, thousands of units apart, where this does
  // not show.
  const system = world.system;
  const home = system.bodies[rootOf(system, system.pads[0].body)];
  const there = system.bodies[rootOf(system, system.pads[pad].body)];
  const dx = there.x - home.x;
  const dy = there.y - home.y;
  return Math.sqrt(dx * dx + dy * dy);
}
