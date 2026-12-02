import { describe, expect, it } from 'vitest';
import { bodiesAt, createBodies } from '../../src/core/bodies';
import { DEFAULT_TUNING } from '../../src/core/config';
import { FEEL } from '../../src/core/feel';
import { surfaceRadius } from '../../src/core/terrain';
import { clearWreck, createWreck, startWreck, stepWreck, wreckAlpha } from '../../src/game/wreck';
import type { WreckModel } from '../../src/game/wreck';
import { compileFile, HOME_FILE } from '../core/helpers';

/*
 * A wreck's pieces, drawn only (docs/02, Drawn-only aftermath): flung, they fall under Pip's
 * gravity, come to rest on the ground and never inside it, fade, and go. The same wreck flies
 * the same way every time.
 */

const system = compileFile(HOME_FILE);
const tuning = DEFAULT_TUNING;
const h = tuning.h;
const cfg = FEEL.wreck;
const pip = system.bodies[0];

function fly(salt: number, ticks: number, vx = 0, vy = 0): WreckModel {
  const bodies = createBodies(system);
  bodiesAt(system, tuning, 0, bodies);
  const w = createWreck(cfg);
  // Just above the home pad's side of Pip, as a wreck on landing would be.
  startWreck(w, cfg, 0, -(pip.R + 14), vx, vy, salt, h);
  for (let tick = 1; tick <= ticks && w.count > 0; tick += 1) {
    bodiesAt(system, tuning, tick, bodies);
    stepWreck(w, cfg, system, bodies, tuning.gravity, cfg.pieceU, h);
  }
  return w;
}

describe('the wreck model', () => {
  it('flings every piece from the wreck, each a different way', () => {
    const w = fly(1, 0);
    expect(w.count).toBe(cfg.pieces);
    const ways = new Set(w.pieces.map((p) => Math.round(Math.atan2(p.vy, p.vx) * 10)));
    expect(ways.size).toBe(cfg.pieces);
    for (const p of w.pieces) {
      expect(Math.hypot(p.vx, p.vy)).toBeLessThanOrEqual(cfg.flingSpeed + 1e-9);
    }
  });

  it('lets the pieces fall and come to rest on the ground, never inside it', () => {
    const life = Math.round(cfg.seconds / h);
    const w = fly(2, life - 2);
    expect(w.count).toBe(cfg.pieces);
    let resting = 0;
    for (const p of w.pieces) {
      const d = Math.hypot(p.x, p.y);
      const ground = surfaceRadius(pip.terrain!, Math.atan2(p.y, p.x));
      expect(d).toBeGreaterThanOrEqual(ground + cfg.pieceU * p.size - 1e-6);
      if (p.resting) resting += 1;
    }
    // Pip's gravity brings most of them down within the wreck's time.
    expect(resting).toBeGreaterThan(cfg.pieces / 2);
  });

  it('is the same wreck every time, and another with another salt', () => {
    const a = fly(7, 60);
    const b = fly(7, 60);
    const c = fly(8, 60);
    expect(a.pieces.map((p) => [p.x, p.y])).toEqual(b.pieces.map((p) => [p.x, p.y]));
    expect(a.pieces.map((p) => [p.x, p.y])).not.toEqual(c.pieces.map((p) => [p.x, p.y]));
  });

  it('carries a share of the lander velocity', () => {
    const still = fly(3, 0);
    const moving = fly(3, 0, 100, 0);
    for (let i = 0; i < cfg.pieces; i += 1) {
      expect(moving.pieces[i].vx - still.pieces[i].vx).toBeCloseTo(100 * cfg.carry, 9);
    }
  });

  it('fades over the end of its life and then is gone', () => {
    const life = Math.round(cfg.seconds / h);
    const w = fly(4, 1);
    expect(wreckAlpha(w, cfg)).toBe(1);
    const late = fly(4, life - 2);
    expect(wreckAlpha(late, cfg)).toBeGreaterThan(0);
    expect(wreckAlpha(late, cfg)).toBeLessThan(0.1);
    const gone = fly(4, life);
    expect(gone.count).toBe(0);
    expect(wreckAlpha(gone, cfg)).toBe(0);
    const cleared = fly(4, 5);
    clearWreck(cleared);
    expect(cleared.count).toBe(0);
  });
});
