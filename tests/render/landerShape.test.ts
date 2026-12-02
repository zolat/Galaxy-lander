import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../src/core/config';
import { RENDER } from '../../src/core/feel';
import { createLander, landerParts } from '../../src/core/lander';
import { DEG } from '../../src/core/maths';
import {
  drawnParts,
  flameLength,
  landerDrawing,
  landerRotation,
} from '../../src/render/landerShape';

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
});

/** Each x, y pair of a flat list. */
function pairs(points: readonly number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < points.length; i += 2) out.push([points[i], points[i + 1]]);
  return out;
}

describe('the drawing against the collision discs', () => {
  const t = DEFAULT_TUNING;
  const d = landerDrawing(t);
  const EPS = 1e-9;
  const inHull = ([x, y]: [number, number]): boolean => Math.hypot(x, y) <= t.hullR + EPS;
  const inFoot = (side: number, [x, y]: [number, number]): boolean =>
    Math.hypot(x - side * t.footX, y - t.footY) <= t.footR + EPS;

  it.each([
    ['stage', d.stage],
    ['cabin', d.cabin],
    ['window', d.window],
    ['bell', d.bell],
  ] as const)('draws the %s inside the hull disc', (_name, polygon) => {
    for (const p of pairs(polygon)) expect(inHull(p), `${p}`).toBe(true);
  });

  it('draws each foot pad inside its disc, its underside touching the disc bottom', () => {
    const [left, right] = d.pads;
    for (const p of pairs(left)) expect(inFoot(-1, p), `${p}`).toBe(true);
    for (const p of pairs(right)) expect(inFoot(1, p), `${p}`).toBe(true);
    const bottom = t.footY + t.footR;
    for (const pad of d.pads) {
      expect(Math.max(...pairs(pad).map(([, y]) => y))).toBeCloseTo(bottom, 9);
    }
    // A pad, not a sliver: wider than the foot's radius.
    const xs = pairs(right).map(([x]) => x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(t.footR);
  });

  it('crosses the space between the discs with thin struts only, hull to feet', () => {
    expect(d.struts.length).toBe(4);
    for (const s of d.struts) {
      expect(s.width).toBeLessThanOrEqual(t.footR / 2);
      expect(inHull([s.x0, s.y0]), 'a strut starts on the hull').toBe(true);
      const side = Math.sign(s.x1);
      // A main strut ends on its pad; a brace ends on its main strut, which is no solid part.
      const onFoot = inFoot(side, [s.x1, s.y1]);
      const onStrut = d.struts.some((m) => {
        if (m === s || Math.sign(m.x1) !== side) return false;
        const cross = (m.x1 - m.x0) * (s.y1 - m.y0) - (m.y1 - m.y0) * (s.x1 - m.x0);
        return Math.abs(cross) < 1e-6;
      });
      expect(onFoot || onStrut).toBe(true);
    }
  });

  it('shows the bell below the stage, clear of the ground, with the flame at its mouth', () => {
    const stageBottom = Math.max(...pairs(d.stage).map(([, y]) => y));
    expect(d.mouthY).toBeGreaterThan(stageBottom);
    expect(d.mouthY).toBe(Math.max(...pairs(d.bell).map(([, y]) => y)));
    expect(d.mouthY).toBeLessThan(t.footY + t.footR);
  });

  it('keeps the window off the middle, so the cabin is no eye', () => {
    const xs = pairs(d.window).map(([x]) => x);
    expect(Math.max(...xs)).toBeLessThan(0);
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
