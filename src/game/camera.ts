/**
 * The game camera (docs/05, Camera), Planet Golf's model cut down for a lander: a world point
 * drawn at the focus (the middle of the screen less the HUD's reserves), a zoom in px per u, and a
 * goal box it eases towards once a tick, the zoom in log space. Pure and stepped in whole ticks;
 * the renderer interpolates it with everything else. The camera never turns.
 *
 * | State | Box |
 * |---|---|
 * | Landed | The planet the lander stands on, with margin |
 * | Flying | The lander with margin, the near part of the coast line, the nearest planet when low |
 * | Descending | The lander and the ground under it, tightening as height falls to a close view |
 * | Wrecked | Holds, then the checkpoint pad's planet |
 */
import type { Feel } from '../core/feel';
import { clamp, exp } from '../core/maths';
import type { Coast } from '../core/predict';
import type { Descent } from '../core/readout';
import type { F64, Lander, System } from '../core/types';
import type { SessionState } from './session';
import type { ScreenPoint, Viewport } from './types';

type CameraFeel = Feel['camera'];

/** An axis-aligned box in world units. `empty` until something is added. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  empty: boolean;
}

export interface CameraState {
  /** The world point drawn at the focus, u. */
  x: number;
  y: number;
  /** px per u. */
  zoom: number;
  /** The wheel's and the Tuning panel's multiplier on the fitted zoom. */
  manual: number;
  /** This tick's goal box. Kept while a wreck's view holds. */
  readonly goal: Box;
  /** In the descent view (with hysteresis, so a hover does not pump the zoom). */
  descending: boolean;
  /** The last step moved straight to the goal (a respawn): the renderer draws it as it is. */
  jumped: boolean;
}

/** What the camera reads, refreshed by the game before each step. */
export interface CameraInput {
  state: SessionState;
  system: System;
  bodies: F64;
  lander: Lander;
  coast: Coast | null;
  descent: Descent;
  /** u, how far the lander's lowest point sits below its centre when upright. */
  reachBelow: number;
  /** The body of the checkpoint pad, for the wreck's view. */
  checkpointBody: number;
  /** Ticks since the wreck, while wrecked. */
  wreckTicks: number;
  /** The tick's length, s. */
  h: number;
  /** This tick put the lander back on its checkpoint: the camera jumps there. */
  respawned: boolean;
}

export function createBox(): Box {
  return { x0: 0, y0: 0, x1: 0, y1: 0, empty: true };
}

export function clearBox(b: Box): void {
  b.x0 = 0;
  b.y0 = 0;
  b.x1 = 0;
  b.y1 = 0;
  b.empty = true;
}

/** Grows b to hold the square of half-size r about (x, y). */
export function addCircle(b: Box, x: number, y: number, r: number): void {
  if (b.empty) {
    b.x0 = x - r;
    b.y0 = y - r;
    b.x1 = x + r;
    b.y1 = y + r;
    b.empty = false;
    return;
  }
  if (x - r < b.x0) b.x0 = x - r;
  if (y - r < b.y0) b.y0 = y - r;
  if (x + r > b.x1) b.x1 = x + r;
  if (y + r > b.y1) b.y1 = y + r;
}

export function createCamera(): CameraState {
  return { x: 0, y: 0, zoom: 1, manual: 1, goal: createBox(), descending: false, jumped: false };
}

/** A planet's box: its tallest terrain plus `pad`. Nothing for a body that is not there. */
function addBody(b: Box, inp: CameraInput, body: number, pad: number): void {
  if (body < 0 || body >= inp.system.bodies.length) return;
  addCircle(b, inp.bodies[4 * body], inp.bodies[4 * body + 1], inp.system.bodies[body].maxR + pad);
}

/** Every `every`th coast point within `nearU` of the lander, stopping at the first past it. */
function addNearCoast(b: Box, inp: CameraInput, cfg: CameraFeel): void {
  const c = inp.coast;
  if (c === null || c.count === 0) return;
  const lx = inp.lander.x;
  const ly = inp.lander.y;
  const r2 = cfg.coastNearU * cfg.coastNearU;
  const every = Math.max(1, Math.floor(cfg.coastEvery));
  for (let i = 0; i < c.count; i += every) {
    const x = c.points[2 * i];
    const y = c.points[2 * i + 1];
    const dx = x - lx;
    const dy = y - ly;
    if (dx * dx + dy * dy > r2) return;
    addCircle(b, x, y, cfg.coastPadU);
  }
}

/**
 * The descent view's hysteresis: it starts under `descentStartU` while closing faster than
 * `descentEnterVn`, and ends above a quarter more than that, or when opening faster than
 * `descentLeaveVn`.
 */
function updateDescending(cam: CameraState, d: Descent, cfg: CameraFeel): void {
  if (d.body < 0 || !Number.isFinite(d.height)) {
    cam.descending = false;
    return;
  }
  if (cam.descending) {
    if (d.height > cfg.descentStartU * 1.25 || d.vn < -cfg.descentLeaveVn) cam.descending = false;
  } else if (d.height < cfg.descentStartU && d.vn > cfg.descentEnterVn) {
    cam.descending = true;
  }
}

/**
 * The half-size of the descent view's box round the lander at `height`: `closeBoxU` for the last
 * `closeHeightU`, opening in a straight line to `flyLanderU` at `descentStartU`.
 */
export function descentBoxU(height: number, cfg: CameraFeel): number {
  const span = cfg.descentStartU - cfg.closeHeightU;
  const over = clamp(height - cfg.closeHeightU, 0, span);
  return span > 0
    ? cfg.closeBoxU + ((cfg.flyLanderU - cfg.closeBoxU) * over) / span
    : cfg.closeBoxU;
}

/**
 * This tick's goal box, written into `out` (which may be `cam.goal`). Also moves the descent
 * view's hysteresis. While a wreck's view holds, the goal is the one already in `cam.goal`.
 */
export function cameraGoal(cam: CameraState, inp: CameraInput, cfg: CameraFeel, out: Box): void {
  const l = inp.lander;
  if (inp.state === 'wrecked') {
    cam.descending = false;
    const holding = inp.wreckTicks * inp.h < cfg.wreckHoldSeconds;
    if (holding && !cam.goal.empty) {
      if (out !== cam.goal) copyBox(out, cam.goal);
      return;
    }
    clearBox(out);
    addBody(out, inp, inp.checkpointBody, cfg.padPlanetU);
    if (out.empty) addCircle(out, l.x, l.y, cfg.flyLanderU);
    return;
  }
  clearBox(out);
  if (inp.state === 'landed') {
    cam.descending = false;
    addBody(out, inp, l.body, cfg.padPlanetU);
    if (out.empty) addCircle(out, l.x, l.y, cfg.flyLanderU);
    return;
  }
  const d = inp.descent;
  updateDescending(cam, d, cfg);
  if (cam.descending) {
    const r = descentBoxU(d.height, cfg);
    addCircle(out, l.x, l.y, r);
    // The ground under the lander: towards the planet's centre, its height and its legs below.
    const k = 4 * d.body;
    const dx = inp.bodies[k] - l.x;
    const dy = inp.bodies[k + 1] - l.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > 0) {
      const down = d.height + inp.reachBelow;
      addCircle(out, l.x + (dx / len) * down, l.y + (dy / len) * down, r / 2);
    }
    return;
  }
  addCircle(out, l.x, l.y, cfg.flyLanderU);
  addNearCoast(out, inp, cfg);
  if (d.body >= 0 && d.height < cfg.nearBodyHeightU) addBody(out, inp, d.body, cfg.nearBodyPadU);
}

/** The zoom that fits `box` in the free area, times the manual multiplier, within the bounds. */
export function goalZoom(box: Box, vp: Viewport, manual: number, cfg: CameraFeel): number {
  const ins = vp.insets;
  const availW = Math.max(0, vp.w - ins.left - ins.right - 2 * cfg.edgePadPx);
  const availH = Math.max(0, vp.h - ins.top - ins.bottom - 2 * cfg.edgePadPx);
  const boxW = box.empty ? 0 : box.x1 - box.x0;
  const boxH = box.empty ? 0 : box.y1 - box.y0;
  const fitX = boxW > 0 ? availW / boxW : Infinity;
  const fitY = boxH > 0 ? availH / boxH : Infinity;
  const fit = Math.min(fitX, fitY);
  const m = clamp(manual, cfg.manualMin, cfg.manualMax);
  // An empty box or a screen with no room fits nothing: the closest zoom, never Infinity or 0.
  const z = Number.isFinite(fit) && fit > 0 ? fit * m : cfg.zoomMax;
  return clamp(z, cfg.zoomMin, cfg.zoomMax);
}

/**
 * Moves the view by as little as keeps the lander `pad` px inside the free area, so a manual zoom
 * above 1 or a goal that trails a fast lander never leaves it off the screen.
 */
function keepLander(cam: CameraState, inp: CameraInput, vp: Viewport, pad: number): void {
  if (inp.state === 'wrecked') return;
  const ins = vp.insets;
  const halfW = Math.max(0, (vp.w - ins.left - ins.right) / 2 - pad) / cam.zoom;
  const halfH = Math.max(0, (vp.h - ins.top - ins.bottom) / 2 - pad) / cam.zoom;
  const l = inp.lander;
  cam.x = clamp(cam.x, l.x - halfW, l.x + halfW);
  cam.y = clamp(cam.y, l.y - halfH, l.y + halfH);
}

/** One tick of the camera: the goal, then an ease of `dt` seconds towards it. */
export function stepCamera(
  cam: CameraState,
  inp: CameraInput,
  vp: Viewport,
  cfg: CameraFeel,
  dt: number,
): void {
  if (inp.respawned) {
    snapCamera(cam, inp, vp, cfg);
    cam.jumped = true;
    return;
  }
  cam.jumped = false;
  cameraGoal(cam, inp, cfg, cam.goal);
  const goal = cam.goal;
  const gz = goalZoom(goal, vp, cam.manual, cfg);
  if (!goal.empty) {
    const kp = 1 - exp(-cfg.posRate * dt);
    cam.x += ((goal.x0 + goal.x1) / 2 - cam.x) * kp;
    cam.y += ((goal.y0 + goal.y1) / 2 - cam.y) * kp;
  }
  const kz = 1 - exp(-cfg.zoomRate * dt);
  const lz = Math.log(cam.zoom);
  cam.zoom = exp(lz + (Math.log(gz) - lz) * kz);
  keepLander(cam, inp, vp, cfg.keepLanderPadPx);
}

/** Straight onto the goal, place and zoom: a new game, a respawn, a new viewport. */
export function snapCamera(
  cam: CameraState,
  inp: CameraInput,
  vp: Viewport,
  cfg: CameraFeel,
): void {
  cameraGoal(cam, inp, cfg, cam.goal);
  const goal = cam.goal;
  if (!goal.empty) {
    cam.x = (goal.x0 + goal.x1) / 2;
    cam.y = (goal.y0 + goal.y1) / 2;
  }
  cam.zoom = goalZoom(goal, vp, cam.manual, cfg);
  keepLander(cam, inp, vp, cfg.keepLanderPadPx);
}

/** The manual multiplier, clamped to its bounds. */
export function setManualZoom(cam: CameraState, manual: number, cfg: CameraFeel): void {
  if (!Number.isFinite(manual)) return;
  cam.manual = clamp(manual, cfg.manualMin, cfg.manualMax);
}

/** The screen point, px, where the camera draws the world point (x, y). */
export function worldToScreen(
  x: number,
  y: number,
  camX: number,
  camY: number,
  zoom: number,
  vp: Viewport,
  out: ScreenPoint,
): void {
  const ins = vp.insets;
  out.x = ins.left + (vp.w - ins.left - ins.right) / 2 + (x - camX) * zoom;
  out.y = ins.top + (vp.h - ins.top - ins.bottom) / 2 + (y - camY) * zoom;
}

function copyBox(dst: Box, src: Box): void {
  dst.x0 = src.x0;
  dst.y0 = src.y0;
  dst.x1 = src.x1;
  dst.y1 = src.y1;
  dst.empty = src.empty;
}
