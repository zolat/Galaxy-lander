import { SmoothGraphics, Sprite, type Texture } from 'pixi.js';
import { RENDER } from '../core/feel';
import { cos, DEG, sin, TAU } from '../core/maths';

/**
 * A soft glow centred on its parent's origin: a sprite of the shared glow texture (glowTexture.ts)
 * tinted `tint`, at `alpha`, scaled so the texture's edge falls at `edgeU`.
 */
export function createGlowSprite(
  glow: Texture,
  tint: number,
  alpha: number,
  edgeU: number,
): Sprite {
  const sprite = new Sprite({ texture: glow, anchor: 0.5, tint, alpha });
  sprite.scale.set(edgeU / RENDER.glowTexturePx);
  return sprite;
}

/** A ring of radius `r`, its stroke a pixel line so it keeps its width at every zoom and scale. */
export function createRing(r: number, width: number, color: number, alpha: number): SmoothGraphics {
  return new SmoothGraphics().circle(0, 0, r).stroke({ width, color, alpha, pixelLine: true });
}

/**
 * `count` arcs of `spanDeg` each, spaced evenly round a circle of radius `r` from angle 0, in one
 * stroke. Each arc starts with a moveTo to its first point: arc continues the current path, as on
 * a canvas, so arcs with no moveTo between them are joined by straight lines across the ring.
 * Built at the world radius, since an arc's segment count follows the radius it is built at.
 */
export function createArcs(
  r: number,
  count: number,
  spanDeg: number,
  width: number,
  color: number,
  alpha: number,
): SmoothGraphics {
  const g = new SmoothGraphics();
  const span = spanDeg * DEG;
  for (let i = 0; i < count; i += 1) {
    const a = (TAU * i) / count;
    g.moveTo(r * cos(a), r * sin(a)).arc(0, 0, r, a, a + span);
  }
  return g.stroke({ width, color, alpha, pixelLine: true });
}
