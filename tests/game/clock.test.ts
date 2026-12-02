import { describe, expect, it } from 'vitest';
import { PHYSICS_STEP_SECONDS } from '../../src/core/config';
import { LOOP } from '../../src/core/feel';
import { createRng, nextFloat } from '../../src/core/rng';
import {
  createFrameClock,
  frameAlpha,
  frameTicks,
  resetClock,
  secondsToTicks,
} from '../../src/game/clock';
import type { FrameClock } from '../../src/game/clock';

const H = PHYSICS_STEP_SECONDS;
const STEP_MS = H * 1000;

function gameClock(): FrameClock {
  return createFrameClock(H, LOOP.maxSteps, LOOP.maxFrameSeconds);
}

/** A clock already started at t = 1000 ms. */
function started(c: FrameClock = gameClock()): FrameClock {
  expect(frameTicks(c, 1000)).toBe(0);
  return c;
}

describe('createFrameClock', () => {
  it('takes its numbers in ms and starts idle', () => {
    const c = gameClock();
    expect(c.stepMs).toBe(STEP_MS);
    expect(c.maxSteps).toBe(LOOP.maxSteps);
    expect(c.maxFrameMs).toBe(LOOP.maxFrameSeconds * 1000);
    expect(c.started).toBe(false);
    expect(c.acc).toBe(0);
    expect(c.dropped).toBe(0);
  });

  it('refuses a step, a step cap or a frame cap that could not run', () => {
    expect(() => createFrameClock(0, 8, 0.25)).toThrow(RangeError);
    expect(() => createFrameClock(Number.NaN, 8, 0.25)).toThrow(RangeError);
    expect(() => createFrameClock(H, 0, 0.25)).toThrow(RangeError);
    expect(() => createFrameClock(H, 2.5, 0.25)).toThrow(RangeError);
    expect(() => createFrameClock(H, 8, 0)).toThrow(RangeError);
    expect(() => createFrameClock(H, 8, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe('frameTicks', () => {
  it('returns 0 on the first call and starts the clock there', () => {
    const c = gameClock();
    expect(frameTicks(c, 5000)).toBe(0);
    expect(c.started).toBe(true);
    expect(c.last).toBe(5000);
    expect(c.acc).toBe(0);
  });

  it('gives one tick for 8.34 ms', () => {
    const c = started();
    expect(frameTicks(c, 1008.34)).toBe(1);
    expect(c.acc).toBeCloseTo(8.34 - STEP_MS, 9);
  });

  it('gives one tick for a frame exactly one step long', () => {
    const c = started();
    expect(frameTicks(c, 1000 + STEP_MS)).toBe(1);
    // 1000 + STEP_MS - 1000 is not STEP_MS to the last bit, so only the tick count is exact.
    expect(c.acc).toBeCloseTo(0, 9);
    // From 0 the gap is STEP_MS exactly, and nothing is left over.
    const z = gameClock();
    frameTicks(z, 0);
    expect(frameTicks(z, STEP_MS)).toBe(1);
    expect(z.acc).toBe(0);
  });

  it('caps 100 ms at maxSteps and drops the backlog', () => {
    const c = started();
    expect(frameTicks(c, 1100)).toBe(8);
    expect(c.acc).toBe(0);
    expect(c.dropped).toBe(1);
  });

  it('counts a 10 s gap as 0.25 s', () => {
    // A cap high enough to see the whole count: 0.25 s is 30 ticks.
    const c = started(createFrameClock(H, 1000, LOOP.maxFrameSeconds));
    expect(frameTicks(c, 11000)).toBe(30);
    expect(c.acc).toBe(0);
    expect(c.dropped).toBe(0);
    // With the game's cap the same gap runs maxSteps and drops the rest.
    const g = started();
    expect(frameTicks(g, 11000)).toBe(LOOP.maxSteps);
    expect(g.dropped).toBe(1);
  });

  it('counts a negative gap as 0', () => {
    const c = started();
    expect(frameTicks(c, 1005)).toBe(0);
    const acc = c.acc;
    expect(frameTicks(c, 990)).toBe(0);
    expect(c.acc).toBe(acc);
    expect(c.last).toBe(990);
  });

  it('counts a non-finite timestamp as no time and keeps the clock usable', () => {
    const c = started();
    expect(frameTicks(c, Number.NaN)).toBe(0);
    expect(frameTicks(c, Number.POSITIVE_INFINITY)).toBe(0);
    expect(c.last).toBe(1000);
    expect(c.acc).toBe(0);
    expect(frameTicks(c, 1008.34)).toBe(1);
    // Nor can a bad first timestamp start the clock at NaN.
    const fresh = gameClock();
    expect(frameTicks(fresh, Number.NaN)).toBe(0);
    expect(fresh.started).toBe(false);
    expect(frameTicks(fresh, 2000)).toBe(0);
    expect(frameTicks(fresh, 2000 + STEP_MS)).toBe(1);
  });

  it('runs a frame of exactly maxSteps steps in full, without dropping', () => {
    const c = gameClock();
    frameTicks(c, 0);
    expect(frameTicks(c, LOOP.maxSteps * STEP_MS)).toBe(LOOP.maxSteps);
    expect(c.dropped).toBe(0);
    expect(c.acc).toBeCloseTo(0, 9);
  });

  it('never returns more than maxSteps or a negative count', () => {
    const c = started();
    const rng = createRng(7);
    let t = 1000;
    for (let i = 0; i < 2000; i += 1) {
      t += nextFloat(rng) * 400 - 50;
      const n = frameTicks(c, t);
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(LOOP.maxSteps);
      expect(c.acc).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('frameAlpha', () => {
  it('is 0 before the clock starts', () => {
    expect(frameAlpha(gameClock())).toBe(0);
  });

  it('stays in [0, 1) over frames of every length', () => {
    const c = started();
    const rng = createRng(11);
    let t = 1000;
    for (let i = 0; i < 2000; i += 1) {
      t += nextFloat(rng) * 30;
      frameTicks(c, t);
      const a = frameAlpha(c);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(1);
    }
  });

  it('is the fraction of a step left in the accumulator', () => {
    const c = started();
    frameTicks(c, 1000 + STEP_MS * 1.5);
    expect(frameAlpha(c)).toBeCloseTo(0.5, 9);
  });

  it('stays under 1 when the accumulator is a hair short of a step', () => {
    const c = gameClock();
    c.acc = STEP_MS * (1 - 1e-12);
    expect(frameAlpha(c)).toBeLessThan(1);
  });

  it('is capped at 0.999999, the ALPHA_MAX of D.1', () => {
    const c = gameClock();
    c.acc = STEP_MS * 0.9999995;
    expect(frameAlpha(c)).toBe(0.999999);
    c.acc = STEP_MS * 3;
    expect(frameAlpha(c)).toBe(0.999999);
  });
});

describe('resetClock', () => {
  it('starts the clock with an empty accumulator', () => {
    const c = gameClock();
    resetClock(c, 2000);
    expect(c.started).toBe(true);
    expect(c.last).toBe(2000);
    expect(c.acc).toBe(0);
  });

  it('gives no burst after a long pause', () => {
    const c = started();
    frameTicks(c, 1004);
    resetClock(c, 60000);
    expect(c.acc).toBe(0);
    expect(frameTicks(c, 60008.34)).toBe(1);
    expect(c.dropped).toBe(0);
  });

  it('turns a frame timestamp from before the reset into no time', () => {
    const c = started();
    resetClock(c, 5000);
    expect(frameTicks(c, 4990)).toBe(0);
    expect(c.acc).toBe(0);
  });
});

describe('frame rates', () => {
  const rates = [60, 90, 120, 144];

  for (const hz of rates) {
    it(`runs the right total over 1,000 frames at ${hz} Hz with 0.6 ms of jitter`, () => {
      const c = gameClock();
      const rng = createRng(hz);
      const period = 1000 / hz;
      const t0 = 3000;
      frameTicks(c, t0);
      let total = 0;
      let last = t0;
      for (let k = 1; k <= 1000; k += 1) {
        // Each timestamp is off its ideal time by up to 0.6 ms either way; the errors do not add up.
        last = t0 + k * period + (nextFloat(rng) * 2 - 1) * 0.6;
        total += frameTicks(c, last);
      }
      const expected = (last - t0) / STEP_MS;
      expect(Math.abs(total - expected)).toBeLessThanOrEqual(1);
      expect(c.dropped).toBe(0);
    });
  }

  it('gives the tick patterns of D.1 with exact timestamps', () => {
    const pattern = (hz: number, frames: number): number[] => {
      const c = gameClock();
      frameTicks(c, 0);
      const out: number[] = [];
      for (let k = 1; k <= frames; k += 1) out.push(frameTicks(c, (k * 1000) / hz));
      return out;
    };
    expect(pattern(120, 6)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(pattern(60, 6)).toEqual([2, 2, 2, 2, 2, 2]);
    expect(pattern(90, 6)).toEqual([1, 1, 2, 1, 1, 2]);
    expect(pattern(144, 6)).toEqual([0, 1, 1, 1, 1, 1]);
  });
});

describe('secondsToTicks', () => {
  it('rounds to whole ticks', () => {
    expect(secondsToTicks(1, H)).toBe(120);
    expect(secondsToTicks(1.15, H)).toBe(138);
    expect(secondsToTicks(1.5, H)).toBe(180);
    expect(secondsToTicks(0.004, H)).toBe(1);
    expect(secondsToTicks(0.013, H)).toBe(2);
  });

  it('never gives fewer than one tick', () => {
    expect(secondsToTicks(0, H)).toBe(1);
    expect(secondsToTicks(0.001, H)).toBe(1);
    expect(secondsToTicks(-3, H)).toBe(1);
  });
});
