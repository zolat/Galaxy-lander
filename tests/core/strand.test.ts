import { describe, expect, it } from 'vitest';
import { CONFIG, DEFAULT_TUNING } from '../../src/core/config';
import { createJourney } from '../../src/core/journey';
import { createLander, INPUT_NONE } from '../../src/core/lander';
import { createOrbitInfo, orbitInfo } from '../../src/core/orbit';
import {
  clearStrandWatch,
  createStrandWatch,
  orbitAdvice,
  strandLimits,
  strandTick,
} from '../../src/core/strand';
import { compileSystem } from '../../src/core/system';
import { Status } from '../../src/core/types';
import type { Lander } from '../../src/core/types';
import { advance, createWorld, placeOnPad } from '../../src/core/world';
import type { World } from '../../src/core/world';
import { onePlanetDoc } from './helpers';

const lim = strandLimits(CONFIG.stranded, DEFAULT_TUNING.h);
const ROUND = compileSystem(onePlanetDoc({ R: 100, g: 50 }));

/** Flies `ticks` ticks with the engine off, ticking the watch; the tick it latched, or -1. */
function watch(world: World, lander: Lander, ticks: number, w = createStrandWatch()): number {
  const orbit = createOrbitInfo();
  const journey = createJourney();
  for (let k = 0; k < ticks; k++) {
    advance(world, lander, journey, INPUT_NONE, null);
    const valid = orbitInfo(world, lander, orbit);
    if (strandTick(w, lander, orbit, valid, lim)) return k + 1;
  }
  return -1;
}

/** A lander in a circular orbit 100 u above the round planet. */
function orbiting(fuel: number): { world: World; lander: Lander } {
  const world = createWorld(ROUND, DEFAULT_TUNING);
  const lander = createLander();
  const r = 200;
  lander.y = -r;
  lander.vx = Math.sqrt(ROUND.bodies[0].mu / r);
  lander.fuel = fuel;
  return { world, lander };
}

describe('the strand watch', () => {
  it('turns the configured seconds into ticks', () => {
    expect(lim.closedTicks).toBe(300);
    expect(lim.airborneTicks).toBe(3600);
    expect(lim.orbitHintTicks).toBe(600);
  });

  it('strands an empty lander in a closed orbit after the closed-orbit time', () => {
    const { world, lander } = orbiting(0);
    expect(watch(world, lander, 1000)).toBe(lim.closedTicks);
  });

  it('does not strand a lander in orbit with fuel left, but advises a burn', () => {
    const { world, lander } = orbiting(100);
    const w = createStrandWatch();
    expect(watch(world, lander, lim.orbitHintTicks + 10, w)).toBe(-1);
    expect(orbitAdvice(w, lim)).toBe(true);
    clearStrandWatch(w);
    expect(orbitAdvice(w, lim)).toBe(false);
  });

  it('strands an empty lander landed on open ground, and not one on a pad', () => {
    const world = createWorld(ROUND, DEFAULT_TUNING);
    const lander = createLander();
    placeOnPad(lander, world, 0);
    lander.fuel = 0;
    expect(watch(world, lander, 10)).toBe(-1);
    lander.pad = -1;
    expect(watch(world, lander, 10)).toBe(1);
  });

  it('never strands a wreck', () => {
    const { world, lander } = orbiting(0);
    lander.status = Status.crashed;
    expect(watch(world, lander, 1000)).toBe(-1);
  });
});
