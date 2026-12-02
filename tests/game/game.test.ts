import { describe, expect, it } from 'vitest';
import { DEFAULT_DEV } from '../../src/core/config';
import { FEEL } from '../../src/core/feel';
import { packInput } from '../../src/core/lander';
import { Status } from '../../src/core/types';
import {
  createGame,
  endFrame,
  gameCommand,
  gameFrame,
  gameInput,
  gameTick,
} from '../../src/game/game';
import type { Game } from '../../src/game/game';
import type { Viewport } from '../../src/game/types';
import { compileFile, HOME_FILE } from '../core/helpers';

/*
 * The frame orchestrator on the home system, headless: a new game on the home pad, a burn off
 * it, a fall that wrecks and the respawn after it, R, the wheel, and the Tuning panel's
 * multipliers carrying the flight on.
 */

const system = compileFile(HOME_FILE);
const VP: Viewport = { w: 390, h: 844, insets: { top: 48, right: 0, bottom: 116, left: 0 } };

function newGame(): Game {
  return createGame({ system, viewport: VP });
}

/** `ticks` ticks of `input`, as frames of up to eight ticks. */
function fly(g: Game, ticks: number, input: number): void {
  gameCommand(g, { kind: 'script', input });
  for (let left = ticks; left > 0; left -= 8) gameFrame(g, [], [], Math.min(8, left));
}

describe('a new game', () => {
  it('stands landed on the home pad with a full tank, the camera on Pip', () => {
    const g = newGame();
    expect(g.session.state).toBe('landed');
    expect(g.lander.pad).toBe(0);
    expect(g.lander.fuel).toBe(g.world.tuning.fuelUnits);
    expect(g.hud.chip).toBe('landed');
    expect(g.hud.chipSurface).toBe('pad');
    expect(g.hud.fuelPct).toBe(100);
    expect(g.hud.hintOn).toBe(true);
    expect(g.hud.descentOn).toBe(false);
    expect(g.coastValid).toBe(false);
    expect(g.camera.x).toBeCloseTo(0, 6);
    expect(g.camera.y).toBeCloseTo(0, 6);
    expect(g.prev.jumpAll).toBe(true);
  });
});

describe('a flight', () => {
  it('lifts off under full throttle, draws a trail and a coast line, and fills the descent panel', () => {
    const g = newGame();
    fly(g, 60, packInput(0, 8));
    expect(g.session.state).toBe('flying');
    expect(g.session.liftoffs).toBe(1);
    expect(g.trail.count).toBeGreaterThan(0);
    expect(g.coastValid).toBe(true);
    expect(g.coast.count).toBeGreaterThan(1);
    expect(g.hud.throttle).toBe(8);
    expect(g.hud.descentOn).toBe(true);
    expect(g.hud.height).toBeGreaterThan(0);
    expect(g.hud.hintOn).toBe(false);
    expect(['suborbital', 'orbit', 'escaping']).toContain(g.hud.chip);
    expect(g.hud.chipBody).toBe('Pip');
    expect(g.hud.fuelPct).toBeLessThan(100);
  });

  it('wrecks on a fall, says why, flings pieces and respawns on the pad', () => {
    const g = newGame();
    fly(g, 60, packInput(0, 8));
    let ticks = 0;
    gameCommand(g, { kind: 'script', input: packInput(0, 0) });
    while (g.session.state === 'flying' && ticks < 3000) {
      gameTick(g);
      ticks += 1;
    }
    endFrame(g);
    expect(g.session.state).toBe('wrecked');
    expect(g.toast).toBe('tooFast');
    expect(g.hud.toast).toBe('tooFast');
    expect(g.toastLimit).toBe(28);
    expect(g.toastValue).toBeGreaterThan(28);
    expect(g.wreck.count).toBe(FEEL.wreck.pieces);
    expect(g.hud.chip).toBe('none');
    const serial = g.toastSerial;
    fly(g, g.world.tuning.respawnTicks, packInput(0, 0));
    expect(g.session.state).toBe('landed');
    expect(g.lander.pad).toBe(0);
    expect(g.lander.fuel).toBe(g.world.tuning.fuelUnits);
    expect(g.toast).toBe('none');
    expect(g.toastSerial).toBe(serial);
    expect(g.trail.count).toBe(0);
    expect(g.wreck.count).toBe(0);
  });

  it('respawns at once on R, and the wheel zooms', () => {
    const g = newGame();
    fly(g, 90, packInput(4, 8));
    expect(g.session.state).toBe('flying');
    gameInput(g, { kind: 'key', phase: 'down', code: 'KeyR', repeat: false });
    expect(g.session.state).toBe('landed');
    expect(g.lander.status).toBe(Status.landed);
    expect(g.prev.jumpLander).toBe(true);
    expect(g.camera.jumped).toBe(true);
    const m = g.camera.manual;
    gameInput(g, { kind: 'wheel', deltaY: -200 });
    expect(g.camera.manual).toBeGreaterThan(m);
  });
});

describe('the Tuning panel', () => {
  it('carries the flight on under a new multiplier, with the tick and the lander kept', () => {
    const g = newGame();
    fly(g, 60, packInput(0, 8));
    const tick = g.world.tick;
    const lander = { ...g.lander };
    const bodies = Float64Array.from(g.world.bodies);
    const before = g.world.tuning;
    const version = g.devVersion;
    gameCommand(g, { kind: 'setDev', key: 'thrust', value: 0.5 });
    expect(g.world.tuning).not.toBe(before);
    expect(g.world.tuning.thrust).toBeCloseTo(before.thrust / 2, 12);
    expect(g.world.tick).toBe(tick);
    expect(Array.from(g.world.bodies)).toEqual(Array.from(bodies));
    expect({ ...g.lander }).toEqual(lander);
    expect(g.devVersion).toBe(version + 1);
    expect(g.dev.thrust).toBe(0.5);
  });

  it('fills a smaller tank to its brim, and refuses a multiplier the config does not allow', () => {
    const g = newGame();
    gameCommand(g, { kind: 'setDev', key: 'fuel', value: 0.5 });
    expect(g.lander.fuel).toBe(g.world.tuning.fuelUnits);
    const tuning = g.world.tuning;
    gameCommand(g, { kind: 'setDev', key: 'thrust', value: 99 });
    expect(g.world.tuning).toBe(tuning);
    gameCommand(g, { kind: 'resetTuning' });
    expect(g.dev).toEqual(DEFAULT_DEV);
    expect(g.camera.manual).toBe(1);
  });

  it('makes the coast line as long as the preview multiplier asks', () => {
    const g = newGame();
    const short = g.coast.points.length;
    gameCommand(g, { kind: 'setDev', key: 'preview', value: 2 });
    expect(g.coast.points.length).toBeGreaterThan(short);
  });
});
