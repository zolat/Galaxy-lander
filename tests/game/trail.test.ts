import { describe, expect, it } from 'vitest';
import { breakTrail, clearTrail, createTrail, pushTrail, trailAt } from '../../src/game/trail';
import type { Trail } from '../../src/game/trail';
import type { ScreenPoint } from '../../src/game/types';

/** Every sample, oldest first, as [x, y, brk]. */
function samples(t: Trail): [number, number, boolean][] {
  const p: ScreenPoint = { x: 0, y: 0 };
  const out: [number, number, boolean][] = [];
  for (let i = 0; i < t.count; i += 1) {
    const brk = trailAt(t, i, p);
    out.push([p.x, p.y, brk]);
  }
  return out;
}

describe('createTrail', () => {
  it('preallocates its buffers and starts empty', () => {
    const t = createTrail(5);
    expect(t.capacity).toBe(5);
    expect(t.xy).toHaveLength(10);
    expect(t.brk).toHaveLength(5);
    expect(t.count).toBe(0);
    expect(t.head).toBe(0);
    expect(t.nextBreak).toBe(false);
  });

  it('refuses a capacity that is not a whole number of at least 1', () => {
    expect(() => createTrail(0)).toThrow(RangeError);
    expect(() => createTrail(2.5)).toThrow(RangeError);
    expect(() => createTrail(Number.NaN)).toThrow(RangeError);
  });
});

describe('pushTrail and trailAt', () => {
  it('reads the samples oldest first', () => {
    const t = createTrail(4);
    pushTrail(t, 1, 10);
    pushTrail(t, 2, 20);
    pushTrail(t, 3, 30);
    expect(t.count).toBe(3);
    expect(samples(t)).toEqual([
      [1, 10, false],
      [2, 20, false],
      [3, 30, false],
    ]);
  });

  it('overwrites the oldest when full and keeps the order', () => {
    const t = createTrail(3);
    for (let i = 1; i <= 7; i += 1) pushTrail(t, i, -i);
    expect(t.count).toBe(3);
    expect(samples(t)).toEqual([
      [5, -5, false],
      [6, -6, false],
      [7, -7, false],
    ]);
  });

  it('keeps the order at every wrap position', () => {
    const t = createTrail(4);
    for (let n = 1; n <= 13; n += 1) {
      pushTrail(t, n, n * 2);
      const want: [number, number, boolean][] = [];
      for (let v = Math.max(1, n - 3); v <= n; v += 1) want.push([v, v * 2, false]);
      expect(samples(t)).toEqual(want);
    }
  });

  it('works with a capacity of one', () => {
    const t = createTrail(1);
    pushTrail(t, 1, 1);
    pushTrail(t, 2, 2);
    expect(samples(t)).toEqual([[2, 2, false]]);
  });

  it('keeps the bits of the values it is given', () => {
    const t = createTrail(2);
    pushTrail(t, -0, 0.1 + 0.2);
    const p: ScreenPoint = { x: 1, y: 1 };
    trailAt(t, 0, p);
    expect(Object.is(p.x, -0)).toBe(true);
    expect(p.y).toBe(0.1 + 0.2);
  });

  it('throws for an index outside the samples', () => {
    const t = createTrail(4);
    const p: ScreenPoint = { x: 0, y: 0 };
    expect(() => trailAt(t, 0, p)).toThrow(RangeError);
    pushTrail(t, 1, 1);
    expect(() => trailAt(t, 1, p)).toThrow(RangeError);
    expect(() => trailAt(t, -1, p)).toThrow(RangeError);
    expect(() => trailAt(t, 0.5, p)).toThrow(RangeError);
    expect(trailAt(t, 0, p)).toBe(false);
  });
});

describe('breakTrail', () => {
  it('flags the next sample only', () => {
    const t = createTrail(8);
    pushTrail(t, 1, 0);
    pushTrail(t, 2, 0);
    breakTrail(t);
    expect(t.nextBreak).toBe(true);
    pushTrail(t, 3, 0);
    expect(t.nextBreak).toBe(false);
    pushTrail(t, 4, 0);
    expect(samples(t).map((s) => s[2])).toEqual([false, false, true, false]);
  });

  it('keeps a pending break until the next push, and two breaks are one', () => {
    const t = createTrail(4);
    pushTrail(t, 1, 0);
    breakTrail(t);
    breakTrail(t);
    pushTrail(t, 2, 0);
    pushTrail(t, 3, 0);
    expect(samples(t).map((s) => s[2])).toEqual([false, true, false]);
  });

  it('moves with its sample through the ring and goes when the sample is overwritten', () => {
    const t = createTrail(3);
    pushTrail(t, 1, 0);
    breakTrail(t);
    pushTrail(t, 2, 0);
    pushTrail(t, 3, 0);
    pushTrail(t, 4, 0);
    expect(samples(t)).toEqual([
      [2, 0, true],
      [3, 0, false],
      [4, 0, false],
    ]);
    pushTrail(t, 5, 0);
    expect(samples(t).map((s) => s[2])).toEqual([false, false, false]);
  });

  it('clears an old flag when its slot is reused', () => {
    const t = createTrail(2);
    breakTrail(t);
    pushTrail(t, 1, 0);
    pushTrail(t, 2, 0);
    pushTrail(t, 3, 0);
    expect(samples(t).map((s) => s[2])).toEqual([false, false]);
  });
});

describe('clearTrail', () => {
  it('empties the ring and drops a pending break', () => {
    const t = createTrail(3);
    pushTrail(t, 1, 0);
    pushTrail(t, 2, 0);
    breakTrail(t);
    clearTrail(t);
    expect(t.count).toBe(0);
    expect(t.head).toBe(0);
    expect(t.nextBreak).toBe(false);
    expect(samples(t)).toEqual([]);
    pushTrail(t, 9, 8);
    expect(samples(t)).toEqual([[9, 8, false]]);
  });
});
