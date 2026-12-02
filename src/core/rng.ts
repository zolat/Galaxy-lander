/**
 * Seeded random numbers and hashes. src/core has no Math.random (hard rule 1): terrain noise, the
 * bot and the fuzzer all draw from here, so the same seed gives the same result on every run and
 * every device. Everything in this file is 32-bit integer arithmetic, which the language specifies
 * exactly.
 *
 * The generator is mulberry32. Terrain is built from this stream, so changing it changes every
 * planet's shape and every golden.
 */

/** Generator state. One number, so a stream can be copied or saved by copying `s`. */
export interface Rng {
  s: number;
}

/** A new stream. The seed is read as an unsigned 32-bit integer (`seed >>> 0`). */
export function createRng(seed: number): Rng {
  return { s: seed >>> 0 };
}

/** The next whole number, 0 to 2^32 - 1. */
export function nextU32(rng: Rng): number {
  rng.s = (rng.s + 0x6d2b79f5) | 0;
  let t = Math.imul(rng.s ^ (rng.s >>> 15), 1 | rng.s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) >>> 0;
}

/** The next float, `0 <= result < 1`, uniform. */
export function nextFloat(rng: Rng): number {
  return nextU32(rng) / 4294967296;
}

/**
 * A bell-shaped draw with mean 0 and variance 1, from four uniform draws. Four uniforms sum to
 * mean 2 and variance 1/3, hence the shift and the square root of 3. It is bounded (within
 * 3.47 either side), which suits the bot's shot perturbations, and it needs no logarithm, so it
 * is exact on every engine.
 */
export function nextGauss(rng: Rng): number {
  const sum = nextFloat(rng) + nextFloat(rng) + nextFloat(rng) + nextFloat(rng);
  return (sum - 2) * Math.sqrt(3);
}

/**
 * Mixes two unsigned 32-bit integers into one. The order matters: `hash32(a, b)` and
 * `hash32(b, a)` differ. The autopilot and the fuzzer chain it to give each system, hop and case its
 * own seed, so a result does not depend on what ran before it.
 */
export function hash32(a: number, b: number): number {
  let x = Math.imul((a >>> 0) ^ 0x9e3779b9, 0x85ebca6b);
  x = ((x ^ (x >>> 13)) + (b >>> 0)) | 0;
  x = Math.imul(x ^ (x >>> 16), 0xc2b2ae35);
  return (x ^ (x >>> 15)) >>> 0;
}

/** FNV-1a over the string's UTF-16 code units, as an unsigned 32-bit integer. */
export function hashString(s: string): number {
  let x = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    x ^= s.charCodeAt(i);
    x = Math.imul(x, 0x01000193);
  }
  return x >>> 0;
}
