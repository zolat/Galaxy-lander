import { describe, expect, it } from 'vitest';
import { angleDiff } from '../../src/core/angles';
import { DEFAULT_TUNING } from '../../src/core/config';
import type { Tuning } from '../../src/core/config';
import { createEvents } from '../../src/core/events';
import { createJourney } from '../../src/core/journey';
import { createLander, INPUT_NONE, packInput } from '../../src/core/lander';
import { surfaceRadius } from '../../src/core/terrain';
import { EventKind, Status } from '../../src/core/types';
import type { Lander, SimEvent, System } from '../../src/core/types';
import { advance, createWorld, placeOnPad } from '../../src/core/world';
import type { World } from '../../src/core/world';
import { compileFile, HOME_FILE } from './helpers';

/*
 * Can it be flown? A short closed-loop pilot, of the kind a careful player is, hops between Pip's
 * two pads with the first-guess numbers: lift off, climb and cruise towards the other pad, slow
 * down over it, and come down upright and slowly. It proves a landing can be done, and its
 * figures (fuel, time, arrival) are what step 1 is for. It is a test of the numbers, not a pilot
 * for the game: the autopilot comes in step 5.
 */

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** The pilot's own numbers. */
const PILOT = {
  /** Fastest it cruises along the ground, u/s. */
  cruise: 45,
  /** Cruise height above the ground, at most, u, and how it scales with the distance left. */
  cruiseHeight: 35,
  heightPerArc: 0.25,
  /** Within this much arc of the pad it comes straight down, u. */
  overPad: 6,
  /** Fastest climb and descent while cruising, and the descent rates over the pad, u/s. */
  climb: 25,
  sink: 18,
  finalSink: 12,
  touchSink: 2.5,
  /** Below this height it stands upright and stops correcting sideways, u. */
  flare: 6,
  /** Gains on speed errors (per second) and on heading error. */
  radialGain: 3,
  tangentGain: 1.5,
  arcGain: 0.6,
  heightGain: 1.2,
  turnGain: 12,
  /** Most lean while cruising, and while flaring, radians. */
  lean: 0.6,
  flareLean: 0.08,
};

/** One tick of the pilot: the input that takes `lander` towards pad `to`. */
function pilot(world: World, lander: Lander, to: number, tuning: Tuning): number {
  const system = world.system;
  const pad = system.pads[to];
  const body = system.bodies[pad.body];
  const terrain = body.terrain;
  if (terrain === null) throw new Error('a pad is on a planet');
  const k = 4 * pad.body;
  const rx = lander.x - world.bodies[k];
  const ry = lander.y - world.bodies[k + 1];
  const r = Math.hypot(rx, ry);
  const upx = rx / r;
  const upy = ry / r;
  const vx = lander.vx - world.bodies[k + 2];
  const vy = lander.vy - world.bodies[k + 3];
  const vr = vx * upx + vy * upy;
  const vt = -vx * upy + vy * upx;
  const here = Math.atan2(ry, rx);
  const arc = angleDiff(pad.angle, here) * r;
  const height = r - surfaceRadius(terrain, here) - tuning.footY - tuning.footR;
  const g = (body.mu * tuning.gravity) / (r * r);

  const over = Math.abs(arc) < PILOT.overPad;
  const wantHeight = over ? 0 : clamp(Math.abs(arc) * PILOT.heightPerArc, 0, PILOT.cruiseHeight);
  const wantVt = clamp(arc * PILOT.arcGain, -PILOT.cruise, PILOT.cruise);
  const wantVr = over
    ? -clamp(height * 0.8 + 2, PILOT.touchSink, PILOT.finalSink)
    : clamp((wantHeight - height) * PILOT.heightGain, -PILOT.sink, PILOT.climb);
  const ar = Math.max(0.1, g + (wantVr - vr) * PILOT.radialGain);
  let at = (wantVt - vt) * PILOT.tangentGain;
  if (height < PILOT.flare) at = clamp(at, -5, 5);
  const lean = height < PILOT.flare ? PILOT.flareLean : PILOT.lean;
  const wantHeading = here + clamp(Math.atan2(at, ar), -lean, lean);
  const error = angleDiff(wantHeading, lander.heading);
  const rate = clamp(error * PILOT.turnGain, -tuning.turnRate, tuning.turnRate);
  const turn = clamp(Math.round((rate / tuning.turnRate) * 8), -8, 8);
  const push = Math.hypot(ar, at) * Math.cos(error);
  const throttle = Math.abs(error) > 0.5 ? 0 : clamp(Math.round((push / tuning.thrust) * 8), 0, 8);
  return packInput(turn, throttle);
}

interface Hop {
  readonly landed: SimEvent | null;
  readonly lander: Lander;
  readonly seconds: number;
  readonly fuelUsed: number;
}

/** Flies from pad `from` to pad `to` with the pilot, for at most 40 s. */
function hop(system: System, from: number, to: number): Hop {
  const tuning = DEFAULT_TUNING;
  const world = createWorld(system, tuning);
  const lander = createLander();
  placeOnPad(lander, world, from);
  const journey = createJourney();
  const events = createEvents();
  let landed: SimEvent | null = null;
  let fuelUsed = 0;
  for (let t = 0; t < 40 * 120; t++) {
    const fuel = lander.fuel;
    // Once down, it stays down.
    const input =
      t > 10 && lander.status === Status.landed ? INPUT_NONE : pilot(world, lander, to, tuning);
    advance(world, lander, journey, input, events);
    if (lander.fuel < fuel) fuelUsed += fuel - lander.fuel;
    for (let i = 0; i < events.count; i++) {
      if (events.items[i].kind === EventKind.landed) landed = { ...events.items[i] };
    }
    if (t > 10 && lander.status !== Status.flying) break;
  }
  return { landed, lander, seconds: world.tick * tuning.h, fuelUsed };
}

describe('the first-guess numbers can be flown', () => {
  const home = compileFile(HOME_FILE);

  it.each([
    [0, 1],
    [1, 0],
  ])('a pilot hops from Pip’s pad %d and lands on pad %d', (from, to) => {
    const flown = hop(home, from, to);
    const { landed, lander } = flown;
    if (landed === null) throw new Error(`no landing: ${JSON.stringify(lander)}`);
    expect(lander.status).toBe(Status.landed);
    expect(landed.pad).toBe(to);
    expect(lander.recoveries).toBe(0);
    // Down well inside the pad's limits, and with fuel to spare.
    const tuning = DEFAULT_TUNING;
    expect(landed.vn).toBeLessThan(tuning.landVn[landed.surface] / 2);
    expect(Math.abs(landed.vt)).toBeLessThan(tuning.landVt[landed.surface] / 2);
    expect(Math.abs(landed.tilt)).toBeLessThan(tuning.landTilt[landed.surface] / 2);
    expect(flown.fuelUsed).toBeLessThan(0.6 * tuning.fuelUnits);
    expect(flown.seconds).toBeLessThan(15);
  });
});
