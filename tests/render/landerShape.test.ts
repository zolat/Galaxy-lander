import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../src/core/config';
import { RENDER } from '../../src/core/feel';
import { createLander, landerParts } from '../../src/core/lander';
import { DEG } from '../../src/core/maths';
import { drawnParts, flameLength, landerRotation } from '../../src/render/landerShape';

/*
 * What looks like touching is touching: the drawn hull and feet are the core's three discs, at
 * every heading, with the left foot on the left.
 */

describe('the drawn lander', () => {
  it('puts its three discs where the core has them, at every heading', () => {
    const lander = createLander();
    const core = new Float64Array(6);
    const drawn = new Float64Array(6);
    for (let deg = -360; deg <= 360; deg += 7.5) {
      lander.x = 123.25;
      lander.y = -48.5;
      lander.heading = deg * DEG;
      landerParts(lander, DEFAULT_TUNING, core);
      drawnParts(lander.x, lander.y, lander.heading, DEFAULT_TUNING, drawn);
      for (let i = 0; i < 6; i += 1) {
        expect(Math.abs(drawn[i] - core[i]), `part ${i} at ${deg} degrees`).toBeLessThan(1e-9);
      }
    }
  });

  it('draws upright at a heading of screen up, feet below the hull', () => {
    const out = new Float64Array(6);
    drawnParts(0, 0, -90 * DEG, DEFAULT_TUNING, out);
    expect(Math.abs(landerRotation(-90 * DEG))).toBeLessThan(1e-12);
    // +y is down: the feet sit footY below the centre, the left one to the left.
    expect(out[3]).toBeCloseTo(DEFAULT_TUNING.footY, 9);
    expect(out[5]).toBeCloseTo(DEFAULT_TUNING.footY, 9);
    expect(out[2]).toBeCloseTo(-DEFAULT_TUNING.footX, 9);
    expect(out[4]).toBeCloseTo(DEFAULT_TUNING.footX, 9);
  });

  it('keeps the bell above the feet, so a bell drawn touching flat ground is never shown', () => {
    expect(RENDER.bellBottomU).toBeLessThan(DEFAULT_TUNING.footY + DEFAULT_TUNING.footR);
    expect(RENDER.bellBottomHalfU).toBeLessThan(DEFAULT_TUNING.footX - DEFAULT_TUNING.footR);
  });
});

describe('the flame', () => {
  it('is as long as the throttle, with a flicker that repeats by tick', () => {
    expect(flameLength(0, 10)).toBe(0);
    const full = flameLength(8, 10);
    expect(full).toBeGreaterThan(RENDER.flameU * (1 - RENDER.flameFlicker) - 1e-9);
    expect(full).toBeLessThanOrEqual(RENDER.flameU);
    expect(flameLength(4, 10)).toBeCloseTo(full / 2, 12);
    expect(flameLength(8, 10)).toBe(full);
    // A fractional tick between two draws the flicker of the tick it is in.
    expect(flameLength(8, 10.6)).toBe(full);
    const lengths = new Set<number>();
    for (let tick = 0; tick < 20; tick += 1) lengths.add(flameLength(8, tick));
    expect(lengths.size).toBeGreaterThan(10);
  });
});
