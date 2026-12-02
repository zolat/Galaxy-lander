/**
 * The end-to-end test hook, `window.__GL_TEST__`. It exists only on the dev server and in builds
 * made with `--mode e2e`: main.ts loads this module by a dynamic import behind a condition that a
 * normal production build folds to false, and tools/check-bundle.ts proves that the name below is
 * absent from `dist`.
 *
 * It reads state and drives the game through the ways a player's input reaches it: commands
 * through the app's queue, each applied at a frame start. To fly, a spec stops real time
 * (`manual`) and steps the game a number of ticks with an input (turn -8..8, throttle 0..8), which
 * the game takes in place of the keys until the next step or `release`.
 */
import { LOOP } from '../core/feel';
import { packInput } from '../core/lander';
import { worldToScreen } from '../game/camera';
import type { Game } from '../game/game';
import type { HudModel } from '../game/hudModel';
import type { DevKey, Settings } from '../game/types';
import type { FrameRunner } from './frame';
import type { LoopHandle } from './loop';

/** The property the hook is installed under. tools/check-bundle.ts looks for this string. */
export const TEST_HOOK_KEY = '__GL_TEST__';

/** A plain copy of the state a spec reads, safe to send out of the page. */
export interface TestState {
  tick: number;
  /** The session's state: landed, flying or wrecked. */
  state: string;
  lander: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    heading: number;
    spin: number;
    fuel: number;
    status: number;
    pad: number;
    body: number;
  };
  /**
   * The lander's centre on the screen, px, through the camera as the game has it now (as the point
   * scheme measures its aim): right after undrawn frames too.
   */
  screen: { x: number; y: number };
  journey: { checkpoint: number; best: number };
  counts: { liftoffs: number; landings: number; wrecks: number; respawns: number };
  /** The last wreck: its status, the limit it broke (core's Fail) and the toast's numbers. */
  wreck: { status: number; fail: number; value: number; limit: number };
  toast: string;
  camera: { x: number; y: number; zoom: number; manual: number };
  dev: {
    gravity: number;
    thrust: number;
    turn: number;
    fuel: number;
    limits: number;
    preview: number;
  };
  tuning: {
    h: number;
    thrust: number;
    turnRate: number;
    fuelUnits: number;
    respawnTicks: number;
    hullR: number;
    footX: number;
    footY: number;
    footR: number;
  };
  /** Every body where it is now, with its gravity. */
  bodies: { x: number; y: number; vx: number; vy: number; mu: number; R: number }[];
  /** Every pad: its body, the middle of its flat in the world now, and its outward normal. */
  pads: { body: number; x: number; y: number; nx: number; ny: number }[];
  /** The descent readout as the HUD reads it. */
  descent: { body: number; height: number; vn: number; vt: number; tilt: number };
  /** Ticks the game has run since the hook took over real time. */
  manualTicks: number;
  settings: Settings;
  /** The point scheme's view: aiming, firing, and the target heading (radians) once set. */
  point: { aiming: boolean; firing: boolean; hasTarget: boolean; target: number };
}

export interface TestHook {
  /** True once the first frame has been drawn. */
  readonly ready: boolean;
  /** The id of the system on screen, and how many bodies it has. */
  readonly systemId: string;
  readonly bodyCount: number;
  /** A plain copy of the game's state. */
  state(): TestState;
  /** A plain copy of the HUD model. */
  hud(): HudModel;
  /** Whether the Tuning panel is open. */
  devOpen(): boolean;
  /** loop.setManual: frames then run only when the hook runs them. */
  manual(on: boolean): void;
  /**
   * Stops real time and runs `ticks` ticks with the input (turn, throttle), in undrawn frames of
   * LOOP.manualTicksPerFrame ticks, then one drawn frame. The input holds until the next call.
   * With neither given, the keys drive the ticks: a spec presses them with the page's keyboard.
   */
  step(ticks: number, turn?: number, throttle?: number): TestState;
  /** As step, with no drawn frame at the end. */
  run(ticks: number, turn?: number, throttle?: number): void;
  /** The keys take over again, and real time runs. */
  release(): void;
  /** R. Applied at the next frame start. */
  respawn(): void;
  /** A dev multiplier, as the Tuning panel sets it. Applied at the next frame start. */
  setDev(key: DevKey, value: number): void;
  /** Settings, as the Tuning panel sets them. Applied at the next frame start. */
  setSettings(patch: Partial<Settings>): void;
}

export interface HookDeps {
  readonly game: () => Game;
  readonly frames: FrameRunner;
  readonly loop: () => LoopHandle | null;
  readonly ready: () => boolean;
  readonly devOpen: () => boolean;
}

function checkTicks(name: string, ticks: number): void {
  if (!(Number.isInteger(ticks) && ticks >= 0)) {
    throw new RangeError(`${name}: ticks must be a whole number of 0 or more, got ${ticks}`);
  }
}

function checkInput(turn: number, throttle: number): void {
  if (!(Number.isInteger(turn) && turn >= -8 && turn <= 8)) {
    throw new RangeError(`turn must be a whole number from -8 to 8, got ${turn}`);
  }
  if (!(Number.isInteger(throttle) && throttle >= 0 && throttle <= 8)) {
    throw new RangeError(`throttle must be a whole number from 0 to 8, got ${throttle}`);
  }
}

/** Builds the hook over the app's parts. */
export function createTestHook(deps: HookDeps): TestHook {
  let manualTicks = 0;
  const screen = { x: 0, y: 0 };

  const setManual = (on: boolean): void => {
    deps.loop()?.setManual(on);
  };

  const readState = (): TestState => {
    const g = deps.game();
    const l = g.lander;
    const s = g.session;
    const t = g.world.tuning;
    const b = g.world.bodies;
    worldToScreen(l.x, l.y, g.camera.x, g.camera.y, g.camera.zoom, g.viewport, screen);
    return {
      tick: g.world.tick,
      state: s.state,
      lander: {
        x: l.x,
        y: l.y,
        vx: l.vx,
        vy: l.vy,
        heading: l.heading,
        spin: l.spin,
        fuel: l.fuel,
        status: l.status,
        pad: l.pad,
        body: l.body,
      },
      screen: { x: screen.x, y: screen.y },
      journey: { checkpoint: g.journey.checkpoint, best: g.journey.best },
      counts: {
        liftoffs: s.liftoffs,
        landings: s.landings,
        wrecks: s.wrecks,
        respawns: s.respawns,
      },
      wreck: {
        status: s.wreck.status,
        fail: s.wreck.fail,
        value: g.toastValue,
        limit: g.toastLimit,
      },
      toast: g.toast,
      camera: {
        x: g.camera.x,
        y: g.camera.y,
        zoom: g.camera.zoom,
        manual: g.camera.manual,
      },
      dev: { ...g.dev },
      tuning: {
        h: t.h,
        thrust: t.thrust,
        turnRate: t.turnRate,
        fuelUnits: t.fuelUnits,
        respawnTicks: t.respawnTicks,
        hullR: t.hullR,
        footX: t.footX,
        footY: t.footY,
        footR: t.footR,
      },
      bodies: g.system.bodies.map((body, i) => ({
        x: b[4 * i],
        y: b[4 * i + 1],
        vx: b[4 * i + 2],
        vy: b[4 * i + 3],
        mu: body.mu * t.gravity,
        R: body.R,
      })),
      pads: g.system.pads.map((pad) => ({
        body: pad.body,
        x: b[4 * pad.body] + pad.x,
        y: b[4 * pad.body + 1] + pad.y,
        nx: pad.nx,
        ny: pad.ny,
      })),
      descent: {
        body: g.descent.body,
        height: g.descent.height,
        vn: g.descent.vn,
        vt: g.descent.vt,
        tilt: g.descent.tilt,
      },
      manualTicks,
      settings: { ...g.settings },
      point: {
        aiming: g.pointView.aiming,
        firing: g.pointView.firing,
        hasTarget: g.pointView.hasTarget,
        target: g.pointView.target,
      },
    };
  };

  const runTicks = (ticks: number, turn?: number, throttle?: number): void => {
    checkTicks('step', ticks);
    setManual(true);
    if (turn === undefined && throttle === undefined) {
      deps.frames.push({ kind: 'script', input: null });
    } else {
      checkInput(turn ?? 0, throttle ?? 0);
      deps.frames.push({ kind: 'script', input: packInput(turn ?? 0, throttle ?? 0) });
    }
    // At least one frame, so the input is taken even for 0 ticks.
    let left = ticks;
    do {
      const k = Math.min(left, LOOP.manualTicksPerFrame);
      deps.frames.run(k, 0, false);
      left -= k;
      manualTicks += k;
    } while (left > 0);
  };

  return {
    get ready(): boolean {
      return deps.ready();
    },
    get systemId(): string {
      return deps.game().system.id;
    },
    get bodyCount(): number {
      return deps.game().system.bodies.length;
    },
    state: readState,
    hud(): HudModel {
      return { ...deps.game().hud };
    },
    devOpen(): boolean {
      return deps.devOpen();
    },
    manual(on: boolean): void {
      setManual(on);
    },
    step(ticks: number, turn?: number, throttle?: number): TestState {
      runTicks(ticks, turn, throttle);
      deps.frames.run(0, 0, true);
      return readState();
    },
    run(ticks: number, turn?: number, throttle?: number): void {
      runTicks(ticks, turn, throttle);
    },
    release(): void {
      deps.frames.push({ kind: 'script', input: null });
      // One frame applies it while real time is still stopped, so nothing runs with the script.
      deps.frames.run(0, 0, true);
      setManual(false);
    },
    respawn(): void {
      deps.frames.push({ kind: 'respawn' });
    },
    setDev(key: DevKey, value: number): void {
      deps.frames.push({ kind: 'setDev', key, value });
    },
    setSettings(patch: Partial<Settings>): void {
      deps.frames.push({ kind: 'setSettings', patch });
    },
  };
}

/** Installs the hook on `target`. */
export function installTestHook(target: Window, hook: TestHook): void {
  Object.defineProperty(target, TEST_HOOK_KEY, {
    value: hook,
    configurable: true,
    enumerable: false,
    writable: false,
  });
}
