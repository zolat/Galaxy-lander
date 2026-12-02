import { describe, expect, it } from 'vitest';
import { layoutDots } from '../../src/render/dotLayout';

/*
 * Dots along the coast line (lifted from Planet Golf with its tests): even spacing on a straight
 * line and round corners, no dot on the jump across a break, the maxDots cap and an empty input.
 * Planet Golf's last case, a real wormhole line, waits for a system with a wormhole.
 */

/** Rounding of a path length summed over a few hundred segments. */
const EPS = 1e-9;

function line(...xy: number[]): Float64Array {
  return Float64Array.from(xy);
}

function breaksOf(...idx: number[]): Int32Array {
  return Int32Array.from(idx);
}

function dots(out: Float64Array, n: number): [number, number][] {
  const r: [number, number][] = [];
  for (let i = 0; i < n; i += 1) r.push([out[2 * i], out[2 * i + 1]]);
  return r;
}

function run(
  points: Float64Array,
  spacing: number,
  breaks = breaksOf(),
  maxDots = 1000,
  count = points.length / 2,
): [number, number][] {
  const out = new Float64Array(2 * maxDots);
  const n = layoutDots(points, count, breaks, breaks.length, spacing, out, maxDots);
  return dots(out, n);
}

function expectDots(actual: [number, number][], expected: [number, number][]): void {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i += 1) {
    expect(Math.abs(actual[i][0] - expected[i][0]), `dot ${i} x`).toBeLessThanOrEqual(EPS);
    expect(Math.abs(actual[i][1] - expected[i][1]), `dot ${i} y`).toBeLessThanOrEqual(EPS);
  }
}

/** Distance from p to the segment a-b. */
function toSegment(p: [number, number], ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / l2));
  return Math.hypot(p[0] - ax - dx * t, p[1] - ay - dy * t);
}

describe('layoutDots', () => {
  it('spaces dots evenly on a straight line, from its first point', () => {
    // 0 to 100 along x in uneven segments: the spacing is by path length, not by point.
    const got = run(line(0, 0, 3, 0, 40, 0, 41, 0, 100, 0), 10);
    expectDots(
      got,
      Array.from({ length: 11 }, (_, i): [number, number] => [10 * i, 0]),
    );
  });

  it('keeps the spacing on a diagonal and leaves the last part short of a dot', () => {
    // A 3-4-5 line 25 u long, at spacing 10: dots at 0, 10 and 20 u along it.
    const got = run(line(1, 2, 16, 22), 10);
    expectDots(got, [
      [1, 2],
      [7, 10],
      [13, 18],
    ]);
  });

  it('measures the spacing along the path round a corner', () => {
    // 6 u along x, then 6 u along y: the dot at 10 u is 4 u up the second leg.
    const got = run(line(0, 0, 6, 0, 6, 6), 5);
    expectDots(got, [
      [0, 0],
      [5, 0],
      [6, 4],
    ]);
  });

  it('carries the spacing over several segments shorter than it', () => {
    // Points every 3 u, spacing 10: most segments hold no dot, and what each leaves over adds
    // up. A line sampled finely and drawn zoomed out looks like this.
    const xy: number[] = [];
    for (let x = 0; x <= 60; x += 3) xy.push(x, 0);
    const got = run(line(...xy), 10);
    expectDots(
      got,
      Array.from({ length: 7 }, (_, i): [number, number] => [10 * i, 0]),
    );
  });

  it('copes with repeated points', () => {
    const got = run(line(0, 0, 0, 0, 5, 0, 5, 0, 10, 0), 5);
    expectDots(got, [
      [0, 0],
      [5, 0],
      [10, 0],
    ]);
  });

  it('starts a new run at a break and never joins across it', () => {
    // Points 0 to 2 run along y = 0, then a jump to x = 500, where points 3 to 5 run along y = 50.
    const pts = line(0, 0, 7, 0, 14, 0, 500, 50, 507, 50, 514, 50);
    const got = run(pts, 5, breaksOf(3));
    expectDots(got, [
      [0, 0],
      [5, 0],
      [10, 0],
      [500, 50],
      [505, 50],
      [510, 50],
    ]);
    // Every dot lies on a drawn segment of its run, and none on the jump from point 2 to 3.
    for (const d of got) {
      const before = toSegment(d, 0, 0, 14, 0);
      const after = toSegment(d, 500, 50, 514, 50);
      expect(Math.min(before, after)).toBeLessThanOrEqual(EPS);
    }
    // Without the break, dots land on the jump itself.
    const joined = run(pts, 5);
    expect(joined.some((d) => toSegment(d, 14, 0, 500, 50) <= EPS && d[0] > 14 && d[0] < 500)).toBe(
      true,
    );
  });

  it('restarts the spacing at a break, wherever the last run left off', () => {
    // The first run is 12 u: without the restart the second run's first dot would come 3 u in.
    const got = run(line(0, 0, 12, 0, 100, 0, 112, 0), 5, breaksOf(2));
    expectDots(got, [
      [0, 0],
      [5, 0],
      [10, 0],
      [100, 0],
      [105, 0],
      [110, 0],
    ]);
  });

  it('takes breaks in any order, and ignores a break of 0 or past the line', () => {
    const pts = line(0, 0, 10, 0, 50, 0, 60, 0, 90, 0, 100, 0);
    const want = run(pts, 10, breaksOf(2, 4));
    expect(run(pts, 10, breaksOf(4, 2))).toEqual(want);
    expect(run(pts, 10, breaksOf(0, 4, 2, 6, 9))).toEqual(want);
    expect(run(pts, 10, breaksOf(2, 2, 4))).toEqual(want);
    expectDots(want, [
      [0, 0],
      [10, 0],
      [50, 0],
      [60, 0],
      [90, 0],
      [100, 0],
    ]);
  });

  it('reads only breakCount breaks and count points', () => {
    const pts = line(0, 0, 10, 0, 50, 0, 60, 0);
    const out = new Float64Array(40);
    // The break at 2 is past breakCount 0, so the line is one run.
    const n = layoutDots(pts, 4, breaksOf(2), 0, 10, out, 20);
    expect(n).toBe(7);
    // Only the first two points: 0 and 10.
    expect(layoutDots(pts, 2, breaksOf(), 0, 10, out, 20)).toBe(2);
    // A count past the buffer is clamped to the points it holds.
    expect(layoutDots(pts, 99, breaksOf(), 0, 10, out, 20)).toBe(7);
    // As is a breakCount past its buffer.
    expect(layoutDots(pts, 4, breaksOf(2), 9, 10, out, 20)).toBe(4);
  });

  it('stops at maxDots', () => {
    const pts = line(0, 0, 1000, 0);
    const full = run(pts, 1, breaksOf(), 2000);
    expect(full.length).toBe(1001);
    for (const cap of [1, 2, 17, 400]) {
      const out = new Float64Array(2 * cap + 6).fill(-1);
      const n = layoutDots(pts, 2, breaksOf(), 0, 1, out, cap);
      expect(n).toBe(cap);
      expect(dots(out, n)).toEqual(full.slice(0, cap));
      // Nothing is written past the cap.
      expect(Array.from(out.subarray(2 * cap))).toEqual([-1, -1, -1, -1, -1, -1]);
    }
    // The cap holds across runs too: the first dot of a new run counts.
    const twoRuns = line(0, 0, 4, 0, 100, 0, 104, 0);
    const out = new Float64Array(4);
    expect(layoutDots(twoRuns, 4, breaksOf(2), 1, 5, out, 2)).toBe(2);
    expect(Array.from(out)).toEqual([0, 0, 100, 0]);
  });

  it('writes nothing for an empty input', () => {
    const out = new Float64Array(8).fill(-1);
    expect(layoutDots(new Float64Array(0), 0, breaksOf(), 0, 5, out, 4)).toBe(0);
    expect(layoutDots(line(1, 2, 3, 4), 0, breaksOf(), 0, 5, out, 4)).toBe(0);
    expect(layoutDots(line(1, 2, 3, 4), -3, breaksOf(), 0, 5, out, 4)).toBe(0);
    expect(layoutDots(line(1, 2, 3, 4), NaN, breaksOf(), 0, 5, out, 4)).toBe(0);
    expect(layoutDots(line(1, 2, 3, 4), 2, breaksOf(), 0, 5, out, 0)).toBe(0);
    expect(Array.from(out)).toEqual([-1, -1, -1, -1, -1, -1, -1, -1]);
  });

  it('puts one dot on a line of one point', () => {
    expect(run(line(7, -3), 5)).toEqual([[7, -3]]);
  });

  it('writes nothing for a spacing that is not finite and positive', () => {
    const out = new Float64Array(8).fill(-1);
    for (const s of [0, -1, NaN, Infinity, -Infinity]) {
      expect(layoutDots(line(0, 0, 10, 0), 2, breaksOf(), 0, s, out, 4), String(s)).toBe(0);
    }
    expect(Array.from(out)).toEqual([-1, -1, -1, -1, -1, -1, -1, -1]);
  });

  it('refuses a maxDots that is not a whole number, or that out has no room for', () => {
    const pts = line(0, 0, 10, 0);
    for (const m of [-1, 1.5, NaN, Infinity]) {
      expect(() => layoutDots(pts, 2, breaksOf(), 0, 1, new Float64Array(8), m)).toThrow(
        RangeError,
      );
    }
    expect(() => layoutDots(pts, 2, breaksOf(), 0, 1, new Float64Array(7), 4)).toThrow(RangeError);
  });
});
