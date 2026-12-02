import { describe, expect, it } from 'vitest';
import { bodiesAt, createBodies } from '../../src/core/bodies';
import { DEFAULT_TUNING } from '../../src/core/config';
import { FEEL } from '../../src/core/feel';
import { createLander } from '../../src/core/lander';
import type { Descent } from '../../src/core/readout';
import { Status, Surface } from '../../src/core/types';
import {
  createCamera,
  descentBoxU,
  goalZoom,
  setManualZoom,
  snapCamera,
  stepCamera,
  worldToScreen,
} from '../../src/game/camera';
import type { Box, CameraInput, CameraState } from '../../src/game/camera';
import type { Viewport } from '../../src/game/types';
import { compileFile, HOME_FILE } from '../core/helpers';

/*
 * The camera's goal for each state (docs/05, Camera) and its easing: the planet when landed, the
 * lander with the near coast line and the planet when low in flight, the descent view tightening
 * to a close view, the wreck's hold, the zoom in log space, and the lander always kept on screen.
 */

const system = compileFile(HOME_FILE);
const tuning = DEFAULT_TUNING;
const cfg = FEEL.camera;
const h = tuning.h;
const pip = system.bodies[0];
const VP: Viewport = { w: 1280, h: 800, insets: { top: 48, right: 0, bottom: 116, left: 0 } };

function descent(height: number, vn: number): Descent {
  return {
    body: 0,
    height,
    vn,
    vt: 0,
    tilt: 0,
    surface: Surface.rock,
    limitVn: 22,
    limitVt: 12,
    limitTilt: 0.2,
  };
}

/** A lander `height` u above Pip's top (its feet that high above the nominal radius). */
function input(state: CameraInput['state'], height: number, vn = 0): CameraInput {
  const bodies = createBodies(system);
  bodiesAt(system, tuning, 0, bodies);
  const lander = createLander();
  lander.x = 0;
  lander.y = -(pip.R + height + tuning.footY + tuning.footR);
  lander.status = state === 'landed' ? Status.landed : Status.flying;
  lander.body = state === 'landed' ? 0 : -1;
  return {
    state,
    system,
    bodies,
    lander,
    coast: null,
    descent: descent(height, vn),
    reachBelow: tuning.footY + tuning.footR,
    checkpointBody: 0,
    wreckTicks: 0,
    h,
    respawned: false,
  };
}

function size(b: Box): number {
  return Math.max(b.x1 - b.x0, b.y1 - b.y0);
}

function settle(cam: CameraState, inp: CameraInput, ticks = 1200): void {
  for (let i = 0; i < ticks; i += 1) stepCamera(cam, inp, VP, cfg, h);
}

describe('the camera goal', () => {
  it('frames the planet the lander stands on, with margin, when landed', () => {
    const cam = createCamera();
    snapCamera(cam, input('landed', 0), VP, cfg);
    const r = pip.maxR + cfg.padPlanetU;
    expect(cam.goal).toEqual({ x0: -r, y0: -r, x1: r, y1: r, empty: false });
    expect(cam.x).toBeCloseTo(0, 9);
    expect(cam.y).toBeCloseTo(0, 9);
    // The planet and its margin fill the free area's height.
    const freeH = VP.h - VP.insets.top - VP.insets.bottom - 2 * cfg.edgePadPx;
    expect(cam.zoom).toBeCloseTo(freeH / (2 * r), 9);
  });

  it('frames the lander, and the planet too while low, in flight', () => {
    const cam = createCamera();
    snapCamera(cam, input('flying', 400, -5), VP, cfg);
    expect(size(cam.goal)).toBeCloseTo(2 * cfg.flyLanderU, 9);
    snapCamera(cam, input('flying', 200, -5), VP, cfg);
    expect(cam.goal.y1).toBeCloseTo(pip.maxR + cfg.nearBodyPadU, 9);
  });

  it('tightens as height falls while closing on the ground, to the close view', () => {
    expect(descentBoxU(cfg.closeHeightU / 2, cfg)).toBe(cfg.closeBoxU);
    expect(descentBoxU(cfg.closeHeightU, cfg)).toBe(cfg.closeBoxU);
    expect(descentBoxU(cfg.descentStartU, cfg)).toBeCloseTo(cfg.flyLanderU, 9);
    const zooms: number[] = [];
    for (const height of [140, 100, 60, 30, 10]) {
      const cam = createCamera();
      snapCamera(cam, input('flying', height, 10), VP, cfg);
      expect(cam.descending).toBe(true);
      zooms.push(cam.zoom);
    }
    for (let i = 1; i < zooms.length; i += 1) expect(zooms[i]).toBeGreaterThan(zooms[i - 1]);
    // The last 40 u hold the box round the lander, and only the ground below it moves in: the
    // view changes by less than a fifth there.
    expect(zooms[4] / zooms[3]).toBeLessThan(1.2);
    // The close view shows the lander a good size: its feet span at least 60 px at 1280 by 800.
    expect(2 * (tuning.footX + tuning.footR) * zooms[4]).toBeGreaterThan(60);
  });

  it('keeps the descent view through a hover, and leaves it on a climb', () => {
    const cam = createCamera();
    snapCamera(cam, input('flying', 100, 10), VP, cfg);
    expect(cam.descending).toBe(true);
    // A hover, slightly opening: still the descent view.
    snapCamera(cam, input('flying', 100, -2), VP, cfg);
    expect(cam.descending).toBe(true);
    // A climb away.
    snapCamera(cam, input('flying', 100, -20), VP, cfg);
    expect(cam.descending).toBe(false);
    // Lifting off: opening, so not the descent view, however low.
    const lift = createCamera();
    snapCamera(lift, input('flying', 5, -10), VP, cfg);
    expect(lift.descending).toBe(false);
  });

  it('holds the wreck view, then goes to the checkpoint planet', () => {
    const cam = createCamera();
    const inp = input('flying', 30, 20);
    snapCamera(cam, inp, VP, cfg);
    const held = { ...cam.goal };
    const wreck: CameraInput = { ...inp, state: 'wrecked', wreckTicks: 1 };
    stepCamera(cam, wreck, VP, cfg, h);
    expect(cam.goal).toEqual(held);
    const later: CameraInput = {
      ...wreck,
      wreckTicks: Math.ceil(cfg.wreckHoldSeconds / h) + 1,
    };
    stepCamera(cam, later, VP, cfg, h);
    const r = pip.maxR + cfg.padPlanetU;
    expect(cam.goal).toEqual({ x0: -r, y0: -r, x1: r, y1: r, empty: false });
  });
});

describe('the camera ease', () => {
  it('eases the zoom in log space at zoomRate', () => {
    const cam = createCamera();
    const inp = input('landed', 0);
    snapCamera(cam, inp, VP, cfg);
    const goal = cam.zoom;
    cam.zoom = goal * 4;
    stepCamera(cam, inp, VP, cfg, h);
    const k = Math.exp(-cfg.zoomRate * h);
    expect(Math.log(cam.zoom / goal)).toBeCloseTo(Math.log(4) * k, 9);
    settle(cam, inp);
    expect(cam.zoom).toBeCloseTo(goal, 6);
  });

  it('moves straight to the goal on a respawn, and says it jumped', () => {
    const cam = createCamera();
    cam.x = 5000;
    cam.zoom = 0.1;
    const inp = { ...input('landed', 0), respawned: true };
    stepCamera(cam, inp, VP, cfg, h);
    expect(cam.jumped).toBe(true);
    expect(cam.x).toBeCloseTo(0, 9);
    stepCamera(cam, { ...inp, respawned: false }, VP, cfg, h);
    expect(cam.jumped).toBe(false);
  });

  it('keeps the lander inside the free area at any manual zoom', () => {
    const cam = createCamera();
    setManualZoom(cam, 100, cfg);
    expect(cam.manual).toBe(cfg.manualMax);
    setManualZoom(cam, Number.NaN, cfg);
    expect(cam.manual).toBe(cfg.manualMax);
    const inp = input('flying', 400, -5);
    // The lander far off to one side of where the camera is.
    cam.x = 3000;
    cam.y = 3000;
    stepCamera(cam, inp, VP, cfg, h);
    const p = { x: 0, y: 0 };
    worldToScreen(inp.lander.x, inp.lander.y, cam.x, cam.y, cam.zoom, VP, p);
    expect(p.x).toBeGreaterThanOrEqual(cfg.keepLanderPadPx - 1e-6);
    expect(p.x).toBeLessThanOrEqual(VP.w - cfg.keepLanderPadPx + 1e-6);
    expect(p.y).toBeGreaterThanOrEqual(VP.insets.top + cfg.keepLanderPadPx - 1e-6);
    expect(p.y).toBeLessThanOrEqual(VP.h - VP.insets.bottom - cfg.keepLanderPadPx + 1e-6);
  });

  it('fits nothing to the closest zoom, never Infinity or 0', () => {
    const empty: Box = { x0: 0, y0: 0, x1: 0, y1: 0, empty: true };
    expect(goalZoom(empty, VP, 1, cfg)).toBe(cfg.zoomMax);
    const tiny: Viewport = { w: 10, h: 10, insets: { top: 48, right: 0, bottom: 116, left: 0 } };
    const box: Box = { x0: -10, y0: -10, x1: 10, y1: 10, empty: false };
    expect(goalZoom(box, tiny, 1, cfg)).toBe(cfg.zoomMax);
  });
});
