import { Container, Sprite, SmoothGraphics, type Texture } from 'pixi.js';
import { RENDER } from '../core/feel';
import type { Coast } from '../core/predict';
import { layoutDots } from './dotLayout';
import { THEME } from './theme';

/** Coast.end: the line met ground, and a wreck that is not ground (a star). */
const END_GROUND = 1;
const END_WRECK = 2;

/**
 * The coast line in the world layer (lifted from Planet Golf's prediction view): pooled sprites of
 * the shared dot texture placed by layoutDots, fading along the line, and a mark at its end, a
 * ring where it meets ground and a cross where it meets a star. Everything is built once, so a
 * frame only moves, scales and fades what is already there.
 */
export interface PredictionView {
  readonly root: Container;
  /** Shows `coast` at `zoom` px per u, relative to the camera's origin (ox, oy). */
  update(coast: Coast, zoom: number, ox: number, oy: number): void;
  hide(): void;
  destroy(): void;
}

/**
 * `maxDots` sprites are made up front from `dot`, the renderer's shared texture, which this view
 * never destroys. Throws RangeError unless `maxDots` is a whole number >= 0.
 */
export function createPredictionView(maxDots: number, dot: Texture): PredictionView {
  if (!(Number.isInteger(maxDots) && maxDots >= 0)) {
    throw new RangeError(`maxDots must be a whole number >= 0, got ${String(maxDots)}`);
  }
  const root = new Container({ label: 'coast' });
  const dotsLayer = new Container({ label: 'dots' });
  const sprites: Sprite[] = [];
  for (let i = 0; i < maxDots; i += 1) {
    const sprite = new Sprite({ texture: dot, anchor: 0.5, tint: THEME.ink, visible: false });
    sprites.push(sprite);
    dotsLayer.addChild(sprite);
  }
  const scratch = new Float64Array(2 * maxDots);

  // The end marks are drawn in px about the origin and scaled by 1 / zoom. Their strokes are
  // pixel lines, so the scale changes their size and never their width.
  const ground = new SmoothGraphics()
    .circle(0, 0, RENDER.endRingPx)
    .stroke({ width: RENDER.endLinePx, color: THEME.ink, pixelLine: true });
  ground.label = 'ground';
  const c = RENDER.endCrossPx;
  const wreck = new SmoothGraphics()
    .moveTo(-c, -c)
    .lineTo(c, c)
    .moveTo(c, -c)
    .lineTo(-c, c)
    .stroke({ width: RENDER.endLinePx, color: THEME.flag, pixelLine: true });
  wreck.label = 'wreck';
  ground.visible = false;
  wreck.visible = false;
  root.addChild(dotsLayer, ground, wreck);

  /** Dots shown on the last update, so a shorter line hides only the ones it no longer uses. */
  let shown = 0;

  return {
    root,

    update(coast: Coast, zoom: number, ox: number, oy: number): void {
      root.visible = true;
      const k = layoutDots(
        coast.points,
        coast.count,
        coast.breaks,
        coast.breakCount,
        RENDER.dotSpacingPx / zoom,
        scratch,
        maxDots,
      );
      const scale = RENDER.dotRadiusPx / RENDER.dotTexturePx / zoom;
      for (let i = 0; i < k; i += 1) {
        const sprite = sprites[i];
        sprite.visible = true;
        sprite.position.set(scratch[2 * i] - ox, scratch[2 * i + 1] - oy);
        sprite.scale.set(scale);
        sprite.alpha = RENDER.coastAlpha * (1 - (RENDER.dotFade * i) / k);
      }
      for (let i = k; i < shown; i += 1) sprites[i].visible = false;
      shown = k;

      ground.visible = false;
      wreck.visible = false;
      const mark = coast.end === END_GROUND ? ground : coast.end === END_WRECK ? wreck : null;
      if (mark !== null && coast.count > 0) {
        const n = coast.count - 1;
        mark.visible = true;
        mark.position.set(coast.points[2 * n] - ox, coast.points[2 * n + 1] - oy);
        mark.scale.set(1 / zoom);
      }
    },

    hide(): void {
      root.visible = false;
    },

    destroy(): void {
      // The dot texture is shared, so only the Graphics contexts go with the views.
      root.destroy({ children: true, context: true });
    },
  };
}
