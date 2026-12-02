/**
 * Numbers the simulation never reads (hard rule 8): the frame loop and the display. They sit
 * apart from CONFIG, in this file, so tuning one never changes `configHash`. Each is deep-frozen.
 *
 * Lifted from the groups at the end of Planet Golf's config.ts, taking only what the files lifted
 * so far read: LOOP, RENDER (src/render) and FEEL (src/game: the camera, the HUD, the trail and
 * the drawn-only wreck).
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

  // The lander and its flame, drawn in code (docs/05, Look). Placeholders until step 8.
  /** px, the lander's outline. A pixel line, so it keeps its width at every zoom. */
  readonly landerOutlinePx: number;
  /**
   * The lander's drawing, in its own frame (up is -y): render/landerShape.ts builds it from these
   * and the tuning's discs, and tests/render/landerShape.test.ts holds every solid part inside
   * the collision discs. Sizes are shares of the hull's radius unless named otherwise.
   */
  readonly lander: {
    /** The cabin (the ascent stage): its half-width, its top, and the half-width of its roof. */
    readonly cabinHalf: number;
    readonly cabinTop: number;
    readonly roofHalf: number;
    /** Where the cabin's sides turn in to the roof. */
    readonly cabinShoulder: number;
    /** The descent stage below it: half-width, and its top and bottom (+y is down). */
    readonly stageHalf: number;
    readonly stageTop: number;
    readonly stageBottom: number;
    /** The window, off to the left of the cabin: its left, right, top and bottom. */
    readonly windowLeft: number;
    readonly windowRight: number;
    readonly windowTop: number;
    readonly windowBottom: number;
    /** The engine bell under the stage: its throat's half-width, its mouth's, and the mouth's y. */
    readonly bellThroat: number;
    readonly bellMouthHalf: number;
    readonly bellMouth: number;
    /** Where a main strut leaves the stage (x share and y share), and a brace leaves the bell. */
    readonly strutRootX: number;
    readonly strutRootY: number;
    readonly braceRootX: number;
    readonly braceRootY: number;
    /** The foot pad: the share of the foot's radius above its centre's bottom where the dish's flat top is. */
    readonly padDepth: number;
    /** u, the main strut's and the brace's widths. */
    readonly strutU: number;
    readonly braceU: number;
  };
  /** u, the flame's length at full throttle from the bell's mouth, and its half-width there. */
  readonly flameU: number;
  readonly flameHalfU: number;
  /** The share of the flame's length that flickers, by a hash of the tick. */
  readonly flameFlicker: number;
  // The point scheme's aim, drawn over the world (render/overlayView.ts).
  /** px, the ring at a finger (round the fingertip, so it shows past it) and at the cursor. */
  readonly aimRingTouchPx: number;
  readonly aimRingMousePx: number;
  /** The line's alpha from the lander to the aim, and the ring's; and the ring's fill when firing. */
  readonly aimLineAlpha: number;
  readonly aimRingAlpha: number;
  readonly aimFireAlpha: number;
  /** px: the target heading's tick outside the lander, its gap from the lander's reach and length. */
  readonly aimTickGapPx: number;
  readonly aimTickPx: number;
  /** px, the smallest the lander is drawn across, so it never vanishes when zoomed far out. */
  readonly landerMinPx: number;

  // The coast line (docs/05, What the screen tells you).
  /** px between the coast line's dots, and a dot's radius. */
  readonly dotSpacingPx: number;
  readonly dotRadiusPx: number;
  /** The first dot's alpha, and the share of it the last dot loses. */
  readonly coastAlpha: number;
  readonly dotFade: number;
  /** Dots drawn at most. */
  readonly maxDots: number;
  /** px, the ring where the line meets ground, the cross where it meets a star, their line width. */
  readonly endRingPx: number;
  readonly endCrossPx: number;
  readonly endLinePx: number;
  /** The ghost ring's alpha: a moving body where it will be when the line meets it. */
  readonly ghostAlpha: number;

  // The trail.
  /** px, the trail's width at its oldest and how much it grows to the lander. */
  readonly trailMinPx: number;
  readonly trailSpanPx: number;
  readonly trailAlpha: number;
  /** The trail's width is held at its size for this zoom and below, so it is not a smear far out. */
  readonly trailZoomFloor: number;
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
  // OPEN: the lander's look, a placeholder until step 8: a faceted cabin on a foil descent
  // stage, a bell beneath, two splayed legs on dish pads.
  landerOutlinePx: 1.25,
  lander: {
    cabinHalf: 0.64,
    cabinTop: -0.8,
    roofHalf: 0.36,
    cabinShoulder: -0.5,
    stageHalf: 0.86,
    stageTop: -0.02,
    stageBottom: 0.5,
    windowLeft: -0.5,
    windowRight: -0.12,
    windowTop: -0.62,
    windowBottom: -0.34,
    bellThroat: 0.2,
    bellMouthHalf: 0.36,
    bellMouth: 0.92,
    strutRootX: 0.74,
    strutRootY: 0.36,
    braceRootX: 0.3,
    braceRootY: 0.78,
    padDepth: 0.38,
    strutU: 1.1,
    braceU: 0.7,
  },
  flameU: 24,
  flameHalfU: 2.2,
  flameFlicker: 0.22,
  aimRingTouchPx: 30,
  aimRingMousePx: 9,
  aimLineAlpha: 0.28,
  aimRingAlpha: 0.6,
  aimFireAlpha: 0.3,
  aimTickGapPx: 6,
  aimTickPx: 12,
  landerMinPx: 16,
  dotSpacingPx: 11,
  dotRadiusPx: 1.7,
  coastAlpha: 0.75,
  dotFade: 0.6,
  maxDots: 400,
  endRingPx: 7,
  endCrossPx: 5,
  endLinePx: 1.6,
  ghostAlpha: 0.35,
  trailMinPx: 0.6,
  trailSpanPx: 1.8,
  trailAlpha: 0.45,
  trailZoomFloor: 0.2,
});

/**
 * Numbers the game layer reads (src/game): input, the camera, the HUD's timings and reserves, the
 * trail and the drawn-only wreck. The simulation never reads them.
 */
export interface Feel {
  readonly camera: {
    /** Per s: the position's ease, and the zoom's in log space. */
    readonly posRate: number;
    readonly zoomRate: number;
    /** px per u, the zoom's bounds. */
    readonly zoomMin: number;
    readonly zoomMax: number;
    /** px kept clear inside the free area (the screen less the HUD's reserves). */
    readonly edgePadPx: number;
    /** u of margin round the planet the lander stands on, landed. */
    readonly padPlanetU: number;
    /** u round the lander in flight. */
    readonly flyLanderU: number;
    /** u: the coast line counts only this far from the lander, every `coastEvery`th point. */
    readonly coastNearU: number;
    readonly coastEvery: number;
    /** u round each coast point that counts. */
    readonly coastPadU: number;
    /** u: under this height the nearest planet joins the box in flight, with this margin. */
    readonly nearBodyHeightU: number;
    readonly nearBodyPadU: number;
    /** u: the descent view starts under this height while closing on the ground. */
    readonly descentStartU: number;
    /** u/s: closing faster than this starts the descent view, opening faster than leaveVn ends it. */
    readonly descentEnterVn: number;
    readonly descentLeaveVn: number;
    /** u: the close view holds for the last `closeHeightU`, with `closeBoxU` round the lander. */
    readonly closeHeightU: number;
    readonly closeBoxU: number;
    /** s a wreck's view holds before it eases to the checkpoint. */
    readonly wreckHoldSeconds: number;
    /** px the lander is kept inside the free area's edge whatever the zoom. */
    readonly keepLanderPadPx: number;
    /** The manual zoom's bounds (wheel and the Tuning panel's slider). */
    readonly manualMin: number;
    readonly manualMax: number;
    /** ln(zoom) per px of wheel, and px in one wheel line (deltaMode 1). */
    readonly wheelPerPx: number;
    readonly wheelLinePx: number;
  };
  readonly hud: {
    /** u: the descent panel shows within this height of ground. */
    readonly descentHeight: number;
    /** s a landing's toast shows. A wreck's shows until the respawn. */
    readonly toastSeconds: number;
    /** px the HUD keeps at the top and the bottom of the screen; the camera fits the rest. */
    readonly topReservePx: number;
    readonly bottomReservePx: number;
    /**
     * Screens shorter than this get the compact HUD (ui/styles.ts, one row at the bottom) and its
     * smaller reserves. tests/ui/styles.test.ts holds the number equal to the stylesheet's.
     */
    readonly compactBelowPx: number;
    readonly compactTopReservePx: number;
    readonly compactBottomReservePx: number;
    /**
     * The reserves with the stopgap touch keys on screen: the readouts move to the top under the
     * chip and its buttons, and the big throttle button takes the bottom. On a short screen the
     * readouts share the top row and the buttons sit in the corners.
     */
    readonly touchTopReservePx: number;
    readonly touchBottomReservePx: number;
    readonly compactTouchTopReservePx: number;
    readonly compactTouchBottomReservePx: number;
    /** The bottom reserves with the point scheme, which has no buttons at the bottom. */
    readonly touchPointBottomReservePx: number;
    readonly compactTouchPointBottomReservePx: number;
    /** Fuel shares below this show as low. */
    readonly fuelLowFrac: number;
  };
  /** The point touch scheme (game/input/point.ts, docs/05 By touch). */
  readonly touch: {
    /** px round the lander on screen inside which the aim holds its last direction. */
    readonly pointDeadPx: number;
    /** Degrees: inside this of the target the turn is 0. */
    readonly deadBandDeg: number;
    /**
     * The ease near the target: the turn rate asked for is this share of the error a tick (so
     * 0.5 asks to close half the error in the next tick), never past full rate, and never past
     * the speed from which the spin can still stop in time.
     */
    readonly easePerTick: number;
    /** The share of the turn's angular acceleration the stopping speed is worked out with. */
    readonly brakeShare: number;
  };
  readonly trail: {
    /** Samples kept, and ticks between samples. */
    readonly capacity: number;
    readonly everyTicks: number;
  };
  readonly wreck: {
    /** Pieces flung from a wreck, and the seed their spread is drawn from. */
    readonly pieces: number;
    readonly seed: number;
    /** u/s a piece is flung at most, on top of the share of the lander's velocity it keeps. */
    readonly flingSpeed: number;
    readonly carry: number;
    /** rad/s a piece spins at most. */
    readonly spin: number;
    /** s the pieces are drawn, and the last share of it over which they fade. */
    readonly seconds: number;
    readonly fadeFrac: number;
    /** The share of a piece's speed it keeps when it hits the ground. */
    readonly bounce: number;
    /** u, a piece's radius at size 1: it is drawn and meets the ground at this. */
    readonly pieceU: number;
    /** Sizes, as multiples of pieceU: the smallest and how much more at most. */
    readonly sizeMin: number;
    readonly sizeSpan: number;
  };
}

// OPEN: every camera, HUD, trail and wreck number is a first guess, to be judged by play.
export const FEEL: Feel = frozenCopy<Feel>({
  camera: {
    posRate: 5,
    zoomRate: 3.2,
    zoomMin: 0.05,
    zoomMax: 12,
    edgePadPx: 12,
    padPlanetU: 30,
    flyLanderU: 140,
    coastNearU: 260,
    coastEvery: 4,
    coastPadU: 30,
    nearBodyHeightU: 250,
    nearBodyPadU: 30,
    descentStartU: 150,
    descentEnterVn: 3,
    descentLeaveVn: 8,
    closeHeightU: 40,
    closeBoxU: 55,
    wreckHoldSeconds: 0.6,
    keepLanderPadPx: 48,
    manualMin: 0.3,
    manualMax: 4,
    wheelPerPx: 0.0015,
    wheelLinePx: 16,
  },
  hud: {
    descentHeight: 250,
    toastSeconds: 2.5,
    topReservePx: 48,
    bottomReservePx: 116,
    compactBelowPx: 520,
    compactTopReservePx: 36,
    compactBottomReservePx: 64,
    touchTopReservePx: 168,
    touchBottomReservePx: 116,
    compactTouchTopReservePx: 72,
    compactTouchBottomReservePx: 24,
    touchPointBottomReservePx: 24,
    compactTouchPointBottomReservePx: 16,
    fuelLowFrac: 0.2,
  },
  // OPEN: the point scheme's dead zone and ease (the owner's proposal, 2 December 2026).
  touch: { pointDeadPx: 48, deadBandDeg: 1, easePerTick: 0.5, brakeShare: 0.7 },
  trail: { capacity: 360, everyTicks: 4 },
  wreck: {
    pieces: 7,
    seed: 0x5eed,
    flingSpeed: 45,
    carry: 0.35,
    spin: 9,
    seconds: 1.6,
    fadeFrac: 0.35,
    bounce: 0.3,
    pieceU: 1.6,
    sizeMin: 0.7,
    sizeSpan: 0.9,
  },
});
