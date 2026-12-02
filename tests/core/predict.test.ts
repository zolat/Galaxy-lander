import { describe, expect, it } from 'vitest';
import { CONFIG, DEFAULT_DEV, DEFAULT_TUNING, resolveTuning } from '../../src/core/config';
import { createJourney } from '../../src/core/journey';
import { judgeTouchdown, createMeasures } from '../../src/core/landing';
import { copyLander, createLander, INPUT_NONE, packInput } from '../../src/core/lander';
import { CoastEnd, createCoast, predictCoast } from '../../src/core/predict';
import { compileSystem } from '../../src/core/system';
import { EventKind, Fail, Flag, Status } from '../../src/core/types';
import type { Lander } from '../../src/core/types';
import { advance, copyWorld, createWorld, placeOnPad } from '../../src/core/world';
import type { World } from '../../src/core/world';
import { compileFile, HOME_FILE, onePlanetDoc, parsed, starDoc } from './helpers';
import { fly, landerDiff } from '../helpers/lander';

/** A copy of a world and a lander, to fly with the engine off beside the coast line. */
function twin(world: World, lander: Lander): { world: World; lander: Lander } {
  const w = createWorld(world.system, world.tuning);
  copyWorld(w, world);
  const l = createLander();
  copyLander(l, lander);
  return { world: w, lander: l };
}

/** A lander lifted off the home pad and turning, a little way into a hop. */
function hopping(): { world: World; lander: Lander } {
  const world = createWorld(compileFile(HOME_FILE), DEFAULT_TUNING);
  const lander = createLander();
  placeOnPad(lander, world, 0);
  fly(world, lander, (k) => packInput(k < 25 ? 0 : 3, 8), 50);
  expect(lander.status).toBe(Status.flying);
  return { world, lander };
}

describe('the coast line', () => {
  it('is a lander flown with the engine off, bit for bit, point for point', () => {
    const { world, lander } = hopping();
    expect(lander.spin).not.toBe(0);
    const coast = createCoast(world.tuning);
    predictCoast(world, lander, coast);
    expect(coast.end).toBe(CoastEnd.ground);

    const flown = twin(world, lander);
    const journey = createJourney();
    const positions: number[] = [];
    for (let k = 0; k < world.tuning.previewSteps; k++) {
      advance(flown.world, flown.lander, journey, INPUT_NONE, null);
      positions.push(flown.lander.x, flown.lander.y);
      if (flown.lander.status !== Status.flying) break;
    }
    const steps = positions.length / 2;
    const every = world.tuning.sampleEvery;
    let j = 0;
    for (let k = 0; k < steps; k += every) {
      expect(coast.points[2 * j]).toBe(positions[2 * k]);
      expect(coast.points[2 * j + 1]).toBe(positions[2 * k + 1]);
      j += 1;
    }
    // The last point is where the flight ended, sampled or not.
    expect(coast.points[2 * coast.count - 2]).toBe(flown.lander.x);
    expect(coast.points[2 * coast.count - 1]).toBe(flown.lander.y);
    expect(coast.count).toBe(j + ((steps - 1) % every === 0 ? 0 : 1));
    expect(coast.endTick).toBe(flown.world.tick);
    expect(coast.endBody).toBe(flown.lander.body);
    expect(coast.endSurface).toBe(flown.lander.surface);
  });

  it('does not disturb the world or the lander', () => {
    const { world, lander } = hopping();
    const before = twin(world, lander);
    predictCoast(world, lander, createCoast(world.tuning));
    expect(landerDiff(lander, before.lander)).toEqual([]);
    expect(world.tick).toBe(before.world.tick);
    expect(world.bodies).toEqual(before.world.bodies);
  });

  it('gives the arrival measures against the present heading, judged by the rule', () => {
    const { world, lander } = hopping();
    const coast = createCoast(world.tuning);
    predictCoast(world, lander, coast);
    const flown = twin(world, lander);
    const events = fly(
      flown.world,
      flown.lander,
      INPUT_NONE,
      720,
      (l) => l.status !== Status.flying,
    ).events;
    const touch = events.find((e) => e.kind === EventKind.landed || e.kind === EventKind.wrecked);
    if (touch === undefined) throw new Error('the hop never came down');
    expect(coast.vn).toBe(touch.vn);
    expect(coast.vt).toBe(touch.vt);
    const ux = Math.cos(lander.heading);
    const uy = Math.sin(lander.heading);
    expect(coast.tilt).toBeCloseTo(
      Math.atan2(touch.nx * uy - touch.ny * ux, touch.nx * ux + touch.ny * uy),
      12,
    );
    const m = createMeasures();
    Object.assign(m, {
      surface: touch.surface,
      vn: touch.vn,
      vt: touch.vt,
      tilt: coast.tilt,
      spin: touch.spin,
      slope: touch.slope,
    });
    expect(coast.fail).toBe(judgeTouchdown(world.tuning, m));
    // This hop comes down fast.
    expect(coast.fail).toBe(Fail.tooFast);
  });

  it('runs to the horizon in empty space, a point every few steps and the end', () => {
    const world = createWorld(compileSystem(onePlanetDoc({ R: 100, g: 0 })), DEFAULT_TUNING);
    const lander = createLander();
    lander.x = 3000;
    lander.vx = 10;
    const coast = createCoast(world.tuning);
    predictCoast(world, lander, coast);
    expect(coast.end).toBe(CoastEnd.horizon);
    expect(coast.endTick).toBe(720);
    // 360 samples on steps 1, 3, ... 719, and the end after step 720.
    expect(coast.count).toBe(361);
    expect(coast.points[0]).toBeCloseTo(3000 + 10 * world.tuning.h, 12);
    expect(coast.points[720]).toBeCloseTo(3000 + 10 * 6, 9);
    expect(coast.endBody).toBe(-1);
  });

  it('stops at a star and says so', () => {
    const world = createWorld(
      compileSystem(starDoc({ kind: 'blackhole', R: 60, g: 300 })),
      DEFAULT_TUNING,
    );
    const lander = createLander();
    lander.x = 200;
    const coast = createCoast(world.tuning);
    predictCoast(world, lander, coast);
    expect(coast.end).toBe(CoastEnd.star);
    expect(coast.endBody).toBe(0);
    expect(coast.fail).toBe(Fail.none);
  });

  it('starts a new run of points after a warp', () => {
    const doc = onePlanetDoc({ R: 100, g: 0 });
    doc.wormholes = [{ a: { x: 1000, y: 0 }, b: { x: -1000, y: 500 } }];
    const world = createWorld(compileSystem(parsed(doc)), DEFAULT_TUNING);
    const lander = createLander();
    lander.x = 900;
    lander.vx = 120;
    const coast = createCoast(world.tuning);
    predictCoast(world, lander, coast);
    expect(coast.breakCount).toBe(1);
    const at = coast.breaks[0];
    expect(coast.points[2 * at - 2]).toBeGreaterThan(900);
    expect(coast.points[2 * at]).toBeLessThan(-900);
  });

  it('has no line for a lander that is not flying', () => {
    const world = createWorld(compileFile(HOME_FILE), DEFAULT_TUNING);
    const lander = createLander();
    placeOnPad(lander, world, 0);
    const coast = createCoast(world.tuning);
    predictCoast(world, lander, coast);
    expect(coast.count).toBe(0);
    expect(coast.end).toBe(CoastEnd.horizon);
  });

  it('stretches with the dev multiplier, and a coast made for a shorter one cuts it short', () => {
    const long = resolveTuning(CONFIG, { ...DEFAULT_DEV, preview: 2 });
    expect(long.previewSteps).toBe(1440);
    const world = createWorld(compileSystem(onePlanetDoc({ R: 100, g: 0 })), long);
    const lander = createLander();
    lander.x = 3000;
    lander.vx = 10;
    const fits = createCoast(long);
    predictCoast(world, lander, fits);
    expect(fits.count).toBe(721);
    const short = createCoast(DEFAULT_TUNING);
    predictCoast(world, lander, short);
    expect(short.count).toBe(short.points.length / 2);
    expect(short.endTick).toBe(1440);
  });

  it('stops at a bounce, the first touch', () => {
    const world = createWorld(
      compileSystem(onePlanetDoc({ R: 200, g: 72, base: 'rubber' })),
      DEFAULT_TUNING,
    );
    const lander = createLander();
    lander.y = -260;
    const coast = createCoast(world.tuning);
    predictCoast(world, lander, coast);
    expect(coast.end).toBe(CoastEnd.ground);
    expect(coast.fail).toBe(Fail.none);
    expect(coast.vn).toBeGreaterThan(world.tuning.rubberMin);
    // The coast's copy bounced; a lander flown the same way bounces on that tick.
    const flown = twin(world, lander);
    fly(flown.world, flown.lander, INPUT_NONE, 720, (l) => (l.flags & Flag.impact) !== 0);
    expect(flown.world.tick).toBe(coast.endTick);
  });
});
