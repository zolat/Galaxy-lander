import { describe, expect, it } from 'vitest';
import * as maths from '../../src/core/maths';
import { clamp, DEG, lerp, PI, smoothstep, TAU } from '../../src/core/maths';

describe('core maths', () => {
  it('names the circle constants', () => {
    expect(PI).toBe(Math.PI);
    expect(TAU).toBe(2 * Math.PI);
    expect(DEG).toBe(Math.PI / 180);
    expect(180 * DEG).toBeCloseTo(PI, 15);
  });

  it.each(['sin', 'cos', 'exp', 'atan2', 'pow'] as const)(
    'exports %s as the built-in itself, not a wrapper',
    (name) => {
      // The hot path may call a built-in with floats, but not a function written in this repo.
      expect(maths[name]).toBe(Math[name]);
    },
  );

  it('wraps no Math function under its own name', () => {
    // Covers an alias added later: anything named after a Math function must be that function.
    const builtIns: Record<string, unknown> = Object.fromEntries(
      Object.getOwnPropertyNames(Math).map((name) => [name, Reflect.get(Math, name)]),
    );
    const aliases = Object.entries(maths).filter(([name]) => name in builtIns);
    expect(aliases.map(([name]) => name)).toEqual(
      expect.arrayContaining(['PI', 'sin', 'cos', 'exp', 'atan2', 'pow']),
    );
    for (const [name, value] of aliases) expect(value, name).toBe(builtIns[name]);
  });

  it('clamps to a range', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
    expect(clamp(0, 0, 10)).toBe(0);
    expect(clamp(10, 0, 10)).toBe(10);
    expect(clamp(-Infinity, -2, 2)).toBe(-2);
    expect(clamp(Infinity, -2, 2)).toBe(2);
  });

  it('interpolates linearly, and beyond the ends', () => {
    expect(lerp(2, 6, 0)).toBe(2);
    expect(lerp(2, 6, 1)).toBe(6);
    expect(lerp(2, 6, 0.25)).toBe(3);
    expect(lerp(2, 6, 1.5)).toBe(8);
    expect(lerp(6, 2, 0.5)).toBe(4);
  });

  it('eases with a cubic that is flat at both ends', () => {
    expect(smoothstep(0)).toBe(0);
    expect(smoothstep(1)).toBe(1);
    expect(smoothstep(0.5)).toBe(0.5);
    expect(smoothstep(0.25)).toBe(0.15625);

    // Flat at the ends: a small step in from either end moves the result far less.
    expect(smoothstep(1e-4)).toBeLessThan(1e-7);
    expect(1 - smoothstep(1 - 1e-4)).toBeLessThan(1e-7);

    // Rising all the way, and symmetric about the middle.
    for (let i = 0; i < 100; i++) {
      const t = i / 100;
      expect(smoothstep(t + 0.01)).toBeGreaterThan(smoothstep(t));
      expect(smoothstep(t) + smoothstep(1 - t)).toBeCloseTo(1, 14);
    }
  });
});
