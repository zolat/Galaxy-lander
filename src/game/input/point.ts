/**
 * The point scheme (docs/05, By touch; the owner's proposal of 2 December 2026): the lander turns
 * its nose towards the finger, and a second finger fires.
 *
 * - The first finger down on the play area is the aim finger. While it is down the target heading
 *   is the direction from the lander, where the camera draws it this tick, to the finger. The
 *   engine pushes along the heading, so a burn carries the lander towards the finger.
 * - Within `FEEL.touch.pointDeadPx` of the lander the target holds its last value: the angle there
 *   is twitchy.
 * - Any further finger down while an aim finger is down fires: full throttle while one is down.
 * - Lifting the aim finger holds the heading (turn 0); a fire finger still down keeps firing. The
 *   next finger to land while only fire fingers are down becomes the aim finger. A single finger
 *   alone never fires.
 * - A mouse (where it is on, `pointMouse`) aims while it is over the play area, and its left
 *   button fires.
 *
 * OPEN: no half throttle by touch (on or off; the second finger's place could set it later). Two
 * fingers are no longer free for a pinch zoom. The dead zone's size and the ease's gain. Whether
 * the aim is measured from the lander or from the screen's centre.
 *
 * Pure: pointer samples in, one packed input a tick out. It never reads the DOM or a clock; the
 * game gives it the lander's place on screen and its turn numbers each tick (setContext).
 */
import type { Feel } from '../../core/feel';
import { packInput } from '../../core/lander';
import { atan2, DEG, PI, TAU } from '../../core/maths';
import type { InputSample, PointerDevice } from '../types';
import type { FlightController } from './controller';

type TouchFeel = Feel['touch'];

/** The input's scale (docs/03, The input). */
const FULL = 8;
/** The mouse's left button. */
const LEFT_BUTTON = 0;

/** What the game tells the scheme once a tick, before it asks for the input. */
export interface PointContext {
  /** The lander's centre on screen, px, through the camera as it stands this tick. */
  landerX: number;
  landerY: number;
  /** Radians and rad/s, as the lander has them. */
  heading: number;
  spin: number;
  /** The tuning's full turn rate (rad/s), the spin's rate of change (rad/s^2), and the tick (s). */
  turnRate: number;
  turnAccel: number;
  h: number;
}

/** What the scheme is doing, for the drawn feedback. The view describes; it does not draw. */
export interface PointView {
  /** An aim is held: a finger, or the mouse over the play area. */
  aiming: boolean;
  /** Where the aim is on screen, px. */
  aimX: number;
  aimY: number;
  /** What is aiming: 'touch' or 'mouse'. */
  device: PointerDevice;
  /** The engine is asked for: a fire finger, or the mouse's button. */
  firing: boolean;
  /** A target heading is set, radians. */
  hasTarget: boolean;
  target: number;
}

export interface PointController extends FlightController {
  readonly view: PointView;
  setContext(ctx: PointContext): void;
  /** Touch fingers count (the point scheme is the touch scheme). */
  setTouch(on: boolean): void;
  /** The mouse aims and fires (`pointMouse`). */
  setMouse(on: boolean): void;
}

/** `a` wrapped into -PI..PI. */
function wrap(a: number): number {
  let d = a % TAU;
  if (d > PI) d -= TAU;
  else if (d < -PI) d += TAU;
  return d;
}

/**
 * The turn (-8..8) that brings `heading` onto `target`: full rate when far off, then the smallest
 * of full rate, the ease (`easePerTick` of the error a tick) and the speed from which the spin can
 * still stop in the error left (at `brakeShare` of the turn's acceleration), rounded to eighths,
 * and at least one eighth outside the dead band. Inside the dead band, 0.
 */
export function steerTurn(target: number, ctx: PointContext, cfg: TouchFeel): number {
  const e = wrap(target - ctx.heading);
  const band = cfg.deadBandDeg * DEG;
  const err = Math.abs(e);
  if (err < band || !(ctx.turnRate > 0)) return 0;
  const stop = Math.sqrt(2 * ctx.turnAccel * cfg.brakeShare * (err - band / 2));
  const ease = (cfg.easePerTick * err) / ctx.h;
  const want = Math.min(ctx.turnRate, stop, ease);
  const eighths = Math.max(1, Math.min(FULL, Math.round((want / ctx.turnRate) * FULL)));
  return e > 0 ? eighths : -eighths;
}

interface Finger {
  role: 'aim' | 'fire';
  x: number;
  y: number;
}

export function createPointController(cfg: TouchFeel): PointController {
  const fingers = new Map<number, Finger>();
  let touchOn = true;
  let mouseOn = true;
  /** The mouse over the play area, where, and its left button down. */
  let mouseOver = false;
  let mouseX = 0;
  let mouseY = 0;
  let mouseFire = false;
  const ctx: PointContext = {
    landerX: 0,
    landerY: 0,
    heading: 0,
    spin: 0,
    turnRate: 0,
    turnAccel: 0,
    h: 1,
  };
  const view: PointView = {
    aiming: false,
    aimX: 0,
    aimY: 0,
    device: 'touch',
    firing: false,
    hasTarget: false,
    target: 0,
  };

  const aimFinger = (): Finger | null => {
    for (const f of fingers.values()) if (f.role === 'aim') return f;
    return null;
  };
  const releaseTouch = (): void => fingers.clear();
  const releaseMouse = (): void => {
    mouseOver = false;
    mouseFire = false;
  };

  /** Refreshes the view's aim and target from the pointers and the context. */
  const refresh = (): void => {
    const finger = touchOn ? aimFinger() : null;
    if (finger !== null) {
      view.aiming = true;
      view.device = 'touch';
      view.aimX = finger.x;
      view.aimY = finger.y;
    } else if (mouseOn && mouseOver) {
      view.aiming = true;
      view.device = 'mouse';
      view.aimX = mouseX;
      view.aimY = mouseY;
    } else {
      view.aiming = false;
    }
    let fire = mouseOn && mouseFire;
    if (touchOn) for (const f of fingers.values()) if (f.role === 'fire') fire = true;
    view.firing = fire;
    if (!view.aiming) {
      view.hasTarget = false;
      return;
    }
    const dx = view.aimX - ctx.landerX;
    const dy = view.aimY - ctx.landerY;
    // Inside the dead zone the target holds; with none yet, there is none.
    if (dx * dx + dy * dy > cfg.pointDeadPx * cfg.pointDeadPx) {
      view.target = atan2(dy, dx);
      view.hasTarget = true;
    }
  };

  const touchSample = (phase: string, id: number, x: number, y: number): void => {
    if (phase === 'down') {
      fingers.set(id, { role: aimFinger() === null ? 'aim' : 'fire', x, y });
      return;
    }
    const f = fingers.get(id);
    if (f === undefined) return;
    if (phase === 'move') {
      f.x = x;
      f.y = y;
      return;
    }
    // up, cancel or leave: the finger is gone. An aim finger lifted leaves no target.
    if (f.role === 'aim') view.hasTarget = false;
    fingers.delete(id);
  };

  const mouseSample = (phase: string, x: number, y: number, button: number): void => {
    switch (phase) {
      case 'move':
        mouseOver = true;
        mouseX = x;
        mouseY = y;
        return;
      case 'down':
        mouseOver = true;
        mouseX = x;
        mouseY = y;
        if (button === LEFT_BUTTON) mouseFire = true;
        return;
      case 'up':
        mouseX = x;
        mouseY = y;
        mouseFire = false;
        return;
      case 'leave':
        if (!mouseFire) {
          mouseOver = false;
          view.hasTarget = false;
        }
        return;
      default:
        releaseMouse();
        view.hasTarget = false;
    }
  };

  return {
    view,
    sample(s: InputSample): void {
      if (s.kind === 'blur') {
        releaseTouch();
        releaseMouse();
        view.hasTarget = false;
        refresh();
        return;
      }
      if (s.kind !== 'pointer') return;
      if (s.device === 'mouse') mouseSample(s.phase, s.x, s.y, s.button);
      else touchSample(s.phase, s.id, s.x, s.y);
    },
    setContext(next: PointContext): void {
      ctx.landerX = next.landerX;
      ctx.landerY = next.landerY;
      ctx.heading = next.heading;
      ctx.spin = next.spin;
      ctx.turnRate = next.turnRate;
      ctx.turnAccel = next.turnAccel;
      ctx.h = next.h;
      refresh();
    },
    input(): number {
      refresh();
      const turn = view.aiming && view.hasTarget ? steerTurn(view.target, ctx, cfg) : 0;
      return packInput(turn, view.firing ? FULL : 0);
    },
    release(): void {
      releaseTouch();
      releaseMouse();
      view.hasTarget = false;
      refresh();
    },
    setTouch(on: boolean): void {
      if (!on) releaseTouch();
      touchOn = on;
      refresh();
    },
    setMouse(on: boolean): void {
      if (!on) releaseMouse();
      mouseOn = on;
      refresh();
    },
  };
}
