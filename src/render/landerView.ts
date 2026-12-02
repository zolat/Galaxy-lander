import { Container, Graphics, SmoothGraphics } from 'pixi.js';
import type { Tuning } from '../core/config';
import { RENDER } from '../core/feel';
import { createFlameView } from './flameView';
import { landerDrawing, landerRotation } from './landerShape';
import { THEME } from './theme';
import { minScale } from './viewMaths';

/** The descent stage's foil: a muted gold, apart from the bright amber that means fuel. */
const FOIL = 0xc9a46a;
/** The engine bell: a darker chalk. */
const BELL = 0x8f86b0;
/** The window's glass. */
const GLASS = 0x2b1d52;
/** The foot pads' outline alpha. */
const PAD_OUTLINE_ALPHA = 0.45;

/**
 * The placeholder lander (docs/05, Look), drawn in code from render/landerShape.ts in its own
 * frame and placed once a frame by position and rotation: a faceted cabin with a window off to
 * one side, on a foil descent stage, an engine bell beneath, and two splayed legs on dish pads.
 * Every solid part lies inside one of the core's three collision discs, and the pads' undersides
 * touch the bottom of the foot discs, so what looks like touching is touching. The tank is read
 * from the HUD's fuel bar; the flame shows the burn.
 */
export interface LanderView {
  readonly root: Container;
  /**
   * Draws the lander at (x, y), relative to the camera's origin, at `heading`; `throttle` is the
   * last tick's burn (0 to 8) and `tick` the world tick for the flicker.
   */
  update(x: number, y: number, heading: number, zoom: number, throttle: number, tick: number): void;
  hide(): void;
  destroy(): void;
}

export function createLanderView(tuning: Tuning): LanderView {
  const root = new Container({ label: 'lander' });
  const d = landerDrawing(tuning);
  const outline = { width: RENDER.landerOutlinePx, color: THEME.dark, pixelLine: true };

  const flame = createFlameView(d.mouthY);

  const legs = new Graphics();
  for (const s of d.struts) {
    legs
      .moveTo(s.x0, s.y0)
      .lineTo(s.x1, s.y1)
      .stroke({ width: s.width, color: THEME.dim, cap: 'round' });
  }

  const body = new SmoothGraphics()
    .poly(d.bell.slice())
    .fill(BELL)
    .stroke(outline)
    .poly(d.stage.slice())
    .fill(FOIL)
    .stroke(outline)
    .moveTo(d.panel[0], d.panel[1])
    .lineTo(d.panel[2], d.panel[3])
    .stroke({ width: RENDER.landerOutlinePx, color: THEME.dark, alpha: 0.5, pixelLine: true })
    .poly(d.cabin.slice())
    .fill(THEME.ink)
    .stroke(outline)
    .poly(d.window.slice())
    .fill(GLASS);

  const pads = new SmoothGraphics();
  // A soft outline: a full-strength one round the dish's curve read as a crescent.
  for (const pad of d.pads) {
    pads
      .poly(pad.slice())
      .fill(THEME.dim)
      .stroke({ ...outline, alpha: PAD_OUTLINE_ALPHA });
  }

  root.addChild(flame.root, legs, pads, body);
  root.visible = false;

  return {
    root,
    update(x, y, heading, zoom, throttle, tick): void {
      root.visible = true;
      root.position.set(x, y);
      root.rotation = landerRotation(heading);
      root.scale.set(minScale(RENDER.landerMinPx, 2 * tuning.reach, zoom));
      flame.update(throttle, tick);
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
