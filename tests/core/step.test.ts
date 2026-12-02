import { describe, expect, it } from 'vitest';
import { CONFIG, DEFAULT_DEV, DEFAULT_TUNING, resolveTuning } from '../../src/core/config';
import { createEvents } from '../../src/core/events';
import { createJourney } from '../../src/core/journey';
import { copyLander, createLander, INPUT_NONE, packInput } from '../../src/core/lander';
import { createRng, nextFloat } from '../../src/core/rng';
import { compileSystem } from '../../src/core/system';
import { EventKind, Flag, Status } from '../../src/core/types';
import type { Lander, System } from '../../src/core/types';
import { advance, createWorld, placeOnPad } from '../../src/core/world';
import type { World } from '../../src/core/world';
import { compileFile, HOME_FILE, onePlanetDoc, parsed, railDoc, starDoc } from './helpers';
import { fly, landerDiff, worldOf } from '../helpers/lander';

const h = DEFAULT_TUNING.h;

/** A massless planet at the origin: free space anywhere well away from it. */
const EMPTY: System = compileSystem(onePlanetDoc({ R: 100, g: 0 }));

/** A lander in free space at (3000, 0), still, pointing along +x. */
function freeLander(fuel: number): Lander {
  const lander = createLander();
  lander.x = 3000;
  lander.heading = 0;
  lander.fuel = fuel;
  return lander;
}

/** The pull of every body at the lander's centre, along the lander's ground normal. */
function pullAlongNormal(world: World, lander: Lander): number {
  let gx = 0;
  let gy = 0;
  world.system.bodies.forEach((body, i) => {
    const dx = world.bodies[4 * i] - lander.x;
    const dy = world.bodies[4 * i + 1] - lander.y;
    const d2 = dx * dx + dy * dy;
    const d = Math.sqrt(d2);
    gx += ((body.mu * world.tuning.gravity) / d2) * (dx / d);
    gy += ((body.mu * world.tuning.gravity) / d2) * (dy / d);
  });
  return -(gx * lander.nx + gy * lander.ny);
}

describe('thrust and fuel', () => {
  it('burns exactly the tank in a full burn and adds exactly thrust times its seconds', () => {
    const world = worldOf(EMPTY);
    const tuning = world.tuning;
    const lander = freeLander(tuning.fuelUnits);
    const buffer = createEvents();
    const journey = createJourney();
    let burns = 0;
    let fuelOut = 0;
    for (let k = 0; k < 700; k++) {
      advance(world, lander, journey, packInput(0, 8), buffer);
      if ((lander.flags & Flag.thrust) !== 0) burns += 1;
      if ((lander.flags & Flag.fuelOut) !== 0) fuelOut = world.tick;
    }
    // 4,800 units at 8 a tick: 600 ticks, and 5 s of 150 u/s^2 is 750 u/s.
    expect(tuning.fuelUnits).toBe(4800);
    expect(lander.fuel).toBe(0);
    expect(burns).toBe(600);
    expect(fuelOut).toBe(600);
    expect(lander.vx).toBeCloseTo(tuning.thrust * CONFIG.lander.fuel, 9);
    expect(lander.vx).toBeCloseTo(750, 9);
    expect(lander.vy).toBe(0);
  });

  it('burns what is left of a tank that cannot cover the tick, for that share of the push', () => {
    const world = worldOf(EMPTY);
    const lander = freeLander(5);
    fly(world, lander, packInput(0, 8), 1);
    expect(lander.fuel).toBe(0);
    expect(lander.flags & (Flag.thrust | Flag.fuelOut)).toBe(Flag.thrust | Flag.fuelOut);
    expect(lander.vx).toBeCloseTo((5 / 8) * world.tuning.thrust * h, 12);
    // An empty tank pushes nothing.
    const before = lander.vx;
    fly(world, lander, packInput(0, 8), 10);
    expect(lander.vx).toBe(before);
    expect(lander.flags & Flag.thrust).toBe(0);
  });

  it('pushes eighths of full thrust and burns one unit per eighth', () => {
    const world = worldOf(EMPTY);
    const lander = freeLander(1000);
    fly(world, lander, packInput(0, 3), 10);
    expect(lander.fuel).toBe(1000 - 30);
    expect(lander.vx).toBeCloseTo((3 / 8) * world.tuning.thrust * h * 10, 12);
  });

  it('holds height in a hover at thrust equal to gravity', () => {
    // At 150 u from the centre of a planet of R 100 and g 168.75, gravity is 75 u/s^2: half
    // throttle exactly.
    const system = compileSystem(onePlanetDoc({ R: 100, g: 168.75 }));
    const world = worldOf(system);
    const lander = createLander();
    lander.y = -150;
    lander.heading = -Math.PI / 2;
    lander.fuel = world.tuning.fuelUnits;
    fly(world, lander, packInput(0, 4), 600);
    expect(lander.status).toBe(Status.flying);
    expect(Math.hypot(lander.x, lander.y)).toBeCloseTo(150, 9);
    expect(Math.hypot(lander.vx, lander.vy)).toBeLessThan(1e-9);
    expect(lander.fuel).toBe(world.tuning.fuelUnits - 4 * 600);
  });
});

describe('the turn', () => {
  const tuning = DEFAULT_TUNING;
  // 200 degrees a second reached at 2,400 degrees a second squared: 1/12 s, ten ticks.
  const ticksToRate = Math.round(tuning.turnRate / tuning.turnAccel / h);

  it('reaches the commanded rate in the stated time, and holds it', () => {
    expect(ticksToRate).toBe(10);
    for (const turn of [8, -8]) {
      const world = worldOf(EMPTY);
      const lander = freeLander(0);
      const spins: number[] = [];
      for (let k = 0; k < 14; k++) {
        fly(world, lander, packInput(turn, 0), 1);
        spins.push(lander.spin);
      }
      const want = Math.sign(turn) * tuning.turnRate;
      expect(Math.abs(spins[ticksToRate - 2])).toBeLessThan(tuning.turnRate);
      for (let k = ticksToRate - 1; k < 14; k++) expect(spins[k]).toBe(want);
    }
  });

  it('commands a share of the full rate for a share of the full turn', () => {
    const world = worldOf(EMPTY);
    const lander = freeLander(0);
    fly(world, lander, packInput(2, 0), 20);
    expect(lander.spin).toBe((2 / 8) * tuning.turnRate);
  });

  it('turns the heading by the spin each tick, and stops when let go', () => {
    const world = worldOf(EMPTY);
    const lander = freeLander(0);
    let expected = lander.heading;
    for (let k = 0; k < 30; k++) {
      fly(world, lander, packInput(8, 0), 1);
      expected += lander.spin * h;
    }
    expect(lander.heading).toBeCloseTo(expected, 12);
    fly(world, lander, INPUT_NONE, ticksToRate);
    expect(lander.spin).toBe(0);
  });

  it('keeps the heading within half a turn either way', () => {
    const world = worldOf(EMPTY);
    const lander = freeLander(0);
    for (let k = 0; k < 1200; k++) {
      fly(world, lander, packInput(8, 0), 1);
      expect(Math.abs(lander.heading)).toBeLessThanOrEqual(Math.PI);
    }
  });

  it('costs no fuel', () => {
    const world = worldOf(EMPTY);
    const lander = freeLander(100);
    fly(world, lander, packInput(-8, 0), 60);
    expect(lander.fuel).toBe(100);
  });
});

describe('a landed lander', () => {
  const home = compileFile(HOME_FILE);

  it('lifts off only with thrust above its weight, and says so once', () => {
    const probe = worldOf(home);
    const placed = createLander();
    placeOnPad(placed, probe, 0);
    const weight = pullAlongNormal(probe, placed);
    expect(weight).toBeGreaterThan(50);

    for (const share of [0.99, 1.01]) {
      const tuning = resolveTuning(CONFIG, {
        ...DEFAULT_DEV,
        thrust: (share * weight) / CONFIG.lander.thrust,
      });
      const world = createWorld(home, tuning);
      const lander = createLander();
      placeOnPad(lander, world, 0);
      const start = { x: lander.x, y: lander.y };
      const flown = fly(world, lander, packInput(0, 8), 240);
      const kinds = flown.events.map((event) => event.kind);
      if (share < 1) {
        expect(lander.status).toBe(Status.landed);
        expect(kinds).toEqual([]);
        expect(lander.x).toBe(start.x);
        expect(lander.y).toBe(start.y);
        expect(lander.fuel).toBe(tuning.fuelUnits - 8 * 240);
      } else {
        expect(lander.status).toBe(Status.flying);
        expect(kinds).toEqual([EventKind.liftoff]);
        expect(flown.events[0].tick).toBe(1);
        expect(flown.events[0].pad).toBe(0);
        expect(lander.pad).toBe(-1);
        // Still rising, slowly.
        expect(Math.hypot(lander.x, lander.y)).toBeGreaterThan(Math.hypot(start.x, start.y));
      }
    }
  });

  it('burns fuel at a throttle too low to lift, and does nothing else', () => {
    const world = worldOf(home);
    const lander = createLander();
    placeOnPad(lander, world, 1);
    const start = createLander();
    copyLander(start, lander);
    const flown = fly(world, lander, packInput(0, 1), 120);
    expect(flown.events).toEqual([]);
    expect(lander.fuel).toBe(start.fuel - 120);
    expect(lander.flags).toBe(Flag.thrust);
    lander.fuel = start.fuel;
    lander.flags = 0;
    expect(landerDiff(lander, start)).toEqual([]);
  });

  it('does not turn', () => {
    const world = worldOf(home);
    const lander = createLander();
    placeOnPad(lander, world, 0);
    const heading = lander.heading;
    fly(world, lander, packInput(8, 0), 60);
    expect(lander.heading).toBe(heading);
    expect(lander.spin).toBe(0);
  });

  it('rides a moving moon bit for bit', () => {
    const system = compileSystem(railDoc());
    const world = worldOf(system);
    const lander = createLander();
    placeOnPad(lander, world, 1);
    const k = 4 * lander.body;
    for (let tick = 0; tick < 3000; tick++) {
      fly(world, lander, INPUT_NONE, 1);
      if (
        lander.x !== world.bodies[k] + lander.offX ||
        lander.y !== world.bodies[k + 1] + lander.offY ||
        lander.vx !== world.bodies[k + 2] ||
        lander.vy !== world.bodies[k + 3]
      ) {
        throw new Error(`the lander came off its moon at tick ${world.tick}`);
      }
    }
    expect(lander.status).toBe(Status.landed);
  });

  it('lifts off a moving moon once, without landing again', () => {
    const system = compileSystem(railDoc());
    for (const pad of [0, 1]) {
      const world = worldOf(system);
      const lander = createLander();
      placeOnPad(lander, world, pad);
      const flown = fly(world, lander, packInput(0, 8), 120);
      expect(flown.events.map((event) => event.kind)).toEqual([EventKind.liftoff]);
      expect(lander.status).toBe(Status.flying);
      expect(lander.recoveries).toBe(0);
    }
  });
});

describe('the rest of the step', () => {
  it('leaves a wreck alone', () => {
    const world = worldOf(EMPTY);
    const lander = freeLander(100);
    lander.vx = 50;
    lander.status = Status.crashed;
    const before = createLander();
    copyLander(before, lander);
    fly(world, lander, packInput(8, 8), 30);
    expect(landerDiff(lander, before)).toEqual([]);
  });

  it('takes a lander that falls into a star', () => {
    const system = compileSystem(starDoc({ kind: 'sun', R: 100, g: 200 }));
    const world = worldOf(system);
    const lander = createLander();
    lander.x = 300;
    const flown = fly(world, lander, INPUT_NONE, 600, (l) => l.status !== Status.flying);
    expect(lander.status).toBe(Status.sun);
    expect(lander.body).toBe(0);
    expect(flown.events.map((event) => event.kind)).toEqual([EventKind.wrecked]);
    expect(Math.hypot(lander.x, lander.y)).toBeLessThan(system.bodies[0].killR);
  });

  it('warps through a gate with velocity, heading and spin unchanged, then waits', () => {
    const doc = onePlanetDoc({ R: 100, g: 0 });
    doc.wormholes = [{ a: { x: 1000, y: 0 }, b: { x: -1000, y: 500 } }];
    const system = compileSystem(parsed(doc));
    const world = worldOf(system);
    const lander = createLander();
    lander.x = 900;
    lander.vx = 120;
    lander.heading = 0.3;
    const flown = fly(world, lander, INPUT_NONE, 120, (l) => (l.flags & Flag.warped) !== 0);
    const warp = flown.events.find((event) => event.kind === EventKind.warp);
    expect(warp?.gate).toBe(0);
    // Out of the partner at the same offset turned through half a turn.
    expect(lander.x).toBeCloseTo(-1000 - ((warp?.x ?? 0) - 1000), 9);
    expect(lander.y).toBeCloseTo(500, 9);
    expect(lander.vx).toBe(120);
    expect(lander.heading).toBe(0.3);
    expect(lander.warpTicks).toBe(world.tuning.warpSteps);
    fly(world, lander, INPUT_NONE, 5);
    expect(lander.warpTicks).toBe(world.tuning.warpSteps - 5);
  });

  it('drags a lander in air towards the body, and flags it', () => {
    const system = compileSystem(onePlanetDoc({ R: 100, g: 0, atmo: { h: 200, drag: 2 } }));
    const world = worldOf(system);
    const lander = createLander();
    lander.x = 200;
    lander.vy = 50;
    fly(world, lander, INPUT_NONE, 1);
    expect(lander.flags & Flag.atmo).toBe(Flag.atmo);
    // Half way up the shell: drag 1 per second, for one tick.
    expect(lander.vy).toBeCloseTo(50 - 50 * 1 * h, 12);
  });

  it('names the body that pulls hardest', () => {
    const world = worldOf(compileFile(HOME_FILE));
    const lander = createLander();
    lander.y = -400;
    fly(world, lander, INPUT_NONE, 1);
    expect(lander.dominant).toBe(0);
  });
});

describe('determinism', () => {
  it('flies two runs of one input list to the same bits after every tick', () => {
    const home = compileFile(HOME_FILE);
    const rng = createRng(77);
    const inputs: number[] = [];
    while (inputs.length < 6000) {
      const turn = Math.floor(nextFloat(rng) * 17) - 8;
      const throttle = Math.floor(nextFloat(rng) * 9);
      const hold = 1 + Math.floor(nextFloat(rng) * 90);
      for (let k = 0; k < hold; k++) inputs.push(packInput(turn, throttle));
    }
    inputs.fill(packInput(0, 8), 0, 60);

    const worlds = [worldOf(home), worldOf(home)];
    const landers = [createLander(), createLander()];
    const journeys = [createJourney(), createJourney()];
    const buffers = [createEvents(), createEvents()];
    for (let i = 0; i < 2; i++) placeOnPad(landers[i], worlds[i], 0);
    let ended = -1;
    for (let k = 0; k < inputs.length; k++) {
      for (let i = 0; i < 2; i++)
        advance(worlds[i], landers[i], journeys[i], inputs[k], buffers[i]);
      const diff = landerDiff(landers[0], landers[1]);
      if (diff.length > 0) throw new Error(`tick ${k}: ${diff.join(', ')}`);
      expect(buffers[0].count).toBe(buffers[1].count);
      for (let e = 0; e < buffers[0].count; e++) {
        expect(buffers[0].items[e]).toEqual(buffers[1].items[e]);
      }
      if (ended < 0 && landers[0].status >= Status.crashed) ended = k;
    }
    expect(worlds[0].bodies).toEqual(worlds[1].bodies);
    expect(journeys[0]).toEqual(journeys[1]);
  });
});
