import { Color, FillGradient, Graphics, Rectangle, type Renderer, type Texture } from 'pixi.js';

/** White, so a sprite's tint is the glow's colour. */
const WHITE = 0xffffff;

/** px of empty margin round the disc, so its edge is never cut off by the texture's frame. */
const MARGIN_PX = 1;

/**
 * The one soft glow every glow is a tinted sprite of (M4 contract I.3, decision 14): a white disc
 * of radius `px` whose alpha falls linearly from 1 at the centre to 0 at the edge. Made once per
 * app, so no system builds a gradient and a system change frees none. A sprite of it with anchor 0.5
 * and scale `r / px` puts the glow's edge at radius r. The caller destroys it with
 * `texture.destroy(true)` after the last sprite of it is gone.
 */
export function createGlowTexture(renderer: Renderer, px: number): Texture {
  // Every stop is set here, before the first draw: a gradient is rasterised once and never again.
  const gradient = new FillGradient({
    type: 'radial',
    center: { x: 0.5, y: 0.5 },
    innerRadius: 0,
    outerCenter: { x: 0.5, y: 0.5 },
    outerRadius: 0.5,
    textureSpace: 'local',
    colorStops: [
      { offset: 0, color: new Color(WHITE).setAlpha(1) },
      { offset: 1, color: new Color(WHITE).setAlpha(0) },
    ],
  });
  const stamp = new Graphics().circle(0, 0, px).fill(gradient);
  // Batched, the stamp's gradient never enters PixiJS's shared cache of texture bind groups,
  // whose cached group would warn when the gradient is destroyed below (I.4). Under 'auto' a
  // shape with many vertices is drawn unbatched, so the mode is set rather than left to size.
  stamp.context.batchMode = 'batch';
  const texture = renderer.generateTexture({
    target: stamp,
    frame: new Rectangle(
      -px - MARGIN_PX,
      -px - MARGIN_PX,
      2 * (px + MARGIN_PX),
      2 * (px + MARGIN_PX),
    ),
    antialias: true,
  });
  // The stamp and its gradient are needed only to draw the texture once.
  stamp.destroy({ context: true });
  gradient.destroy();
  return texture;
}
