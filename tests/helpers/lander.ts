import { DEFAULT_TUNING } from '../../src/core/config';
import type { Tuning } from '../../src/core/config';
import { createEvents } from '../../src/core/events';
import { createJourney } from '../../src/core/journey';
import type { Journey } from '../../src/core/journey';
import { createLander } from '../../src/core/lander';
import { surfaceRadius } from '../../src/core/terrain';
import { Status } from '../../src/core/types';
import type { Lander, SimEvent, StatusId, System } from '../../src/core/types';
import { advance, createWorld } from '../../src/core/world';
import type { World } from '../../src/core/world';

/*
 * Shared by the lander's core tests: flying a lander tick by tick and keeping what happened, and
 * setting a lander down in the air above a planet with a chosen arrival.
 */

/** A world of `system` at tick 0, with the default tuning unless one is given. */
export function worldOf(system: System, tuning: Tuning = DEFAULT_TUNING): World {
  return createWorld(system, tuning);
}

/** What `fly` saw: every event, copied out of the buffer, with the tick it came on. */
export interface Flown {
  readonly events: (SimEvent & { readonly tick: number })[];
  /** Ticks run. */
  readonly ticks: number;
}

/**
 * Advances `world` and `lander` up to `ticks` ticks, tick `k` with `input(k)` (or one input for
 * all), and stops early after a tick on which `until` holds. The journey is a fresh one unless
 * given.
 */
export function fly(
  world: World,
  lander: Lander,
  input: number | ((k: number) => number),
  ticks: number,
  until: (lander: Lander) => boolean = () => false,
  journey: Journey = createJourney(),
): Flown {
  const buffer = createEvents();
  const events: Flown['events'] = [];
  let k = 0;
  while (k < ticks) {
    advance(world, lander, journey, typeof input === 'number' ? input : input(k), buffer);
    for (let i = 0; i < buffer.count; i++) events.push({ ...buffer.items[i], tick: world.tick });
    k += 1;
    if (until(lander)) break;
  }
  return { events, ticks: k };
}

/** The lander is no longer flying. */
export const down = (lander: Lander): boolean => lander.status !== Status.flying;

/** How a lander arrives at a planet, for `dropLander`. Speeds are against the planet. */
export interface Drop {
  /** Polar angle of the ground under the lander's centre, radians. */
  readonly angle: number;
  /** Speed into the ground along the local vertical, u/s. */
  readonly vn: number;
  /** Speed along the ground, clockwise positive, u/s. Default 0. */
  readonly vt?: number;
  /** Heading against the local vertical, radians, clockwise positive. Default 0. */
  readonly tilt?: number;
  /** rad/s. Default 0. */
  readonly spin?: number;
  /** Fuel units. Default 0. */
  readonly fuel?: number;
  /** How far above the ground the lowest foot starts, measured straight down, u. Default 0.5. */
  readonly gap?: number;
  /** Status to start in. Default flying. */
  readonly status?: StatusId;
}

/**
 * A flying lander above `body` of `world`, its centre on the radial at `drop.angle`, leaning
 * `drop.tilt` from the local vertical, its lowest foot `drop.gap` above the ground straight under
 * the centre, moving as `drop` says against the body.
 */
export function dropLander(world: World, body: number, drop: Drop): Lander {
  const tuning = world.tuning;
  const planet = world.system.bodies[body];
  if (planet.terrain === null) throw new Error(`body ${body} is not a planet`);
  const tilt = drop.tilt ?? 0;
  const ground = surfaceRadius(planet.terrain, drop.angle);
  const below =
    tuning.footY * Math.cos(tilt) + tuning.footX * Math.abs(Math.sin(tilt)) + tuning.footR;
  const rho = ground + below + (drop.gap ?? 0.5);
  const ux = Math.cos(drop.angle);
  const uy = Math.sin(drop.angle);
  const k = 4 * body;
  const vt = drop.vt ?? 0;
  const lander = createLander();
  Object.assign(lander, {
    x: world.bodies[k] + ux * rho,
    y: world.bodies[k + 1] + uy * rho,
    vx: world.bodies[k + 2] - ux * drop.vn - uy * vt,
    vy: world.bodies[k + 3] - uy * drop.vn + ux * vt,
    heading: drop.angle + tilt,
    spin: drop.spin ?? 0,
    fuel: drop.fuel ?? 0,
    status: drop.status ?? Status.flying,
  });
  return lander;
}

/** Every field of two landers, compared bit for bit (`Object.is`, so 0 and -0 differ). */
export function landerDiff(a: Lander, b: Lander): string[] {
  const out: string[] = [];
  for (const key of Object.keys(a) as (keyof Lander)[]) {
    if (!Object.is(a[key], b[key])) out.push(`${key}: ${a[key]} vs ${b[key]}`);
  }
  return out;
}

/** Compass degrees to radians, as `compassToRad` does, for readable test angles. */
export const compass = (deg: number): number => ((deg - 90) * Math.PI) / 180;

/** Degrees to radians. */
export const rad = (deg: number): number => (deg * Math.PI) / 180;
