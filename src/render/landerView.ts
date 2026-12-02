import { Container, Graphics, SmoothGraphics } from 'pixi.js';
import type { Tuning } from '../core/config';
import { FEEL, RENDER } from '../core/feel';
import { PI, TAU } from '../core/maths';
import { createFlameView } from './flameView';
import { landerRotation, localParts } from './landerShape';
import { THEME } from './theme';
import { minScale } from './viewMaths';

/** The hull's window: its centre's share of the hull radius above the centre, and its radius. */
const WINDOW_UP = 0.18;
const WINDOW_R = 0.4;
/** Where a leg leaves the hull, as shares of the hull radius across and down. */
const LEG_ROOT_X = 0.55;
const LEG_ROOT_Y = 0.55;
/** The bell's colour: a darker chalk, so the hull reads first. */
const BELL = 0x8f86b0;
/** The window's glass. */
const GLASS = 0x2b1d52;
/** Fuel shares between redraws of the arc. */
const ARC_STEPS = 200;

/**
 * The placeholder lander (docs/05, Look), drawn in code in its own frame and placed once a frame
 * by position and rotation. The hull and the two feet are exactly the core's three discs
 * (render/landerShape.ts), so what looks like touching is touching. The legs and the engine bell
 * sit inside their reach. A fuel arc round the hull shows the tank, and the flame its burn.
 */
export interface LanderView {
  readonly root: Container;
  /**
   * Draws the lander at (x, y), relative to the camera's origin, at `heading`; `fuel` is the tank's
   * share, `throttle` the last tick's burn (0 to 8) and `tick` the world tick for the flicker.
   */
  update(
    x: number,
    y: number,
    heading: number,
    zoom: number,
    fuel: number,
    throttle: number,
    tick: number,
  ): void;
  hide(): void;
  destroy(): void;
}

export function createLanderView(tuning: Tuning): LanderView {
  const root = new Container({ label: 'lander' });
  const parts = new Float64Array(6);
  localParts(tuning, parts);
  const hullR = tuning.hullR;
  const footR = tuning.footR;
  const outline = { width: RENDER.landerOutlinePx, color: THEME.dark, pixelLine: true };

  const flame = createFlameView();

  const legs = new Graphics();
  for (const side of [-1, 1]) {
    const fx = side < 0 ? parts[2] : parts[4];
    const fy = side < 0 ? parts[3] : parts[5];
    legs
      .moveTo(side * hullR * LEG_ROOT_X, hullR * LEG_ROOT_Y)
      .lineTo(fx, fy)
      .stroke({ width: RENDER.landerLegU, color: THEME.dim, cap: 'round' });
  }

  const bell = new SmoothGraphics()
    .poly([
      -RENDER.bellTopHalfU,
      RENDER.bellTopU,
      RENDER.bellTopHalfU,
      RENDER.bellTopU,
      RENDER.bellBottomHalfU,
      RENDER.bellBottomU,
      -RENDER.bellBottomHalfU,
      RENDER.bellBottomU,
    ])
    .fill(BELL)
    .stroke(outline);

  const feet = new SmoothGraphics()
    .circle(parts[2], parts[3], footR)
    .fill(THEME.dim)
    .stroke(outline)
    .circle(parts[4], parts[5], footR)
    .fill(THEME.dim)
    .stroke(outline);

  const hull = new SmoothGraphics()
    .circle(parts[0], parts[1], hullR)
    .fill(THEME.ink)
    .stroke(outline)
    .circle(0, -hullR * WINDOW_UP, hullR * WINDOW_R)
    .fill(GLASS);

  const arcR = hullR + RENDER.fuelArcGapU + RENDER.fuelArcU / 2;
  const track = new SmoothGraphics()
    .circle(0, 0, arcR)
    .stroke({ width: RENDER.fuelArcU, color: THEME.ink, alpha: RENDER.fuelTrackAlpha });
  const arc = new SmoothGraphics();

  root.addChild(flame.root, legs, bell, feet, hull, track, arc);
  root.visible = false;

  /** The arc as last drawn, in ARC_STEPS steps, and whether it was low; -1 before the first. */
  let drawnStep = -1;
  let drawnLow = false;

  const drawArc = (fuel: number): void => {
    const f = Math.min(1, Math.max(0, Number.isFinite(fuel) ? fuel : 0));
    const step = Math.round(f * ARC_STEPS);
    const low = f < FEEL.hud.fuelLowFrac;
    if (step === drawnStep && low === drawnLow) return;
    drawnStep = step;
    drawnLow = low;
    arc.clear();
    if (step === 0) return;
    // From the top of the hull, clockwise, as a gauge reads.
    const start = -PI / 2;
    arc
      .moveTo(arcR * Math.cos(start), arcR * Math.sin(start))
      .arc(0, 0, arcR, start, start + (TAU * step) / ARC_STEPS)
      .stroke({ width: RENDER.fuelArcU, color: low ? THEME.flag : THEME.fuel, cap: 'round' });
  };

  return {
    root,
    update(x, y, heading, zoom, fuel, throttle, tick): void {
      root.visible = true;
      root.position.set(x, y);
      root.rotation = landerRotation(heading);
      root.scale.set(minScale(RENDER.landerMinPx, 2 * tuning.reach, zoom));
      flame.update(throttle, tick);
      drawArc(fuel);
    },
    hide(): void {
      root.visible = false;
    },
    destroy(): void {
      flame.destroy();
      root.destroy({ children: true, context: true });
    },
  };
}
