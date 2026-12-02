import { describe, expect, it } from 'vitest';
import {
  BodyKind,
  EventKind,
  Fail,
  Flag,
  isWrecked,
  Status,
  Surface,
  SURFACE_COUNT,
  SURFACE_KEYS,
} from '../../src/core/types';

/*
 * The ids are relied on as numbers: they index typed arrays and lookup tables, sit in bit masks,
 * and will be written into goldens. These tests pin the properties other modules build on.
 */
describe('core types', () => {
  it('numbers the surfaces 0 to 6, pad first, solids next and liquids last', () => {
    expect(Object.values(Surface)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(SURFACE_COUNT).toBe(7);
    expect(Surface).toEqual({ pad: 0, rock: 1, dust: 2, ice: 3, rubber: 4, water: 5, lava: 6 });
  });

  it('lists surface names by id', () => {
    expect(SURFACE_KEYS).toHaveLength(SURFACE_COUNT);
    expect([...SURFACE_KEYS]).toEqual(Object.keys(Surface));
    for (const key of SURFACE_KEYS) expect(SURFACE_KEYS[Surface[key]]).toBe(key);
  });

  it('gives each flag its own bit', () => {
    const bits = Object.values(Flag);
    for (const bit of bits) expect(Math.log2(bit) % 1).toBe(0);
    expect(new Set(bits).size).toBe(bits.length);
    expect(bits.reduce((mask, bit) => mask | bit, 0)).toBe(255);
  });

  it('keeps the body kinds as Planet Golf numbers them', () => {
    expect(BodyKind).toEqual({ planet: 0, sun: 1, blackhole: 2, anchor: 3 });
  });

  it('numbers the statuses, failures and events of the lander as the step 1 contract does', () => {
    expect(Status).toEqual({
      flying: 0,
      landed: 1,
      crashed: 2,
      water: 3,
      lava: 4,
      sun: 5,
      blackhole: 6,
    });
    expect(Fail).toEqual({
      none: 0,
      tooFast: 1,
      sideways: 2,
      tilted: 3,
      spinning: 4,
      steep: 5,
      hull: 6,
    });
    expect(EventKind).toEqual({ warp: 1, liftoff: 2, landed: 3, wrecked: 4, bounce: 5, banked: 6 });
  });

  it('counts every status from crashed up as a wreck', () => {
    expect(isWrecked(Status.flying)).toBe(false);
    expect(isWrecked(Status.landed)).toBe(false);
    for (const status of [
      Status.crashed,
      Status.water,
      Status.lava,
      Status.sun,
      Status.blackhole,
    ]) {
      expect(isWrecked(status)).toBe(true);
    }
  });

  it('freezes every table', () => {
    for (const table of [Surface, BodyKind, Flag, EventKind, Status, Fail, SURFACE_KEYS]) {
      expect(Object.isFrozen(table)).toBe(true);
    }
  });
});
