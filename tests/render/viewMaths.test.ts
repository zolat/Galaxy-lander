import { describe, expect, it } from 'vitest';
import { fitBox } from '../../src/render/viewMaths';

describe('fitBox', () => {
  const box = { x0: -100, y0: -50, x1: 300, y1: 150 };

  it('fits the box inside the screen less the padding, centred', () => {
    // 400 by 200 u on 840 by 840 px with 20 px each side: the width binds at 2 px per u.
    const fit = fitBox(box, 840, 840, 20);
    expect(fit.zoom).toBe(2);
    // The box's centre, (100, 50), lands on the screen's centre.
    expect(fit.x + 100 * fit.zoom).toBe(420);
    expect(fit.y + 50 * fit.zoom).toBe(420);
    // Its left edge is 20 px in; its top is further in, as the height does not bind.
    expect(fit.x - 100 * fit.zoom).toBe(20);
    expect(fit.y - 50 * fit.zoom).toBeGreaterThan(20);
  });

  it('lets the height bind on a wide screen', () => {
    const fit = fitBox(box, 2000, 440, 20);
    expect(fit.zoom).toBe(2);
    expect(fit.y - 50 * fit.zoom).toBe(20);
  });

  it('gives a zoom of 0, never one below it, when nothing fits', () => {
    expect(fitBox(box, 30, 30, 20).zoom).toBe(0);
    expect(fitBox(box, 0, 0, 0).zoom).toBe(0);
    expect(fitBox({ x0: 0, y0: 0, x1: 0, y1: 0 }, 100, 100, 0).zoom).toBe(0);
  });

  it('writes the record it is given', () => {
    const out = { x: 1, y: 2, zoom: 3 };
    expect(fitBox(box, 840, 840, 20, out)).toBe(out);
    expect(out.zoom).toBe(2);
  });
});
