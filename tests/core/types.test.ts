import { describe, expect, it } from 'vitest';
import {
  BodyKind,
  EventKind,
  Flag,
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

  it('keeps the remaining ids as Planet Golf numbers them', () => {
    expect(BodyKind).toEqual({ planet: 0, sun: 1, blackhole: 2, anchor: 3 });
    expect(EventKind).toEqual({ impact: 1, warp: 2 });
  });

  it('freezes every table', () => {
    for (const table of [Surface, BodyKind, Flag, EventKind, SURFACE_KEYS]) {
      expect(Object.isFrozen(table)).toBe(true);
    }
  });
});
