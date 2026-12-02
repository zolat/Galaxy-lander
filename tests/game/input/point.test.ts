import { describe, expect, it } from 'vitest';
import { CONFIG, DEFAULT_DEV, resolveTuning } from '../../../src/core/config';
import { FEEL } from '../../../src/core/feel';
import { createJourney } from '../../../src/core/journey';
import { createLander, inputThrottle, inputTurn, packInput } from '../../../src/core/lander';
import { Status } from '../../../src/core/types';
import { advance, createWorld } from '../../../src/core/world';
import { combineInputs } from '../../../src/game/input/combine';
import { createPointController, steerTurn } from '../../../src/game/input/point';
import type { PointContext, PointController } from '../../../src/game/input/point';
import type { PointerSample } from '../../../src/game/types';
import { compileFile, HOME_FILE } from '../../core/helpers';

/*
 * The point scheme (the owner's proposal, 2 December 2026), against the core's own turn: it
 * settles on a target from any heading without overshooting at dev.turn 0.25, 1 and 4, holds in
 * the dead band and the dead zone, and its fingers and mouse do what docs/05 says.
 */

const cfg = FEEL.touch;
const system = compileFile(HOME_FILE);
const DEG = Math.PI / 180;

function wrap(a: number): number {
  let d = a % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

const touch = (phase: PointerSample['phase'], id: number, x: number, y: number): PointerSample => ({
  kind: 'pointer',
  phase,
  id,
  device: 'touch',
  x,
  y,
  button: -1,
});
const mouse = (
  phase: PointerSample['phase'],
  x: number,
  y: number,
  button = -1,
): PointerSample => ({
  kind: 'pointer',
  phase,
  id: 1,
  device: 'mouse',
  x,
  y,
  button,
});

/** A context with the lander at the screen's origin. */
function context(heading: number, turn = 1): PointContext {
  const t = resolveTuning(CONFIG, { ...DEFAULT_DEV, turn });
  return {
    landerX: 0,
    landerY: 0,
    heading,
    spin: 0,
    turnRate: t.turnRate,
    turnAccel: t.turnAccel,
    h: t.h,
  };
}

/**
 * Flies a lander far out in space, engine off, steered by the scheme at a finger 200 px off along
 * `target`, for `ticks`. Returns the error each tick, in radians.
 */
function steer(start: number, target: number, turn: number, ticks: number): number[] {
  const tuning = resolveTuning(CONFIG, { ...DEFAULT_DEV, turn });
  const world = createWorld(system, tuning);
  const lander = createLander();
  lander.x = 6000;
  lander.status = Status.flying;
  lander.heading = start;
  const journey = createJourney();
  const p = createPointController(cfg);
  p.sample(touch('down', 1, 200 * Math.cos(target), 200 * Math.sin(target)));
  const errors: number[] = [];
  for (let i = 0; i < ticks; i += 1) {
    p.setContext({
      landerX: 0,
      landerY: 0,
      heading: lander.heading,
      spin: lander.spin,
      turnRate: tuning.turnRate,
      turnAccel: tuning.turnAccel,
      h: tuning.h,
    });
    advance(world, lander, journey, p.input(), null);
    errors.push(wrap(target - lander.heading));
  }
  return errors;
}

describe('the point scheme steers', () => {
  it.each([0.25, 1, 4])(
    'onto a target from any heading at dev.turn %s, without overshoot',
    (turn) => {
      const rate = resolveTuning(CONFIG, { ...DEFAULT_DEV, turn }).turnRate;
      const h = CONFIG.sim.h;
      // Long enough for half a turn at full rate, and a second to settle.
      const ticks = Math.ceil(Math.PI / rate / h + 1 / h);
      for (let startDeg = -175; startDeg <= 180; startDeg += 25) {
        for (const targetDeg of [-120, -90, 0, 37, 170]) {
          const start = startDeg * DEG;
          const errors = steer(start, targetDeg * DEG, turn, ticks);
          const first = Math.sign(errors[0]);
          // It never swings past the target by more than a degree and a half.
          const past = Math.max(0, ...errors.map((e) => -first * e));
          expect(past, `from ${startDeg} to ${targetDeg}`).toBeLessThan(1.5 * DEG);
          // And it ends inside the dead band (plus the last step's drift).
          const last = Math.abs(errors[errors.length - 1]);
          expect(last, `from ${startDeg} to ${targetDeg}`).toBeLessThan(
            (cfg.deadBandDeg + 0.5) * DEG,
          );
        }
      }
    },
  );

  it('turns at full rate when far off, and eases in near the target', () => {
    expect(Math.abs(steerTurn(90 * DEG, context(0), cfg))).toBe(8);
    expect(steerTurn(-90 * DEG, context(0), cfg)).toBe(-8);
    const near = steerTurn(3 * DEG, context(0), cfg);
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(8);
  });

  it('holds still inside the dead band', () => {
    expect(steerTurn(0.9 * cfg.deadBandDeg * DEG, context(0), cfg)).toBe(0);
    expect(steerTurn(-0.9 * cfg.deadBandDeg * DEG, context(0), cfg)).toBe(0);
    // Just outside it: a small turn, never none.
    const edge = steerTurn(1.1 * cfg.deadBandDeg * DEG, context(0), cfg);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThanOrEqual(3);
  });
});

describe('the point scheme fingers', () => {
  function made(heading = 0): PointController {
    const p = createPointController(cfg);
    p.setContext(context(heading));
    return p;
  }

  it('aims with one finger and never fires with it', () => {
    const p = made();
    p.sample(touch('down', 1, 0, 200));
    const input = p.input();
    expect(inputThrottle(input)).toBe(0);
    expect(inputTurn(input)).toBe(8);
    expect(p.view.aiming).toBe(true);
    expect(p.view.target).toBeCloseTo(90 * DEG, 9);
  });

  it('holds the last target while the finger is in the dead zone round the lander', () => {
    const p = made();
    p.sample(touch('down', 1, 200, 0));
    p.input();
    p.sample(touch('move', 1, 0, cfg.pointDeadPx - 2));
    p.input();
    expect(p.view.target).toBe(0);
    // Only a fresh aim inside the dead zone has nothing to hold.
    const q = made();
    q.sample(touch('down', 1, 3, 3));
    expect(inputTurn(q.input())).toBe(0);
  });

  it('fires with a second finger, and stops when it lifts', () => {
    const p = made();
    p.sample(touch('down', 1, 200, 0));
    p.sample(touch('down', 2, -100, 300));
    expect(inputThrottle(p.input())).toBe(8);
    expect(p.view.firing).toBe(true);
    p.sample(touch('up', 2, -100, 300));
    expect(inputThrottle(p.input())).toBe(0);
  });

  it('keeps firing on the held heading when the aim lifts, and the next finger aims', () => {
    const p = made();
    p.sample(touch('down', 1, 0, 200));
    p.sample(touch('down', 2, -100, 300));
    p.sample(touch('up', 1, 0, 200));
    let input = p.input();
    expect(inputThrottle(input)).toBe(8);
    expect(inputTurn(input)).toBe(0);
    expect(p.view.aiming).toBe(false);
    p.sample(touch('down', 3, 0, -200));
    input = p.input();
    expect(inputThrottle(input)).toBe(8);
    expect(inputTurn(input)).toBe(-8);
    expect(p.view.aiming).toBe(true);
  });

  it('lets go of everything on a blur, a cancel or a release', () => {
    const p = made();
    p.sample(touch('down', 1, 0, 200));
    p.sample(touch('down', 2, 9, 9));
    p.sample({ kind: 'blur' });
    expect(p.input()).toBe(packInput(0, 0));
    p.sample(touch('down', 1, 0, 200));
    p.sample(touch('cancel', 1, 0, 200));
    expect(p.input()).toBe(packInput(0, 0));
    p.sample(touch('down', 1, 0, 200));
    p.sample(touch('down', 2, 9, 9));
    p.release();
    expect(p.input()).toBe(packInput(0, 0));
    // After a release, a single new finger aims and does not fire.
    p.sample(touch('down', 5, 0, 200));
    expect(inputThrottle(p.input())).toBe(0);
  });

  it('ignores fingers when the touch scheme is the buttons', () => {
    const p = made();
    p.setTouch(false);
    p.sample(touch('down', 1, 0, 200));
    p.sample(touch('down', 2, 9, 9));
    expect(p.input()).toBe(packInput(0, 0));
  });
});

describe('the point scheme by mouse', () => {
  it('aims while the cursor is over the play area, and fires on the left button', () => {
    const p = createPointController(cfg);
    p.setContext(context(0));
    p.sample(mouse('move', 0, -200));
    expect(inputTurn(p.input())).toBe(-8);
    expect(inputThrottle(p.input())).toBe(0);
    p.sample(mouse('down', 0, -200, 0));
    expect(inputThrottle(p.input())).toBe(8);
    p.sample(mouse('up', 0, -200));
    expect(inputThrottle(p.input())).toBe(0);
    // A right button does not fire.
    p.sample(mouse('down', 0, -200, 2));
    expect(inputThrottle(p.input())).toBe(0);
    p.sample(mouse('up', 0, -200));
    // Off the play area: no aim.
    p.sample(mouse('leave', 0, -200));
    expect(p.input()).toBe(packInput(0, 0));
  });

  it('does nothing with pointMouse off', () => {
    const p = createPointController(cfg);
    p.setContext(context(0));
    p.setMouse(false);
    p.sample(mouse('move', 0, -200));
    p.sample(mouse('down', 0, -200, 0));
    expect(p.input()).toBe(packInput(0, 0));
  });
});

describe('the keys beside a scheme', () => {
  it('let a held turn key win the turn, and take the larger throttle', () => {
    expect(combineInputs(packInput(-8, 0), packInput(5, 8))).toBe(packInput(-8, 8));
    expect(combineInputs(packInput(0, 4), packInput(5, 0))).toBe(packInput(5, 4));
    expect(combineInputs(packInput(0, 8), packInput(-3, 4))).toBe(packInput(-3, 8));
    expect(combineInputs(packInput(0, 0), packInput(0, 0))).toBe(packInput(0, 0));
  });
});
