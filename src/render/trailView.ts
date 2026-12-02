import { Container, Sprite, Texture } from 'pixi.js';
import { RENDER } from '../core/feel';
import { trailAt, type Trail } from '../game/trail';
import type { ScreenPoint } from '../game/types';
import { THEME } from './theme';

/**
 * The lander's trail in the world layer (lifted from Planet Golf): one pooled sprite of the white
 * texture per segment, stretched along it, wider and brighter towards the lander. Nothing is
 * redrawn: a frame only moves, turns, scales and fades the sprites.
 */
export interface TrailView {
  readonly root: Container;
  /** The number of trail samples the pool was built for. */
  readonly capacity: number;
  /**
   * Draws `trail` at `zoom`, relative to the camera's origin (ox, oy). With `join` (flying) the
   * newest sample is joined to the drawn lander at (lx, ly), unless a break is waiting.
   */
  update(
    trail: Trail,
    zoom: number,
    ox: number,
    oy: number,
    join: boolean,
    lx: number,
    ly: number,
  ): void;
  destroy(): void;
}

/** Builds `capacity` sprites. Throws RangeError unless `capacity` is a whole number >= 1. */
export function createTrailView(capacity: number): TrailView {
  if (!(Number.isInteger(capacity) && capacity >= 1)) {
    throw new RangeError(`capacity must be a whole number >= 1, got ${String(capacity)}`);
  }
  const root = new Container({ label: 'trail' });
  const sprites: Sprite[] = [];
  for (let i = 0; i < capacity; i += 1) {
    // Anchored at the middle of its left edge, so position is the segment's first point and
    // scale.x its length.
    const sprite = new Sprite({
      texture: Texture.WHITE,
      anchor: { x: 0, y: 0.5 },
      tint: THEME.ink,
      visible: false,
    });
    sprites.push(sprite);
    root.addChild(sprite);
  }
  const a: ScreenPoint = { x: 0, y: 0 };
  const b: ScreenPoint = { x: 0, y: 0 };
  let shown = 0;

  /** Lays sprite `slot` from a to b, as segment `i` of a trail drawn in `count` steps. */
  const place = (slot: number, i: number, count: number, zoom: number): void => {
    const sprite = sprites[slot];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const f = i / count;
    sprite.visible = true;
    sprite.position.set(a.x, a.y);
    sprite.rotation = Math.atan2(dy, dx);
    sprite.scale.set(
      Math.sqrt(dx * dx + dy * dy),
      (RENDER.trailMinPx + RENDER.trailSpanPx * f) / Math.max(zoom, RENDER.trailZoomFloor),
    );
    sprite.alpha = RENDER.trailAlpha * f;
  };

  return {
    root,
    capacity,

    update(trail, zoom, ox, oy, join, lx, ly): void {
      const count = Math.min(trail.count, capacity);
      let used = 0;
      if (count >= 1) {
        trailAt(trail, 0, a);
        a.x -= ox;
        a.y -= oy;
        for (let i = 1; i < count; i += 1) {
          const breaks = trailAt(trail, i, b);
          b.x -= ox;
          b.y -= oy;
          // Segment i joins samples i - 1 and i, unless sample i starts a run.
          if (!breaks) {
            place(used, i, count, zoom);
            used += 1;
          }
          a.x = b.x;
          a.y = b.y;
        }
        if (join && !trail.nextBreak && used < capacity) {
          b.x = lx - ox;
          b.y = ly - oy;
          place(used, count, count, zoom);
          used += 1;
        }
      }
      for (let i = used; i < shown; i += 1) sprites[i].visible = false;
      shown = used;
    },

    destroy(): void {
      // Texture.WHITE is shared: only the sprites go.
      root.destroy({ children: true });
    },
  };
}
