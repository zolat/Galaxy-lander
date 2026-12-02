/**
 * The palette of the single dark theme (docs/05-controls-and-ux.md, "Look"), lifted from Planet
 * Golf with the surface colours changed for the lander's surfaces. Plain numbers only: tests run
 * in Node import this file, so it must not import pixi.js.
 */
import type { LookKey } from '../core/types';
import type { LookPalette } from './planetGeometry';

export const THEME: {
  /** Deep plum space. Matches the page background in index.html. */
  readonly space: number;
  /** Warm chalk ink: the pad's band and lights. */
  readonly ink: number;
  /** Planet outlines and dark details. */
  readonly dark: number;
  readonly flag: number;
  readonly fuel: number;
  readonly brake: number;
  /** Mint turf. */
  readonly turf: number;
  readonly dim: number;
  readonly sun: number;
  readonly hole: number;
  readonly gate: number;
  readonly water: number;
  readonly lava: number;
  /** An atmosphere's glow and the ring at its top (M4). */
  readonly atmo: number;
  /** A star's corona (M4). */
  readonly corona: number;
} = Object.freeze({
  space: 0x150c2b,
  ink: 0xf7eddc,
  dark: 0x120a24,
  flag: 0xff5b3d,
  fuel: 0xffc640,
  brake: 0x7fd4ff,
  turf: 0x7fe0a0,
  dim: 0xb6aad2,
  sun: 0xffc640,
  hole: 0x120a24,
  gate: 0x7fd4ff,
  water: 0x3aa6f0,
  lava: 0xff6a2a,
  atmo: 0x9fd8ff,
  corona: 0xffb347,
});

const look = (crust: number, a: number, b: number, c: number): LookPalette =>
  Object.freeze({ crust, strata: Object.freeze([a, b, c] as const) });

/** A planet's crust and its three strata, outermost first, by the system's `look`. */
export const LOOKS: Readonly<Record<LookKey, LookPalette>> = Object.freeze({
  terra: look(0x3c7d63, 0x2c5f58, 0xc7684a, 0xf3b95f),
  ocean: look(0x3a8d86, 0x2b6a78, 0x2a4d74, 0xf3b95f),
  dust: look(0xc08b5c, 0xa06c4c, 0x7c4d45, 0xf2c76e),
  ice: look(0x9dd3e8, 0x78b2d2, 0x5687b6, 0xeefaff),
  moon: look(0x8e88ab, 0x716b90, 0x575178, 0xcfc9e4),
  magma: look(0x5d3345, 0x7f3940, 0xcb5330, 0xffb648),
  heavy: look(0x6a5a92, 0x53467d, 0x3d3366, 0xff7a59),
  rubber: look(0xe2579c, 0xc44086, 0x9d2f6e, 0xffd3e8),
});

/**
 * The colour of each surface's band, indexed by `SurfaceId` (core's `Surface` order: pad, rock,
 * dust, ice, rubber, water, lava). Water and lava are the liquids. Pad is Planet Golf's tee band,
 * rock its rock, dust its sand, and ice and rubber are as they were.
 */
// OPEN: the surface colours, placeholders until the art pass. Rock is every planet's default
// ground now, where Planet Golf's default was green fairway.
export const SURFACE_COLOURS: readonly number[] = Object.freeze([
  0xf7eddc,
  0xa79fc6,
  0xf2d27c,
  0xe3f7ff,
  0xff8fc4,
  THEME.water,
  THEME.lava,
]);
