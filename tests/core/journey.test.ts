import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../src/core/config';
import { createJourney, padDistance, respawn } from '../../src/core/journey';
import { createLander, INPUT_NONE } from '../../src/core/lander';
import { compileSystem } from '../../src/core/system';
import { EventKind, Status, Surface } from '../../src/core/types';
import type { System } from '../../src/core/types';
import { createWorld, placeOnPad } from '../../src/core/world';
import { parsed, railDoc } from './helpers';
import { compass, dropLander, fly } from '../helpers/lander';

/**
 * Two massless planets 1,200 u apart and a moon of the first. Pad 0 (home) is on A, pads 1 and 2
 * on B, pad 3 on the moon.
 */
const TWO: System = compileSystem(
  parsed({
    schema: 1,
    id: 'two-planets',
    name: 'Two Planets',
    bodies: [
      {
        id: 'a',
        kind: 'planet',
        name: 'A',
        R: 100,
        g: 0,
        x: 0,
        y: 0,
        terrain: { seed: 1, amp: 0 },
      },
      {
        id: 'b',
        kind: 'planet',
        name: 'B',
        R: 100,
        g: 0,
        x: 1200,
        y: 0,
        terrain: { seed: 2, amp: 0 },
      },
      {
        id: 'm',
        kind: 'planet',
        name: 'M',
        R: 40,
        g: 0,
        parent: 'a',
        orbitR: 400,
        period: 60,
        phase: 0,
        terrain: { seed: 3, amp: 0 },
      },
    ],
    pads: [
      { body: 'a', at: 0 },
      { body: 'b', at: 0 },
      { body: 'b', at: 180 },
      { body: 'm', at: 0 },
    ],
    radius: 3000,
  }),
);

describe('the journey', () => {
  it('starts on the home pad with nothing banked', () => {
    expect(createJourney()).toEqual({ checkpoint: 0, best: 0 });
  });

  it('measures a pad from home between the fixed centres of their rails', () => {
    const world = createWorld(TWO, DEFAULT_TUNING);
    expect(padDistance(world, 0)).toBe(0);
    expect(padDistance(world, 1)).toBe(1200);
    expect(padDistance(world, 2)).toBe(1200);
    // A moon is taken at the centre it circles, so its orbit does not make the number wobble.
    expect(padDistance(world, 3)).toBe(0);
  });

  it('fills the tank, moves the checkpoint and banks only a greater distance on a pad landing', () => {
    const world = createWorld(TWO, DEFAULT_TUNING);
    const journey = createJourney();
    const b = 1;

    // Pad 1, on B: 1,200 u from home.
    let lander = dropLander(world, b, { angle: compass(0), vn: 5, fuel: 10 });
    let flown = fly(world, lander, INPUT_NONE, 300, (l) => l.status !== Status.flying, journey);
    expect(flown.events.map((e) => e.kind)).toEqual([EventKind.landed, EventKind.banked]);
    const banked = flown.events[1];
    expect(banked.value).toBe(1200);
    expect(banked.pad).toBe(1);
    expect(lander.fuel).toBe(DEFAULT_TUNING.fuelUnits);
    expect(journey).toEqual({ checkpoint: 1, best: 1200 });

    // Pad 2, on B too: the same distance banks nothing more, but it is the checkpoint now.
    lander = dropLander(world, b, { angle: compass(180), vn: 5, fuel: 10 });
    flown = fly(world, lander, INPUT_NONE, 300, (l) => l.status !== Status.flying, journey);
    expect(flown.events.map((e) => e.kind)).toEqual([EventKind.landed]);
    expect(lander.fuel).toBe(DEFAULT_TUNING.fuelUnits);
    expect(journey).toEqual({ checkpoint: 2, best: 1200 });

    // Back home: closer, nothing banked.
    lander = dropLander(world, 0, { angle: compass(0), vn: 5, fuel: 10 });
    fly(world, lander, INPUT_NONE, 300, (l) => l.status !== Status.flying, journey);
    expect(journey).toEqual({ checkpoint: 0, best: 1200 });
  });

  it('does nothing for a landing on open ground', () => {
    const world = createWorld(TWO, DEFAULT_TUNING);
    const journey = createJourney();
    const lander = dropLander(world, 1, { angle: compass(90), vn: 5, fuel: 10 });
    const flown = fly(world, lander, INPUT_NONE, 300, (l) => l.status !== Status.flying, journey);
    expect(flown.events.map((e) => e.kind)).toEqual([EventKind.landed]);
    expect(lander.status).toBe(Status.landed);
    expect(lander.pad).toBe(-1);
    expect(lander.surface).toBe(Surface.rock);
    expect(lander.fuel).toBe(10);
    expect(journey).toEqual({ checkpoint: 0, best: 0 });
  });

  it('respawns on the checkpoint pad wherever the moon has gone', () => {
    const system = compileSystem(railDoc());
    const world = createWorld(system, DEFAULT_TUNING);
    const journey = createJourney();
    journey.checkpoint = 1;
    const lander = createLander();
    placeOnPad(lander, world, 1);
    const offX = lander.offX;
    const offY = lander.offY;
    // A wreck somewhere else, and time for the moon to move on.
    lander.status = Status.crashed;
    lander.fuel = 0;
    lander.x = 1e4;
    fly(world, lander, INPUT_NONE, 1500);
    expect(lander.x).toBe(1e4);

    respawn(lander, journey, world);
    const k = 4 * system.pads[1].body;
    expect(lander.status).toBe(Status.landed);
    expect(lander.pad).toBe(1);
    expect(lander.fuel).toBe(DEFAULT_TUNING.fuelUnits);
    expect(lander.offX).toBe(offX);
    expect(lander.offY).toBe(offY);
    expect(lander.x).toBe(world.bodies[k] + offX);
    expect(lander.y).toBe(world.bodies[k + 1] + offY);
    expect(lander.vx).toBe(world.bodies[k + 2]);
    // And it rides on from there.
    fly(world, lander, INPUT_NONE, 300);
    expect(lander.x).toBe(world.bodies[k] + offX);
  });
});
