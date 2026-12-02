import { Color, Container, FillGradient, Graphics, Sprite, type Texture } from 'pixi.js';
import { PHYSICS_STEP_SECONDS } from '../core/config';
import { RENDER } from '../core/feel';
import { sin, TAU } from '../core/maths';
import { createRng, nextFloat } from '../core/rng';
import { THEME } from './theme';

/**
 * The sky behind the world, in screen px: three soft colour blobs laid out on resize, and three
 * layers of stars that drift against the camera at their own parallax and twinkle. It holds no
 * gameplay state.
 */
export interface BackgroundView {
  readonly root: Container;
  /** Lays the blobs and the star pools out for a screen of `w` by `h` CSS px. */
  resize(w: number, h: number): void;
  /** Moves the stars for the camera at (camX, camY) in u, and twinkles them at `tick`. */
  update(camX: number, camY: number, tick: number): void;
  destroy(): void;
}

/** One layer of stars. Each star repeats on a square tile of `RENDER.starTilePx`. */
interface StarLayer {
  readonly root: Container;
  readonly parallax: number;
  readonly count: number;
  /** Per star: place on the tile (0 to 1), alpha, twinkle phase (rad) and sprite scale. */
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly alpha: Float64Array;
  readonly phase: Float64Array;
  readonly scale: Float64Array;
  /** Pooled copies, star-major: star i's copies are sprites[i * copies ... (i + 1) * copies - 1]. */
  readonly sprites: Sprite[];
  /** Tiles across and down the screen, as laid out by the last resize. */
  cols: number;
  rows: number;
}

/** The positive remainder, so a star that drifts off one edge comes back on the other. */
const wrap = (v: number, m: number): number => ((v % m) + m) % m;

function createLayer(index: number): StarLayer {
  const count = RENDER.starCounts[index];
  const rng = createRng(RENDER.starSeed + index);
  const layer: StarLayer = {
    root: new Container({ label: `stars ${index}` }),
    parallax: RENDER.starParallax[index],
    count,
    x: new Float64Array(count),
    y: new Float64Array(count),
    alpha: new Float64Array(count),
    phase: new Float64Array(count),
    scale: new Float64Array(count),
    sprites: [],
    cols: 0,
    rows: 0,
  };
  for (let i = 0; i < count; i++) {
    layer.x[i] = nextFloat(rng);
    layer.y[i] = nextFloat(rng);
    const diameter = RENDER.starSizePx + nextFloat(rng) * RENDER.starSizeSpanPx[index];
    // The dot texture is a disc of radius dotTexturePx, so this scale gives the diameter.
    layer.scale[i] = diameter / 2 / RENDER.dotTexturePx;
    layer.alpha[i] = RENDER.starAlphaMin + nextFloat(rng) * RENDER.starAlphaSpan;
    layer.phase[i] = nextFloat(rng) * TAU;
  }
  // The sprite pool starts empty and grows on resize: the screen decides how many copies a star needs.
  return layer;
}

/**
 * Builds the background once per app. `dot` is the renderer's shared dot texture (I.3), a white
 * disc of radius `RENDER.dotTexturePx`, tinted here to the ink colour. Call `resize` before the
 * first `update`.
 */
export function createBackground(dot: Texture): BackgroundView {
  const root = new Container({ label: 'background' });

  // Each blob fades from its colour at its alpha to the same colour at none. 'local' space maps
  // the gradient onto each circle's own bounds, so one gradient serves every screen size.
  const gradients = RENDER.blobs.map(
    ([, , , colour, alpha]) =>
      new FillGradient({
        type: 'radial',
        center: { x: 0.5, y: 0.5 },
        innerRadius: 0,
        outerCenter: { x: 0.5, y: 0.5 },
        outerRadius: 0.5,
        textureSpace: 'local',
        colorStops: [
          { offset: 0, color: new Color(colour).setAlpha(alpha) },
          { offset: 1, color: new Color(colour).setAlpha(0) },
        ],
      }),
  );
  const blobs = new Graphics({ label: 'blobs' });
  // Batched, the blobs are drawn through the batcher, whose WebGL path binds textures directly.
  // Unbatched (a large shape under 'auto'), PixiJS keeps each gradient's texture in a bind group
  // it caches for the life of the page, and destroying the gradient then warns once for its
  // source and once for its sampler: the six teardown warnings of the M3 review (M4 contract I.4).
  blobs.context.batchMode = 'batch';
  root.addChild(blobs);

  const layers = RENDER.starCounts.map((_, i) => createLayer(i));
  for (const layer of layers) root.addChild(layer.root);

  let width = 0;
  let height = 0;

  return {
    root,

    resize(w: number, h: number): void {
      width = w;
      height = h;
      // One of the three redraws I.6 allows in the frame path, and only on a resize.
      blobs.clear();
      const side = Math.max(w, h);
      RENDER.blobs.forEach(([fx, fy, radiusFrac], i) => {
        blobs.circle(fx * w, fy * h, radiusFrac * side).fill(gradients[i]);
      });

      const tile = RENDER.starTilePx;
      for (const layer of layers) {
        // A star's first copy is within one tile of the top left corner, so this many tiles
        // across and down always reach the far edges.
        layer.cols = Math.max(1, Math.ceil(w / tile));
        layer.rows = Math.max(1, Math.ceil(h / tile));
        const copies = layer.cols * layer.rows;
        const needed = layer.count * copies;
        while (layer.sprites.length < needed) {
          const sprite = new Sprite({ texture: dot, anchor: 0.5, tint: THEME.ink });
          layer.sprites.push(sprite);
          layer.root.addChild(sprite);
        }
        for (let i = 0; i < layer.count; i++) {
          for (let k = 0; k < copies; k++) layer.sprites[i * copies + k].scale.set(layer.scale[i]);
        }
        for (let k = needed; k < layer.sprites.length; k++) layer.sprites[k].visible = false;
      }
    },

    update(camX: number, camY: number, tick: number): void {
      const tile = RENDER.starTilePx;
      const t = tick * PHYSICS_STEP_SECONDS;
      const twinkle = RENDER.starTwinkle;
      for (const layer of layers) {
        const ox = -camX * layer.parallax;
        const oy = -camY * layer.parallax;
        const copies = layer.cols * layer.rows;
        for (let i = 0; i < layer.count; i++) {
          const x0 = wrap(layer.x[i] * tile + ox, tile);
          const y0 = wrap(layer.y[i] * tile + oy, tile);
          const alpha =
            layer.alpha[i] *
            (1 - twinkle + twinkle * sin(TAU * RENDER.starTwinkleHz * t + layer.phase[i]));
          let k = i * copies;
          for (let c = 0; c < layer.cols; c++) {
            const x = x0 + c * tile;
            for (let r = 0; r < layer.rows; r++, k++) {
              const y = y0 + r * tile;
              const sprite = layer.sprites[k];
              sprite.visible = x < width && y < height;
              sprite.position.set(x, y);
              sprite.alpha = alpha;
            }
          }
        }
      }
    },

    destroy(): void {
      // The dot texture is the renderer's, so the sprites leave it alone. The blobs' context is
      // their own, and each gradient owns the texture it was rasterised into.
      root.destroy({ children: true, context: true });
      for (const gradient of gradients) gradient.destroy();
    },
  };
}
