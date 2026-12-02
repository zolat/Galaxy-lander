import { describe, expect, it } from 'vitest';
import { createRng, hash32, hashString, nextFloat, nextGauss, nextU32 } from '../../src/core/rng';

const TWO_32 = 4294967296;

/** FNV-1a over UTF-16 code units in exact integer arithmetic, to check the Math.imul version. */
const fnv1aReference = (text: string): number => {
  let hash = 0x811c9dc5n;
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = (hash * 0x01000193n) & 0xffffffffn;
  }
  return Number(hash);
};

describe('core rng', () => {
  describe('the stream', () => {
    /*
     * The first three floats for three seeds, recorded from the proof of concept's rng(seed).
     * Terrain is drawn from this stream, so these pin every planet's shape. A test cannot import
     * poc/sim.js, so the numbers are embedded.
     */
    it.each([
      [0, [0.26642920868471265, 0.0003297457005828619, 0.2232720274478197]],
      [1, [0.6270739405881613, 0.002735721180215478, 0.5274470399599522]],
      [12345, [0.9797282677609473, 0.3067522644996643, 0.484205421525985]],
    ])('for seed %d starts with the recorded floats', (seed, expected) => {
      const rng = createRng(seed);
      expect([nextFloat(rng), nextFloat(rng), nextFloat(rng)]).toEqual(expected);
    });

    it('reads the seed as an unsigned 32-bit integer', () => {
      expect(createRng(0).s).toBe(0);
      expect(createRng(12345).s).toBe(12345);
      expect(createRng(-1).s).toBe(4294967295);
      expect(createRng(TWO_32 + 5).s).toBe(5);
      expect(createRng(1.9).s).toBe(1);
    });

    it('repeats for the same seed and differs for another', () => {
      const first = createRng(99);
      const second = createRng(99);
      const other = createRng(100);
      const draws = (rng: ReturnType<typeof createRng>): number[] =>
        Array.from({ length: 50 }, () => nextU32(rng));
      const fromFirst = draws(first);
      expect(draws(second)).toEqual(fromFirst);
      expect(draws(other)).not.toEqual(fromFirst);
    });

    it('holds its whole state in s, so a copy carries on from the same place', () => {
      const rng = createRng(4);
      nextU32(rng);
      nextU32(rng);
      const copy = { s: rng.s };
      expect(nextU32(copy)).toBe(nextU32(rng));
      expect(nextFloat(copy)).toBe(nextFloat(rng));
    });

    it('draws whole numbers from 0 to 2^32 - 1, and floats as that over 2^32', () => {
      const ints = createRng(31);
      const floats = createRng(31);
      let low = TWO_32;
      let high = -1;
      let wholeNumbers = 0;
      let matchingFloats = 0;
      const count = 20_000;
      for (let i = 0; i < count; i++) {
        const u = nextU32(ints);
        if (Number.isInteger(u)) wholeNumbers += 1;
        low = Math.min(low, u);
        high = Math.max(high, u);
        if (nextFloat(floats) === u / TWO_32) matchingFloats += 1;
      }
      expect(wholeNumbers).toBe(count);
      expect(matchingFloats).toBe(count);
      // So every float is at least 0 and under 1.
      expect(low).toBeGreaterThanOrEqual(0);
      expect(high).toBeLessThan(TWO_32);
      // The draws reach both ends of the range, so they are not confined to 31 bits.
      expect(low).toBeLessThan(0.001 * TWO_32);
      expect(high).toBeGreaterThan(0.999 * TWO_32);
    });

    it('is roughly uniform', () => {
      const rng = createRng(2);
      const count = 100_000;
      const bins = new Array<number>(10).fill(0);
      let sum = 0;
      for (let i = 0; i < count; i++) {
        const f = nextFloat(rng);
        sum += f;
        bins[Math.floor(f * 10)] = (bins[Math.floor(f * 10)] ?? 0) + 1;
      }
      expect(sum / count).toBeCloseTo(0.5, 2);
      for (const bin of bins) expect(Math.abs(bin - count / 10)).toBeLessThan(0.03 * (count / 10));
    });
  });

  describe('nextGauss', () => {
    it('is four uniform draws, shifted and scaled', () => {
      const rng = createRng(8);
      const uniform = createRng(8);
      for (let i = 0; i < 100; i++) {
        const sum =
          nextFloat(uniform) + nextFloat(uniform) + nextFloat(uniform) + nextFloat(uniform);
        expect(nextGauss(rng)).toBe((sum - 2) * Math.sqrt(3));
      }
      // Both streams took the same number of draws.
      expect(rng.s).toBe(uniform.s);
    });

    it('has mean 0 and variance 1, and is bounded', () => {
      const rng = createRng(77);
      const count = 200_000;
      const bound = 2 * Math.sqrt(3);
      let sum = 0;
      let sumSquares = 0;
      let largest = 0;
      for (let i = 0; i < count; i++) {
        const g = nextGauss(rng);
        largest = Math.max(largest, Math.abs(g));
        sum += g;
        sumSquares += g * g;
      }
      expect(largest).toBeLessThanOrEqual(bound);
      // Not a trivial bound: the tails are really drawn.
      expect(largest).toBeGreaterThan(0.8 * bound);
      const mean = sum / count;
      const variance = sumSquares / count - mean * mean;
      // Standard errors here are 0.0022 for the mean and 0.003 for the variance.
      expect(Math.abs(mean)).toBeLessThan(0.01);
      expect(Math.abs(variance - 1)).toBeLessThan(0.015);
    });
  });

  describe('hashString', () => {
    it('gives the recorded hashes', () => {
      expect(hashString('')).toBe(2166136261);
      expect(hashString('a')).toBe(3826002220);
      expect(hashString('first-contact')).toBe(1380826296);
    });

    it('is FNV-1a over UTF-16 code units', () => {
      const texts = [
        '',
        'a',
        'ab',
        'ba',
        'event-horizon',
        'Café',
        '\u{1F600}',
        '{"sim":{"h":0.1}}',
      ];
      for (const text of texts) expect(hashString(text), text).toBe(fnv1aReference(text));
      // An astral character is two code units, and each one counts.
      expect('\u{1F600}').toHaveLength(2);
      expect(hashString('\u{1F600}')).not.toBe(hashString('\u{1F601}'));
    });

    it('depends on the order of the characters', () => {
      expect(hashString('ab')).not.toBe(hashString('ba'));
    });
  });

  describe('hash32', () => {
    it('gives the recorded hashes', () => {
      expect(hash32(0, 0)).toBe(3808381868);
      expect(hash32(1, 2)).toBe(4135547117);
      expect(hash32(2, 1)).toBe(1559353365);
      expect(hash32(12345, 1380826296)).toBe(1709292450);
    });

    it('depends on the order of its arguments', () => {
      expect(hash32(1, 2)).not.toBe(hash32(2, 1));
    });

    it('reads its arguments as unsigned 32-bit integers and returns one', () => {
      expect(hash32(-1, 0)).toBe(hash32(4294967295, 0));
      expect(hash32(0, -1)).toBe(hash32(0, 4294967295));
      expect(hash32(TWO_32 + 3, 4)).toBe(hash32(3, 4));
      // A fraction is cut off, not mixed in.
      for (let a = 0; a < 50; a++) {
        expect(hash32(a, 4.9)).toBe(hash32(a, 4));
        expect(hash32(a + 0.9, 4)).toBe(hash32(a, 4));
      }

      const rng = createRng(5);
      for (let i = 0; i < 2000; i++) {
        const hashed = hash32(nextU32(rng), nextU32(rng));
        expect(Number.isInteger(hashed)).toBe(true);
        expect(hashed).toBeGreaterThanOrEqual(0);
        expect(hashed).toBeLessThan(TWO_32);
      }
    });

    it('gives each level, stroke and case its own seed when chained', () => {
      // The way the bot and the fuzzer seed: hash32(hash32(seed, hashString(id)), index).
      const seeds = new Set<number>();
      for (const id of ['first-contact', 'far-side', 'moonshot']) {
        for (let index = 0; index < 500; index++) {
          seeds.add(hash32(hash32(12345, hashString(id)), index));
        }
      }
      expect(seeds.size).toBe(1500);
    });
  });
});
