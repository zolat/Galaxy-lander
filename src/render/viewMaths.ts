/**
 * The pure numbers the code-drawn views share: the glows of stars, black holes, atmospheres and
 * gates (lifted from Planet Golf), and the camera fit of a system's view box. No PixiJS here, so
 * tests/render/glow.test.ts and tests/render/viewMaths.test.ts run them in Node.
 */

/** Where a passage's flash ring is at one moment. */
export interface WarpFlash {
  on: boolean;
  /** Times the gate's radius. */
  scale: number;
  alpha: number;
}

/**
 * The sprite alpha that puts an atmosphere's glow at `alphaAtSurface` where it meets the planet.
 * The glow texture falls off linearly from 1 at its centre to 0 at its edge, and its edge is laid
 * at `atmoTop`, so at radius R the texture holds `1 - R / atmoTop` and the sprite's alpha makes up
 * the rest. Capped at 1: a sprite alpha cannot go higher, so a very thin atmosphere is fainter.
 */
export function atmosphereAlpha(R: number, atmoTop: number, alphaAtSurface: number): number {
  const left = 1 - R / atmoTop;
  return left > 0 ? Math.min(1, alphaAtSurface / left) : 1;
}

/**
 * The flash that marks a wormhole passage, `seconds` after it: on while
 * `0 <= seconds < warpFlashSeconds`, growing from the gate's radius to `warpFlashGrowFrac` times
 * it as its alpha falls from 1 to 0. Off, it is scale 1 and alpha 0. Writes `out` when given, so
 * the frame path allocates nothing; otherwise returns a new object.
 */
export function flashAt(
  seconds: number,
  cfg: { readonly warpFlashSeconds: number; readonly warpFlashGrowFrac: number },
  out: WarpFlash = { on: false, scale: 1, alpha: 0 },
): Readonly<WarpFlash> {
  const span = cfg.warpFlashSeconds;
  if (!(seconds >= 0 && seconds < span)) {
    out.on = false;
    out.scale = 1;
    out.alpha = 0;
    return out;
  }
  const k = seconds / span;
  out.on = true;
  out.scale = 1 + (cfg.warpFlashGrowFrac - 1) * k;
  out.alpha = 1 - k;
  return out;
}

/**
 * Seconds from the last wormhole passage, at world tick `tick` (fractional while interpolating),
 * for `flashAt`. A `warpTick` below 0 is the game's "no passage yet" (Game.warp starts at tick -1),
 * which must not read as a passage a tick before the world began, so it gives NaN: no flash.
 */
export function passageSeconds(tick: number, warpTick: number, h: number): number {
  return warpTick < 0 ? Number.NaN : (tick - warpTick) * h;
}

/**
 * The scale that keeps something `sizeU` across at least `minPx` on screen at `zoom` px per u,
 * and never shrinks it below its own size.
 */
export function minScale(minPx: number, sizeU: number, zoom: number): number {
  return Math.max(1, minPx / (sizeU * zoom));
}

/** Where the world is drawn: screen px of the world origin, and px per u. */
export interface Fit {
  x: number;
  y: number;
  zoom: number;
}

/** A blank fit, for a caller that keeps one and has `fitBox` write it every frame. */
export function createFit(): Fit {
  return { x: 0, y: 0, zoom: 0 };
}

/**
 * The camera that shows the whole of a box of world units (a system's view box) on a screen of
 * `w` by `h` CSS px, centred, with `padPx` kept clear on every side. The zoom is the larger fit
 * that still shows all of the box. A screen too small for the padding, or an empty box, gives a
 * zoom of 0, which draws nothing rather than something upside down. Writes `out` when given.
 */
export function fitBox(
  box: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number },
  w: number,
  h: number,
  padPx: number,
  out: Fit = createFit(),
): Fit {
  const bw = box.x1 - box.x0;
  const bh = box.y1 - box.y0;
  const zoom = Math.min((w - 2 * padPx) / bw, (h - 2 * padPx) / bh);
  out.zoom = zoom > 0 && Number.isFinite(zoom) ? zoom : 0;
  out.x = w / 2 - ((box.x0 + box.x1) / 2) * out.zoom;
  out.y = h / 2 - ((box.y0 + box.y1) / 2) * out.zoom;
  return out;
}
