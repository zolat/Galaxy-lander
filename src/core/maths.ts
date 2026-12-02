/**
 * The one swap point for engine-dependent maths.
 *
 * ECMAScript leaves the result of the functions aliased here to the engine, so two devices can
 * differ in the last bit. Every other file in src/core reaches them through this module (the lint
 * rules ban naming them on Math anywhere else), so making replays agree across devices later means
 * replacing these aliases with exact implementations and nothing else.
 *
 * Math.sqrt, abs, floor, ceil, round, min, max, sign and imul are exactly specified by the
 * language. Core files call those directly.
 */

export const PI = Math.PI;
export const TAU = 2 * PI;
/** Radians per degree. */
export const DEG = PI / 180;

/*
 * These are the built-ins themselves, not wrappers. The hot path may not pass floats through
 * functions written in this repo, because a call that is not inlined can box them and feed the
 * garbage collector. An alias of a built-in costs what the built-in costs.
 */
export const sin: (x: number) => number = Math.sin;
export const cos: (x: number) => number = Math.cos;
export const exp: (x: number) => number = Math.exp;
export const atan2: (y: number, x: number) => number = Math.atan2;
export const pow: (base: number, exponent: number) => number = Math.pow;

/*
 * The three helpers below take and return floats, so they are for build-time code (terrain,
 * system compile, validation) and never for the step, collision or prediction paths.
 */

/** `v` limited to `lo..hi`. The caller keeps `lo <= hi`. */
export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** `a` at `t = 0`, `b` at `t = 1`, linear between and beyond. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** The cubic ease `t * t * (3 - 2 * t)`. It does not clamp: `t` must already be in 0..1. */
export function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}
