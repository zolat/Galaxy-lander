import { describe, expect, it } from 'vitest';
import { THEME } from '../../src/render/theme';
import {
  atmosphereAlpha,
  flashAt,
  minScale,
  passageSeconds,
  type WarpFlash,
} from '../../src/render/viewMaths';

/*
 * The pure numbers the views of stars, black holes, atmospheres and gates share (lifted from
 * Planet Golf): the atmosphere's alpha rule, the passage flash at a time, and the scale floor of
 * the black hole and the gates.
 *
 * The views that read these come with the galaxy, and their display numbers with them. Until
 * then the tests use Planet Golf's numbers, written out here.
 */
const RENDER = {
  atmoAlpha: 0.24,
  warpFlashSeconds: 0.5,
  warpFlashGrowFrac: 2.5,
  holeMinPx: 16,
  gateMinPx: 11,
} as const;

describe('atmosphereAlpha', () => {
  it('puts the glow at alphaAtSurface where the linear falloff meets the planet', () => {
    for (const [R, top] of [
      [100, 160],
      [120, 300],
      [40, 400],
    ]) {
      const a = atmosphereAlpha(R, top, RENDER.atmoAlpha);
      // The texture holds 1 - r / top at radius r, and the sprite's alpha multiplies it.
      expect(a * (1 - R / top)).toBeCloseTo(RENDER.atmoAlpha, 12);
      expect(a).toBeGreaterThan(RENDER.atmoAlpha);
      expect(a).toBeLessThanOrEqual(1);
    }
  });

  it('is min(1, a / (1 - R / top)): capped at 1 for a thin atmosphere', () => {
    expect(atmosphereAlpha(100, 200, 0.24)).toBeCloseTo(0.48, 12);
    expect(atmosphereAlpha(100, 110, 0.24)).toBe(1);
    expect(atmosphereAlpha(100, 100, 0.24)).toBe(1);
  });
});

describe('flashAt', () => {
  const cfg = { warpFlashSeconds: 0.5, warpFlashGrowFrac: 2.5 };

  it('is off before the passage and from warpFlashSeconds on', () => {
    for (const s of [-1, -1e-9, 0.5, 0.75, 100, Number.NaN]) {
      expect(flashAt(s, cfg)).toEqual({ on: false, scale: 1, alpha: 0 });
    }
  });

  it('grows from the gate radius to warpFlashGrowFrac times it as its alpha falls to 0', () => {
    expect(flashAt(0, cfg)).toEqual({ on: true, scale: 1, alpha: 1 });
    const mid = flashAt(0.25, cfg);
    expect(mid.on).toBe(true);
    expect(mid.scale).toBeCloseTo(1.75, 12);
    expect(mid.alpha).toBeCloseTo(0.5, 12);
    const late = flashAt(0.5 - 1e-9, cfg);
    expect(late.scale).toBeCloseTo(2.5, 6);
    expect(late.alpha).toBeCloseTo(0, 6);
    let last = flashAt(0, cfg);
    for (let s = 0.01; s < 0.5; s += 0.01) {
      const f = flashAt(s, cfg);
      expect(f.scale).toBeGreaterThan(last.scale);
      expect(f.alpha).toBeLessThan(last.alpha);
      last = f;
    }
  });

  it('writes and returns out when given one, so the frame path allocates nothing', () => {
    const out: WarpFlash = { on: false, scale: 1, alpha: 0 };
    expect(flashAt(0.1, RENDER, out)).toBe(out);
    expect(out.on).toBe(true);
    expect(flashAt(RENDER.warpFlashSeconds, RENDER, out)).toBe(out);
    expect(out).toEqual({ on: false, scale: 1, alpha: 0 });
  });
});

describe('passageSeconds', () => {
  const h = 1 / 120;

  it('counts the seconds since the passage tick, fractional ticks included', () => {
    expect(passageSeconds(130, 70, h)).toBeCloseTo(0.5, 12);
    expect(passageSeconds(70, 70, h)).toBe(0);
    expect(passageSeconds(70.5, 70, h)).toBeCloseTo(0.5 / 120, 12);
    expect(passageSeconds(69.5, 70, h)).toBeLessThan(0);
    // A passage on the first tick is still a passage.
    expect(flashAt(passageSeconds(1, 0, h), RENDER).on).toBe(true);
  });

  it('gives no flash while the game has had no passage (Game.warp starts at tick -1)', () => {
    for (const tick of [0, 0.5, 1, 30, 59, 60, 1000]) {
      expect(flashAt(passageSeconds(tick, -1, h), RENDER).on).toBe(false);
    }
  });
});

describe('minScale', () => {
  it('is 1 while the thing is at least minPx across on screen', () => {
    // A black hole of R 30 at 0.5 px per u is 30 px across, over holeMinPx (16).
    expect(minScale(RENDER.holeMinPx, 2 * 30, 0.5)).toBe(1);
    expect(minScale(16, 16, 1)).toBe(1);
  });

  it('grows it to exactly minPx when it would be drawn smaller', () => {
    // R 30 at 0.1 px per u is 6 px across: scaled to 16 px.
    const s = minScale(RENDER.holeMinPx, 2 * 30, 0.1);
    expect(s * 2 * 30 * 0.1).toBeCloseTo(RENDER.holeMinPx, 12);
    expect(minScale(RENDER.gateMinPx, 10, 0.2) * 10 * 0.2).toBeCloseTo(RENDER.gateMinPx, 12);
  });
});

describe('THEME', () => {
  it('gains the atmosphere and corona colours', () => {
    expect(THEME.atmo).toBe(0x9fd8ff);
    expect(THEME.corona).toBe(0xffb347);
  });
});
