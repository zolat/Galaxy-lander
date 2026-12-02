import { describe, expect, it } from 'vitest';
import { angleDiff, compassToRad, radToCompass, wrapTau } from '../../src/core/angles';
import { DEG, PI, TAU } from '../../src/core/maths';
import { createRng, nextFloat } from '../../src/core/rng';

/** Distance between two angles the short way round a circle of `turn`. */
const circular = (a: number, b: number, turn: number): number => {
  const d = Math.abs(a - b) % turn;
  return Math.min(d, turn - d);
};

/** Angles a caller could plausibly hand over: in range, negative, and many turns away. */
const sampleAngles = (count: number, span: number): number[] => {
  const rng = createRng(2024);
  const angles: number[] = [];
  for (let i = 0; i < count; i++) angles.push((nextFloat(rng) * 2 - 1) * span);
  return angles;
};

describe('core angles', () => {
  describe('compassToRad', () => {
    it('puts compass 0 straight up and turns clockwise on screen', () => {
      // Canvas orientation: +x right, +y down.
      const directions = [
        [0, 0, -1],
        [90, 1, 0],
        [180, 0, 1],
        [270, -1, 0],
      ] as const;
      for (const [deg, x, y] of directions) {
        const rad = compassToRad(deg);
        expect(Math.cos(rad)).toBeCloseTo(x, 15);
        expect(Math.sin(rad)).toBeCloseTo(y, 15);
      }
    });

    it('is (deg - 90) * DEG exactly', () => {
      for (const deg of [0, 48, 90, 305, 359.5, -30, 720]) {
        expect(compassToRad(deg)).toBe((deg - 90) * DEG);
      }
      expect(compassToRad(90)).toBe(0);
    });
  });

  describe('radToCompass', () => {
    it('undoes compassToRad', () => {
      for (let deg = 0; deg < 360; deg += 0.5) {
        const back = radToCompass(compassToRad(deg));
        expect(circular(back, deg, 360)).toBeLessThan(1e-12);
      }
    });

    it('is undone by compassToRad, up to whole turns', () => {
      for (const rad of sampleAngles(2000, 50)) {
        expect(circular(compassToRad(radToCompass(rad)), rad, TAU)).toBeLessThan(1e-12);
      }
    });

    it('stays in 0 <= result < 360', () => {
      const awkward = [0, -0, PI / 2, -PI / 2, PI, -PI, TAU, -TAU, 1e-20, -1e-20, 1e9, -1e9];
      for (const rad of [...awkward, ...sampleAngles(5000, 1e4)]) {
        const deg = radToCompass(rad);
        expect(deg).toBeGreaterThanOrEqual(0);
        expect(deg).toBeLessThan(360);
      }
    });

    it('wraps to 0 where adding a turn would round up to 360', () => {
      // One rounding step anticlockwise of straight up. The remainder is so small a negative
      // number that adding a turn to it gives exactly 360, which is out of range.
      const justShortOfUp = -PI / 2 - Number.EPSILON;
      expect(justShortOfUp).toBeLessThan(-PI / 2);
      expect(((justShortOfUp / DEG + 90) % 360) + 360).toBe(360);
      expect(radToCompass(justShortOfUp)).toBe(0);
    });

    it('reads the four screen directions as round numbers', () => {
      expect(radToCompass(0)).toBe(90);
      expect(radToCompass(PI / 2)).toBe(180);
      expect(radToCompass(PI)).toBe(270);
      expect(radToCompass(-PI / 2)).toBe(0);
    });
  });

  describe('wrapTau', () => {
    it('stays in 0 <= result < TAU', () => {
      const awkward = [0, -0, TAU, -TAU, 3 * TAU, -3 * TAU, 1e-20, -1e-20, -1e-300, 1e9, -1e9];
      for (const a of [...awkward, ...sampleAngles(5000, 1e4)]) {
        const wrapped = wrapTau(a);
        expect(wrapped).toBeGreaterThanOrEqual(0);
        expect(wrapped).toBeLessThan(TAU);
      }
    });

    it('moves an angle by whole turns only', () => {
      for (const a of sampleAngles(2000, 100)) {
        expect(circular(wrapTau(a), a, TAU)).toBeLessThan(1e-12);
      }
      expect(wrapTau(-PI / 2)).toBeCloseTo(1.5 * PI, 15);
      expect(wrapTau(TAU + 1)).toBeCloseTo(1, 15);
    });

    it('returns an angle already in range unchanged, bit for bit', () => {
      const rng = createRng(7);
      for (let i = 0; i < 2000; i++) {
        const a = nextFloat(rng) * TAU;
        expect(wrapTau(a)).toBe(a);
      }
      expect(wrapTau(1e-300)).toBe(1e-300);
    });

    it('returns +0, never -0, for a whole number of turns', () => {
      for (const a of [0, -0, TAU, -TAU, 2 * TAU, -2 * TAU]) {
        expect(Object.is(wrapTau(a), 0)).toBe(true);
      }
    });

    it('does not hide a NaN', () => {
      expect(wrapTau(Number.NaN)).toBeNaN();
      expect(radToCompass(Number.NaN)).toBeNaN();
    });
  });

  describe('angleDiff', () => {
    it('stays in -PI <= result <= PI', () => {
      const angles = sampleAngles(400, 60);
      for (const a of angles) {
        for (const b of [0, PI, -PI, TAU, 1, -1, a + PI, a - PI, angles[0] ?? 0]) {
          const d = angleDiff(a, b);
          expect(d).toBeGreaterThanOrEqual(-PI);
          expect(d).toBeLessThanOrEqual(PI);
        }
      }
    });

    it('differs from a - b by whole turns only', () => {
      const angles = sampleAngles(300, 60);
      angles.forEach((a, i) => {
        const b = angles[(i + 7) % angles.length] ?? 0;
        expect(circular(angleDiff(a, b), a - b, TAU)).toBeLessThan(1e-12);
      });
    });

    it('is positive when a is clockwise of b, taking the short way round', () => {
      expect(angleDiff(0.1, TAU - 0.1)).toBeCloseTo(0.2, 12);
      expect(angleDiff(TAU - 0.1, 0.1)).toBeCloseTo(-0.2, 12);
      expect(angleDiff(3, -3)).toBeCloseTo(6 - TAU, 12);
      expect(angleDiff(1, 0.25)).toBe(0.75);
      expect(angleDiff(compassToRad(10), compassToRad(350))).toBeCloseTo(20 * DEG, 12);
    });

    it('is zero for equal angles and antisymmetric', () => {
      for (const a of sampleAngles(200, 60)) {
        expect(angleDiff(a, a)).toBe(0);
        expect(angleDiff(a, 1)).toBe(-angleDiff(1, a));
      }
    });
  });
});
