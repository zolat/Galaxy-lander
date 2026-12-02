/**
 * Numbers the simulation never reads (hard rule 8): the frame loop and the display. They sit
 * apart from CONFIG, in this file, so tuning one never changes `configHash`. Each is deep-frozen.
 *
 * Lifted from the groups at the end of Planet Golf's config.ts, taking only what the files lifted
 * so far read. Feel numbers for input, camera and HUD come with the code that reads them.
 */
import { frozenCopy } from './config';

/** The frame loop. Not live-tunable. The step itself is CONFIG.sim.h. */
export const LOOP: {
  /** Ticks one frame may run. Past it the backlog is dropped (docs/02). */
  readonly maxSteps: number;
  /** s. One frame never counts for more real time than this. */
  readonly maxFrameSeconds: number;
  /** Ticks in a frame when the test hook steps the game. */
  readonly manualTicksPerFrame: number;
} = frozenCopy({ maxSteps: 8, maxFrameSeconds: 0.25, manualTicksPerFrame: 2 });

/**
 * One background blob: centre as fractions of the width and height, radius as a fraction of the
 * larger side, colour 0xRRGGBB and alpha at the centre.
 */
type BackgroundBlob = readonly [
  fx: number,
  fy: number,
  radiusFrac: number,
  colour: number,
  alpha: number,
];

/** Display numbers read by src/render only. */
export interface RenderNumbers {
  /** Cap on device pixel ratio, to protect fill rate on phones (docs/02-architecture.md). */
  readonly maxDevicePixelRatio: number;
  /** px, planet outline. */
  readonly outlinePx: number;
  /** u, depth of the coloured surface band. */
  readonly surfaceBandU: number;
  /** Radii of the strata, as fractions of R. */
  readonly strataFracs: readonly number[];
  /** u below the band. */
  readonly strataGapU: number;
  /** u. Liquid is drawn from `liquidR` down this far. */
  readonly liquidDepthU: number;
  /** px, radius of the shared dot texture. */
  readonly dotTexturePx: number;
  /** Stars per background layer. */
  readonly starCounts: readonly number[];
  /** Parallax per background layer. */
  readonly starParallax: readonly number[];
  /** px, size of a star tile. */
  readonly starTilePx: number;
  /** Seed of the first layer's stars; layer i uses starSeed + i. */
  readonly starSeed: number;
  /** px, a star's smallest diameter, and the most a layer adds to it (one value per layer). */
  readonly starSizePx: number;
  readonly starSizeSpanPx: readonly number[];
  /** A star's alpha: the least, and the most added to it. */
  readonly starAlphaMin: number;
  readonly starAlphaSpan: number;
  /** Share of a star's alpha that twinkles, and the twinkle's rate in Hz. */
  readonly starTwinkle: number;
  readonly starTwinkleHz: number;
  /** Planet Golf's three background blobs. */
  readonly blobs: readonly BackgroundBlob[];
  /** px, the radius of the one glow texture every soft glow is a tinted sprite of. */
  readonly glowTexturePx: number;
  /** u, how far the pad's bright band stands above its flat, and how deep it reaches below. */
  readonly padBandUpU: number;
  readonly padBandDownU: number;
  /** u, the radius of the light at each end of a pad, its glow's reach, and the glow's alpha. */
  readonly padLightU: number;
  readonly padGlowU: number;
  readonly padGlowAlpha: number;
  /** px kept clear round the system's view box when the camera fits it to the screen. */
  readonly fitPadPx: number;
}

/**
 * Display numbers read by src/render. The simulation never reads them. Units are in
 * RenderNumbers; px is a CSS pixel.
 */
export const RENDER: RenderNumbers = frozenCopy<RenderNumbers>({
  maxDevicePixelRatio: 2.5,
  outlinePx: 2,
  surfaceBandU: 6,
  strataFracs: [0.8, 0.56, 0.28],
  strataGapU: 4,
  liquidDepthU: 14,
  dotTexturePx: 8,
  starCounts: [34, 26, 18],
  starParallax: [0.015, 0.04, 0.09],
  starTilePx: 430,
  starSeed: 77,
  starSizePx: 0.7,
  starSizeSpanPx: [0.9, 1.4, 1.9],
  starAlphaMin: 0.25,
  starAlphaSpan: 0.55,
  starTwinkle: 0.25,
  starTwinkleHz: 0.2,
  blobs: [
    [0.15, 0.2, 0.75, 0x623496, 0.55],
    [0.9, 0.85, 0.7, 0xbe425c, 0.26],
    [0.75, 0.05, 0.5, 0x2e62a0, 0.3],
  ],
  glowTexturePx: 64,
  // OPEN: the pad's look, a placeholder until the art pass: a bright band and two lights.
  padBandUpU: 1.5,
  padBandDownU: 2,
  padLightU: 1.8,
  padGlowU: 7,
  padGlowAlpha: 0.6,
  fitPadPx: 24,
});
