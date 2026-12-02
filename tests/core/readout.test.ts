import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../src/core/config';
import { createLander } from '../../src/core/lander';
import {
  createDescent,
  createOrbitInfo,
  FlightState,
  flightState,
  orbitInfo,
  readDescent,
} from '../../src/core/readout';
import { compileSystem } from '../../src/core/system';
import { Status, Surface } from '../../src/core/types';
import { createWorld, placeOnPad } from '../../src/core/world';
import { compileFile, HOME_FILE, onePlanetDoc } from './helpers';
import { compass, rad } from '../helpers/lander';

const tuning = DEFAULT_TUNING;
/** A round planet of R 100 and g 50 with water from compass 120 to 160. */
const ROUND = compileSystem(
  onePlanetDoc({ R: 100, g: 50, zones: [{ from: 120, to: 160, type: 'water' }] }),
);

describe('readDescent', () => {
  it('reads a lander standing on a pad as down and still, with the pad’s limits', () => {
    const world = createWorld(compileFile(HOME_FILE), tuning);
    const lander = createLander();
    placeOnPad(lander, world, 0);
    const out = createDescent();
    readDescent(world, lander, out);
    expect(out.body).toBe(0);
    expect(Math.abs(out.height)).toBeLessThan(1e-9);
    expect(out.vn).toBe(0);
    expect(out.vt).toBe(0);
    expect(Math.abs(out.tilt)).toBeLessThan(1e-12);
    expect(out.surface).toBe(Surface.pad);
    expect(out.limitVn).toBe(tuning.landVn[Surface.pad]);
    expect(out.limitVt).toBe(tuning.landVt[Surface.pad]);
    expect(out.limitTilt).toBe(tuning.landTilt[Surface.pad]);
  });

  it('measures the height of the lowest foot, the speeds against the body and the lean', () => {
    const world = createWorld(ROUND, tuning);
    const lander = createLander();
    const angle = compass(320);
    const r = 150;
    lander.x = Math.cos(angle) * r;
    lander.y = Math.sin(angle) * r;
    // Falling at 7 u/s and moving clockwise at 3 u/s.
    lander.vx = -Math.cos(angle) * 7 - Math.sin(angle) * 3;
    lander.vy = -Math.sin(angle) * 7 + Math.cos(angle) * 3;
    lander.heading = angle;
    const out = createDescent();
    readDescent(world, lander, out);
    expect(out.body).toBe(0);
    expect(out.vn).toBeCloseTo(7, 12);
    expect(out.vt).toBeCloseTo(3, 12);
    expect(out.tilt).toBeCloseTo(0, 12);
    expect(out.surface).toBe(Surface.rock);
    // Upright on a round planet: each foot is 10 u out of line with the centre, so a little
    // higher than the 150 - 100 - 6 - 3 it would be straight under.
    const foot = Math.hypot(r - tuning.footY, tuning.footX) - 100 - tuning.footR;
    expect(out.height).toBeCloseTo(foot, 1);

    lander.heading = angle + rad(10);
    readDescent(world, lander, out);
    expect(out.tilt).toBeCloseTo(rad(10), 12);
    lander.heading = angle - rad(10);
    readDescent(world, lander, out);
    expect(out.tilt).toBeCloseTo(rad(-10), 12);
    // Leaning, one foot comes lower.
    expect(out.height).toBeLessThan(foot);
  });

  it('reads the height over water from its level, with no limits to land by', () => {
    const world = createWorld(ROUND, tuning);
    const lander = createLander();
    const angle = compass(140);
    lander.x = Math.cos(angle) * 140;
    lander.y = Math.sin(angle) * 140;
    lander.heading = angle;
    const out = createDescent();
    readDescent(world, lander, out);
    expect(out.surface).toBe(Surface.water);
    const terrain = ROUND.bodies[0].terrain;
    if (terrain === null) throw new Error('a planet has terrain');
    const foot = Math.hypot(140 - tuning.footY, tuning.footX) - terrain.liquidR - tuning.footR;
    expect(out.height).toBeCloseTo(foot, 1);
    expect(out.limitVn).toBe(0);
  });

  it('picks the planet whose ground is nearest', () => {
    const world = createWorld(compileFile('tests/fixtures/systems/fx-moon.json'), tuning);
    const moon = 1;
    const k = 4 * moon;
    const lander = createLander();
    lander.x = world.bodies[k];
    lander.y = world.bodies[k + 1] - 80;
    lander.heading = -Math.PI / 2;
    const out = createDescent();
    readDescent(world, lander, out);
    expect(out.body).toBe(moon);
  });
});

describe('the flight state', () => {
  it('reads a lander that is not flying as landed', () => {
    const world = createWorld(ROUND, tuning);
    const lander = createLander();
    placeOnPad(lander, world, 0);
    expect(flightState(world, lander)).toBe(FlightState.landed);
    lander.status = Status.crashed;
    expect(flightState(world, lander)).toBe(FlightState.landed);
  });

  it('tells an orbit from a fall and from an escape', () => {
    const world = createWorld(ROUND, tuning);
    const mu = ROUND.bodies[0].mu;
    const lander = createLander();
    lander.dominant = 0;
    const r = 200;
    lander.y = -r;
    const circular = Math.sqrt(mu / r);
    lander.vx = circular;
    expect(flightState(world, lander)).toBe(FlightState.orbit);
    lander.vx = 0.5 * circular;
    expect(flightState(world, lander)).toBe(FlightState.suborbital);
    lander.vx = 1.5 * circular;
    expect(flightState(world, lander)).toBe(FlightState.escaping);
  });

  it('wants an orbit to clear the highest ground by the lander’s reach', () => {
    const world = createWorld(ROUND, tuning);
    const mu = ROUND.bodies[0].mu;
    const maxR = ROUND.bodies[0].maxR;
    const lander = createLander();
    lander.dominant = 0;
    const out = createOrbitInfo();
    for (const [r, closed] of [
      [maxR + tuning.reach + tuning.orbitClearance + 0.5, true],
      [maxR + tuning.reach + tuning.orbitClearance - 0.5, false],
    ] as const) {
      lander.y = -r;
      lander.vx = Math.sqrt(mu / r);
      orbitInfo(world, lander, out);
      expect(out.bound).toBe(true);
      expect(out.periapsis).toBeCloseTo(r, 4);
      expect(out.closed).toBe(closed);
    }
  });
});
