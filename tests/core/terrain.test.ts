import { describe, expect, it } from 'vitest';
import { angleDiff, compassToRad, radToCompass } from '../../src/core/angles';
import { CONFIG, deriveConfig } from '../../src/core/config';
import type { Config } from '../../src/core/config';
import { DEG, PI, TAU } from '../../src/core/maths';
import { createRng, nextFloat, nextU32 } from '../../src/core/rng';
import type { Rng } from '../../src/core/rng';
import {
  buildTerrain,
  isLiquid,
  segmentAt,
  surfaceRadius,
  zoneOwners,
} from '../../src/core/terrain';
import type { AutoZone, FeatureSpec, TerrainSpec, ZoneSpec } from '../../src/core/terrain';
import { Surface, SURFACE_KEYS } from '../../src/core/types';
import type { F64, SurfaceId, Terrain, TerrainRun } from '../../src/core/types';

/*
 * Planet Golf's terrain tests (its M1 core contract, the Terrain row of H.1), lifted with the
 * surfaces of docs/03: its tee and green are both the one flat surface `pad`, its sand is dust,
 * and its fairway and rough are rock and rubber here (any unshaped solid surface would do).
 *
 * Expected values are worked out in this file from the rules of section D.1, with plain Math and
 * brute-force searches. Where a test needs the natural ground under a shape, it builds the same
 * planet with one surface all the way round, which is left unshaped.
 */

const tc = CONFIG.terrain;
/** How close the largest disc's centre can be to the surface and still be in contact. */
const REACH = CONFIG.lander.hullRadius + CONFIG.contact.skin;

/** The surfaces a system file may paint. `pad` comes only from the system's pads. */
const AUTHORABLE: readonly SurfaceId[] = [
  Surface.rock,
  Surface.dust,
  Surface.ice,
  Surface.rubber,
  Surface.water,
  Surface.lava,
];

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

/**
 * A spec with every default spelt out: seed 1, no noise, fairway, no zones, no features. Frozen
 * all the way down, so a build that wrote to its input would throw.
 */
const specOf = (part: Partial<TerrainSpec> = {}): TerrainSpec =>
  deepFreeze({ seed: 1, amp: 0, base: Surface.rock, zones: [], features: [], ...part });

const build = (
  R: number,
  part: Partial<TerrainSpec> = {},
  auto: readonly AutoZone[] = [],
  config: Config = CONFIG,
): Terrain => buildTerrain(R, specOf(part), deepFreeze([...auto]), config);

/**
 * A pad's zone, sized as the system compiler sizes it. Planet Golf's tests had a narrow tee and a
 * wider green; `greenAt` keeps the green's 38 u (capped at 60 degrees) so the tests that need two
 * flats of different widths still have them.
 */
const teeAt = (centre: number, R: number): AutoZone => ({
  surface: Surface.pad,
  centre,
  halfWidth: CONFIG.pad.halfWidth / R / DEG,
});
const WIDE_HALF_WIDTH = 38;
const greenAt = (centre: number, R: number): AutoZone => ({
  surface: Surface.pad,
  centre,
  halfWidth: Math.min(60, WIDE_HALF_WIDTH / R / DEG),
});

const zone = (from: number, to: number, surface: SurfaceId): ZoneSpec => ({ from, to, surface });
const feature = (at: number, w: number, h: number): FeatureSpec => ({ at, w, h });

/** Arc length of one segment at the nominal radius. */
const segOf = (t: Terrain, R: number): number => (TAU * R) / t.n;

/** A run's vertices, rim to rim. */
const verticesOf = (run: TerrainRun, n: number): number[] =>
  Array.from({ length: run.count + 1 }, (_, k) => (run.first + k) % n);

/** A run's vertices without its two rim vertices. */
const interiorOf = (run: TerrainRun, n: number): number[] => verticesOf(run, n).slice(1, -1);

const runsOf = (t: Terrain, ...surfaces: SurfaceId[]): TerrainRun[] =>
  t.runs.filter((run) => surfaces.includes(run.surface));

/** The pad run under compass angle `centre`, for a planet with more than one pad. */
const padRunAt = (t: Terrain, centre: number): TerrainRun => {
  const seg = segmentAt(t, compassToRad(centre));
  const run = t.runs.find(
    (r) => r.surface === Surface.pad && (seg - r.first + t.n) % t.n < r.count,
  );
  if (run === undefined) throw new Error(`no pad run under compass ${centre}`);
  return run;
};

const onlyRun = (t: Terrain, surface: SurfaceId): TerrainRun => {
  const runs = runsOf(t, surface);
  expect(runs, `${SURFACE_KEYS[surface]} runs`).toHaveLength(1);
  return runs[0];
};

/** Segments between vertex `v` and the nearest vertex of `run`, by trying every one of them. */
const stepsFrom = (run: TerrainRun, v: number, n: number): number =>
  Math.min(
    ...verticesOf(run, n).map((u) => {
      const d = Math.abs(u - v) % n;
      return Math.min(d, n - d);
    }),
  );

/** Whole segments of ground between two runs. 0 when they share a vertex. */
const gapBetween = (a: TerrainRun, b: TerrainRun, n: number): number =>
  Math.min(...verticesOf(a, n).map((v) => stepsFrom(b, v, n)));

const smooth = (t: number): number => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Compass angle of the middle of segment `i`, where its surface is decided. */
const midCompass = (i: number, n: number): number => radToCompass(((i + 0.5) / n) * TAU);

/** A zone that takes exactly segments `first .. last`, whatever the mesh. */
const zoneOverSegments = (first: number, last: number, n: number, surface: SurfaceId): ZoneSpec =>
  zone(midCompass(first % n, n) - 0.01, midCompass(last % n, n) + 0.01, surface);

/** The raw bytes of a typed array, so -0 and 0 count as different. */
const bytesOf = (values: F64): Uint8Array => {
  if (!(values instanceof Float64Array)) throw new TypeError('expected a Float64Array');
  return new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
};

/**
 * Breaches of the three invariants of contract D.1, as text. Empty when they hold. `flats` is
 * off for a spec whose two pads share a vertex, which the validator rejects (pads-overlap).
 */
function invariantBreaches(t: Terrain, R: number, flats: boolean): string[] {
  const breaches: string[] = [];
  const n = t.n;
  for (const run of t.runs) {
    const name = `${SURFACE_KEYS[run.surface]} run at ${run.first}`;
    if (flats && run.surface === Surface.pad) {
      for (const v of verticesOf(run, n)) {
        if (t.r[v] !== t.r[run.first]) breaches.push(`${name}: vertex ${v} is off level`);
      }
    }
    // One surface all the way round is left unshaped, so it has no rim and no bed.
    if (isLiquid(run.surface) && t.runs.length > 1) {
      for (const v of [run.first, (run.first + run.count) % n]) {
        if (!(t.r[v] >= R + tc.bankHeight)) breaches.push(`${name}: rim ${v} is under the bank`);
      }
      for (const v of interiorOf(run, n)) {
        if (!(t.r[v] <= R - tc.shoreDepth)) breaches.push(`${name}: bed ${v} is too shallow`);
      }
    }
  }
  return breaches;
}

/** Ways in which `t.runs` fails to describe `t.surf`, as text. */
function runBreaches(t: Terrain): string[] {
  const breaches: string[] = [];
  const n = t.n;
  let total = 0;
  t.runs.forEach((run, k) => {
    total += run.count;
    const next = t.runs[(k + 1) % t.runs.length];
    if (run.count < 1) breaches.push(`run ${k} is empty`);
    if (run.first < 0 || run.first >= n) breaches.push(`run ${k} starts off the outline`);
    for (let j = 0; j < run.count; j++) {
      if (t.surf[(run.first + j) % n] !== run.surface) breaches.push(`run ${k} segment ${j}`);
    }
    if (t.runs.length > 1) {
      if (next.first !== (run.first + run.count) % n) breaches.push(`run ${k} leaves a gap`);
      if (next.surface === run.surface) breaches.push(`run ${k} and the next should be one`);
    }
    if (k > 0 && run.first <= t.runs[k - 1].first) breaches.push(`run ${k} is out of order`);
  });
  if (total !== n) breaches.push(`runs cover ${total} of ${n} segments`);
  // The first run starts at the first boundary at or after segment 0.
  let boundary = 0;
  while (boundary < n && t.surf[boundary] === t.surf[(boundary + n - 1) % n]) boundary++;
  if (t.runs[0].first !== boundary % n) breaches.push(`first run should start at ${boundary % n}`);
  return breaches;
}

/** Squared distance from a point to segment `i`, by the closest-point rule of contract C.3. */
function segmentDist2(t: Terrain, i: number, px: number, py: number): number {
  const ex = t.x[i + 1] - t.x[i];
  const ey = t.y[i + 1] - t.y[i];
  const s = ((px - t.x[i]) * ex + (py - t.y[i]) * ey) * t.invLen2[i];
  const cx = s <= 0 ? t.x[i] : s >= 1 ? t.x[i + 1] : t.x[i] + ex * s;
  const cy = s <= 0 ? t.y[i] : s >= 1 ? t.y[i + 1] : t.y[i] + ey * s;
  return (px - cx) * (px - cx) + (py - cy) * (py - cy);
}

/** The steepest solid segment and the sharpest inward corner, by formulas of their own. */
function measure(t: Terrain, solidOnly: boolean): { slope: number; kink: number; kinkAt: number } {
  const n = t.n;
  let slope = 0;
  let kink = 0;
  let kinkAt = -1;
  for (let i = 0; i < n; i++) {
    const prev = (i + n - 1) % n;
    const here = !isLiquid(t.surf[i]);
    const before = !isLiquid(t.surf[prev]);
    if (here || !solidOnly) {
      const run = (0.5 * (t.r[i] + t.r[i + 1]) * TAU) / n;
      slope = Math.max(slope, Math.atan(Math.abs(t.r[i + 1] - t.r[i]) / run));
    }
    if (here || before || !solidOnly) {
      // The heading of each edge, and the turn from one to the next. Inward turns are negative.
      const into = Math.atan2(t.y[i] - t.y[prev], t.x[i] - t.x[prev]);
      const out = Math.atan2(t.y[i + 1] - t.y[i], t.x[i + 1] - t.x[i]);
      const turn = -angleDiff(out, into);
      if (turn > kink) {
        kink = turn;
        kinkAt = i;
      }
    }
  }
  return { slope, kink, kinkAt };
}

interface Case {
  readonly R: number;
  readonly spec: TerrainSpec;
  readonly auto: readonly AutoZone[];
}

const pick = <T>(rng: Rng, items: readonly T[]): T =>
  items[Math.floor(nextFloat(rng) * items.length)];

/** A planet nobody designed: any radius, any paint, hills and craters up to the format's limits. */
function randomCase(rng: Rng): Case {
  const R = CONFIG.limits.radiusMin + nextFloat(rng) * 380;
  const zones: ZoneSpec[] = [];
  for (let k = Math.floor(nextFloat(rng) * 7); k > 0; k--) {
    zones.push(zone(nextFloat(rng) * 360, nextFloat(rng) * 360, pick(rng, AUTHORABLE)));
  }
  const features: FeatureSpec[] = [];
  for (let k = Math.floor(nextFloat(rng) * 5); k > 0; k--) {
    const height = (nextFloat(rng) * 2 - 1) * CONFIG.limits.featureHMax;
    features.push(feature(nextFloat(rng) * 360, 0.5 + nextFloat(rng) * 30, height));
  }
  const auto: AutoZone[] = [];
  if (nextFloat(rng) < 0.8) auto.push(teeAt(nextFloat(rng) * 360, R));
  if (nextFloat(rng) < 0.8) auto.push(greenAt(nextFloat(rng) * 360, R));
  const spec = specOf({
    seed: nextU32(rng),
    amp: nextFloat(rng) < 0.2 ? 0 : nextFloat(rng) * Math.min(CONFIG.limits.ampMax, 0.12 * R),
    base: pick(rng, AUTHORABLE),
    zones,
    features,
  });
  return { R, spec, auto };
}

/** True when two pad runs share a vertex. The validator rejects such a system (pads-overlap). */
const flatsTouch = (t: Terrain): boolean => {
  const flats = runsOf(t, Surface.pad);
  return flats.some((a, i) => flats.some((b, j) => i < j && gapBetween(a, b, t.n) === 0));
};

describe('core terrain', () => {
  describe('isLiquid', () => {
    it('is true for water and lava only', () => {
      const liquids = SURFACE_KEYS.filter((key) => isLiquid(Surface[key]));
      expect(liquids).toEqual(['water', 'lava']);
    });
  });

  describe('the outline', () => {
    it('has max(minSamples, round(TAU * R / sampleSpacing)) segments', () => {
      // Worked by hand with sampleSpacing 3.6 and minSamples 96.
      expect(build(115).n).toBe(201); // 200.71
      expect(build(400).n).toBe(698); // 698.13
      expect(build(36).n).toBe(96); // 62.83, so the floor of 96 applies
      expect(build(20).n).toBe(96);
      expect(build(55.3).n).toBe(97); // 96.52

      const coarse = deriveConfig(CONFIG, { terrain: { sampleSpacing: 10, minSamples: 12 } });
      expect(build(100, {}, [], coarse).n).toBe(63); // 62.83
      expect(build(10, {}, [], coarse).n).toBe(12);
    });

    it('stores a vertex every 1/n of a turn and repeats the first to close the loop', () => {
      const t = build(115, { seed: 11, amp: 4, zones: [zone(140, 230, Surface.rubber)] });
      const n = t.n;
      expect(t.r).toHaveLength(n + 1);
      expect(t.x).toHaveLength(n + 1);
      expect(t.y).toHaveLength(n + 1);
      expect(t.invLen2).toHaveLength(n);
      expect(t.surf).toHaveLength(n);
      expect(t.invStep).toBe(n / TAU);

      for (let i = 0; i < n; i++) {
        const theta = (i / n) * TAU;
        expect(t.x[i]).toBeCloseTo(Math.cos(theta) * t.r[i], 12);
        expect(t.y[i]).toBeCloseTo(Math.sin(theta) * t.r[i], 12);
        const length2 = (t.x[i + 1] - t.x[i]) ** 2 + (t.y[i + 1] - t.y[i]) ** 2;
        expect(t.invLen2[i] * length2).toBeCloseTo(1, 12);
      }
      // Bit for bit, so the last segment ends exactly where the first begins.
      expect(Object.is(t.r[n], t.r[0])).toBe(true);
      expect(Object.is(t.x[n], t.x[0])).toBe(true);
      expect(Object.is(t.y[n], t.y[0])).toBe(true);
    });

    it('reports its lowest and highest vertex, and the liquid level', () => {
      const t = build(120, { seed: 21, amp: 5, features: [feature(40, 9, 26)] });
      const radii = Array.from(t.r);
      expect(t.minR).toBe(Math.min(...radii));
      expect(t.maxR).toBe(Math.max(...radii));
      expect(t.maxR - t.minR).toBeGreaterThan(20);
      expect(t.liquidR).toBe(120 + CONFIG.hazard.liquidLevel);

      const flooded = deriveConfig(CONFIG, { hazard: { liquidLevel: -2.5 } });
      expect(build(120, {}, [], flooded).liquidR).toBe(117.5);
    });

    it('is frozen, with a frozen surface list and frozen runs', () => {
      const t = build(80, { zones: [zone(100, 190, Surface.dust)] });
      expect(Object.isFrozen(t)).toBe(true);
      expect(Object.isFrozen(t.surf)).toBe(true);
      expect(Object.isFrozen(t.runs)).toBe(true);
      expect(t.runs.length).toBeGreaterThan(1);
      for (const run of t.runs) expect(Object.isFrozen(run)).toBe(true);
    });
  });

  describe('noise', () => {
    it('is an exact circle with amp 0 and one surface', () => {
      for (const R of [20, 36, 115, 137.5, 400]) {
        for (const base of AUTHORABLE) {
          const t = build(R, { seed: 77, amp: 0, base });
          const offCircle: number[] = [];
          for (let i = 0; i <= t.n; i++) {
            const theta = ((i % t.n) / t.n) * TAU;
            const exact =
              t.r[i] === R && t.x[i] === Math.cos(theta) * R && t.y[i] === Math.sin(theta) * R;
            if (!exact) offCircle.push(i);
          }
          expect(offCircle).toEqual([]);
          expect(t.minR).toBe(R);
          expect(t.maxR).toBe(R);
          expect(t.maxConcaveKink).toBe(0);
          expect(t.maxDrySlope).toBe(0);
          expect(t.runs).toEqual([{ surface: base, first: 0, count: t.n }]);
        }
      }
    });

    it('gives the same bytes for the same seed', () => {
      const part = {
        seed: 4242,
        amp: 6,
        base: Surface.rock,
        zones: [zone(330, 55, Surface.water), zone(136, 150, Surface.dust)],
        features: [feature(215, 9, 26)],
      };
      const auto = [teeAt(300, 150), greenAt(100, 150)];
      const a = build(150, part, auto);
      const b = build(150, part, auto);
      expect(a).not.toBe(b);
      for (const key of ['r', 'x', 'y', 'invLen2'] as const) {
        expect(bytesOf(a[key]), key).toEqual(bytesOf(b[key]));
      }
      expect(a.surf).toEqual(b.surf);
      expect(a.runs).toEqual(b.runs);
      const { r: _r, x: _x, y: _y, invLen2: _invLen2, ...numbersA } = a;
      const { r: _r2, x: _x2, y: _y2, invLen2: _invLen22, ...numbersB } = b;
      expect(numbersA).toEqual(numbersB);

      const other = build(150, { ...part, seed: 4243 }, auto);
      expect(bytesOf(other.r)).not.toEqual(bytesOf(a.r));
    });

    it('reads seed 0 as a seed like any other', () => {
      // The proof of concept read 0 as "no seed" and used 7.
      const zero = build(60, { seed: 0, amp: 3 });
      const seven = build(60, { seed: 7, amp: 3 });
      expect(bytesOf(zero.r)).not.toEqual(bytesOf(seven.r));
    });

    it('peaks at exactly amp, whatever the seed drew', () => {
      for (const seed of [0, 1, 11, 99, 123456789, 4294967295]) {
        for (const amp of [0.5, 4, 40]) {
          const R = 200;
          const t = build(R, { seed, amp });
          const peak = Math.max(...Array.from(t.r, (r) => Math.abs(r - R)));
          expect(peak).toBeCloseTo(amp, 10);
        }
      }
    });

    it('closes on itself: no step where the last vertex meets the first', () => {
      const t = build(165, { seed: 17, amp: 5 });
      const steps = Array.from({ length: t.n }, (_, i) => Math.abs(t.r[i + 1] - t.r[i]));
      const seam = Math.abs(t.r[0] - t.r[t.n - 1]);
      expect(seam).toBeLessThanOrEqual(Math.max(...steps));
      expect(seam).toBeLessThan(0.5);
    });

    it('draws the same ground as the proof of concept for a given seed', () => {
      // The noise under Pip of hole 1 (seed 11, amp 4) and Chip of hole 6 (seed 4, amp 3). A test
      // cannot import poc/sim.js, so the values are embedded. They were checked against it once:
      // blurring this ground the way the proof of concept did reproduces its outline at every
      // vertex its zones left alone (2,149 of 3,191 across the nine holes, to 6e-14 u). Not bit
      // for bit here, because Math.sin and Math.pow may differ in the last place between engines.
      const pip = build(115, { seed: 11, amp: 4 });
      expect(pip.r[0]).toBeCloseTo(111.80116555097004, 9);
      expect(pip.r[50]).toBeCloseTo(114.92777792374667, 9);
      expect(pip.r[100]).toBeCloseTo(114.17164215473024, 9);
      expect(pip.r[150]).toBeCloseTo(115.40101863782775, 9);

      const chip = build(60, { seed: 4, amp: 3, base: Surface.ice });
      expect(chip.n).toBe(105);
      expect(chip.r[0]).toBeCloseTo(59.627707868699396, 9);
      expect(chip.r[26]).toBeCloseTo(61.348539540404936, 9);
      expect(chip.r[52]).toBeCloseTo(59.85529409536299, 9);
      expect(chip.r[78]).toBeCloseTo(60.079549943877325, 9);
    });

    it('leaves one surface all the way round unshaped, whatever the surface', () => {
      const plain = build(90, { seed: 5, amp: 4 });
      for (const base of [Surface.dust, Surface.water, Surface.lava, Surface.pad]) {
        const t = build(90, { seed: 5, amp: 4, base });
        expect(t.runs).toHaveLength(1);
        expect(bytesOf(t.r), SURFACE_KEYS[base]).toEqual(bytesOf(plain.r));
      }
    });
  });

  describe('features', () => {
    it('adds a bell of height h centred on compass at, with sigma w degrees', () => {
      // n is 96 here, so compass 90 (canvas angle 0) is vertex 0 and compass 0 (up) is vertex 72.
      const R = 36;
      const cases = [
        { at: 90, vertex: 0, w: 8, h: 10 },
        { at: 0, vertex: 72, w: 12, h: -6 },
        { at: 180, vertex: 24, w: 3, h: 4 },
      ];
      for (const { at, vertex, w, h } of cases) {
        const t = build(R, { features: [feature(at, w, h)] });
        expect(t.n).toBe(96);
        const sigma = w * DEG;
        for (let i = 0; i < t.n; i++) {
          const away = Math.min(Math.abs(i - vertex), t.n - Math.abs(i - vertex)) * (TAU / t.n);
          const expected = R + h * Math.exp((-away * away) / (2 * sigma * sigma));
          expect(t.r[i]).toBeCloseTo(expected, 10);
        }
        // The exponent is exactly 0 at the centre, so the full height lands there to the bit.
        expect(t.r[vertex]).toBe(R + h);
      }
    });

    it('adds features together', () => {
      const R = 36;
      const hill = feature(90, 8, 10);
      const dip = feature(120, 5, -3);
      const both = build(R, { features: [hill, dip] });
      const hillOnly = build(R, { features: [hill] });
      const dipOnly = build(R, { features: [dip] });
      for (let i = 0; i < both.n; i++) {
        expect(both.r[i] - R).toBeCloseTo(hillOnly.r[i] - R + (dipOnly.r[i] - R), 10);
      }
    });

    it('stays finite for the narrowest feature the format allows, centred on a vertex', () => {
      for (const R of [20, 200, 400]) {
        // Compass 90 is vertex 0 on every planet.
        const w = CONFIG.limits.featureWMin;
        const t = build(R, { features: [feature(90, w, 30)] });
        expect(Array.from(t.r).every(Number.isFinite)).toBe(true);
        expect(Array.from(t.x).every(Number.isFinite)).toBe(true);
        expect(Array.from(t.y).every(Number.isFinite)).toBe(true);
        expect(Array.from(t.invLen2).every(Number.isFinite)).toBe(true);
        expect(t.r[0]).toBe(R + 30);
        expect(t.maxR).toBe(R + 30);
        // A spike one vertex wide: its neighbours get a share and the far side gets none.
        expect(t.r[1]).toBeLessThan(R + 30);
        expect(t.r[Math.floor(t.n / 2)]).toBe(R);
        expect(Number.isFinite(t.maxConcaveKink)).toBe(true);
        expect(Number.isFinite(t.maxDrySlope)).toBe(true);
        expect(t.maxDrySlope).toBeGreaterThan(0);
      }
    });
  });

  describe('paint', () => {
    // With n 96 the middle of segment i is at compass 91.875 + 3.75 * i, so the segments a zone
    // takes can be counted by hand.
    const R = 36;
    const painted = (t: Terrain, surface: SurfaceId): number[] =>
      t.surf.flatMap((s, i) => (s === surface ? [i] : []));
    const range = (first: number, last: number): number[] =>
      Array.from({ length: last - first + 1 }, (_, k) => first + k);

    it('gives a segment the surface of the zone over its middle', () => {
      const t = build(R, { zones: [zone(100, 190, Surface.rubber)] });
      expect(t.n).toBe(96);
      // 103.125 (segment 3) to 189.375 (segment 26).
      expect(painted(t, Surface.rubber)).toEqual(range(3, 26));
      expect(painted(t, Surface.rock)).toEqual([...range(0, 2), ...range(27, 95)]);
    });

    it('runs a zone clockwise from `from` to `to`, across compass 0 if need be', () => {
      const t = build(R, { zones: [zone(330, 55, Surface.water)] });
      // 331.875 (segment 64) round to 54.375 (segment 86).
      expect(painted(t, Surface.water)).toEqual(range(64, 86));

      // The other way round the same two angles is the rest of the planet.
      const rest = build(R, { zones: [zone(55, 330, Surface.water)] });
      expect(painted(rest, Surface.water)).toEqual([...range(0, 63), ...range(87, 95)]);
    });

    it('lets a later zone win', () => {
      const rough = zone(100, 190, Surface.rubber);
      const sand = zone(150, 170, Surface.dust);
      const sandLast = build(R, { zones: [rough, sand] });
      // 151.875 (segment 16) to 166.875 (segment 20).
      expect(painted(sandLast, Surface.dust)).toEqual(range(16, 20));
      expect(painted(sandLast, Surface.rubber)).toEqual([...range(3, 15), ...range(21, 26)]);

      const roughLast = build(R, { zones: [sand, rough] });
      expect(painted(roughLast, Surface.dust)).toEqual([]);
      expect(painted(roughLast, Surface.rubber)).toEqual(range(3, 26));
    });

    it('paints the auto zones over the authored ones, and two that overlap make one flat', () => {
      const zones = [zone(100, 190, Surface.rubber)];
      const one: AutoZone = { surface: Surface.pad, centre: 150, halfWidth: 10 };
      const two: AutoZone = { surface: Surface.pad, centre: 165, halfWidth: 10 };
      // One: 140.625 (segment 13) to 159.375 (segment 18). Two: 155.625 (17) to 174.375 (22).
      const first = build(R, { zones }, [one, two]);
      expect(painted(first, Surface.pad)).toEqual(range(13, 22));
      expect(painted(first, Surface.rubber)).toEqual([...range(3, 12), ...range(23, 26)]);
      expect(runsOf(first, Surface.pad)).toEqual([{ surface: Surface.pad, first: 13, count: 10 }]);

      // Both are pads, so the order they are painted in shows nowhere.
      const second = build(R, { zones }, [two, one]);
      expect(Array.from(second.r)).toEqual(Array.from(first.r));
      expect(second.surf).toEqual(first.surf);
    });

    it('centres an auto zone on its angle, across compass 0 if need be', () => {
      const t = build(R, {}, [{ surface: Surface.pad, centre: 2, halfWidth: 12 }]);
      // 350 round to 14: 350.625 (segment 69) to 13.125 (segment 75).
      expect(painted(t, Surface.pad)).toEqual(range(69, 75));
    });

    it('takes a segment whose middle is exactly on the edge of a zone', () => {
      // The rule is inclusive at both ends. The middle of segment 20 is this zone's end to the
      // bit, so both sides of the comparison are the same sum.
      const toMiddle = build(R, { zones: [zone(100, midCompass(20, 96), Surface.rubber)] });
      expect(painted(toMiddle, Surface.rubber)).toEqual(range(3, 20));
      const fromMiddle = build(R, { zones: [zone(midCompass(3, 96), 150, Surface.rubber)] });
      expect(painted(fromMiddle, Surface.rubber)).toEqual(range(3, 15));

      // An auto zone likewise: 8 either side of a centre 8 short of that middle, which whole
      // powers of two keep exact. It runs from 150.875 (segment 16 is at 151.875) to the middle.
      const centre = midCompass(20, 96) - 8;
      const auto = build(R, {}, [{ surface: Surface.pad, centre, halfWidth: 8 }]);
      expect(painted(auto, Surface.pad)).toEqual(range(16, 20));
    });

    it('paints nothing for a zone that ends where it starts', () => {
      // The proof of concept read this as the whole planet. Here it means what it says.
      const t = build(R, { zones: [zone(100, 100, Surface.water)] });
      expect(painted(t, Surface.water)).toEqual([]);
      expect(t.runs).toHaveLength(1);
    });

    it('lists the runs in order from the first boundary, and the last one wraps', () => {
      // Compass 90 is canvas angle 0, where segment 0 starts.
      const fromZero = build(R, { zones: [zone(90, 180, Surface.rubber)] });
      expect(fromZero.runs).toEqual([
        { surface: Surface.rubber, first: 0, count: 24 },
        { surface: Surface.rock, first: 24, count: 72 },
      ]);

      const acrossZero = build(R, { zones: [zone(45, 135, Surface.rubber)] });
      expect(acrossZero.runs).toEqual([
        { surface: Surface.rock, first: 12, count: 72 },
        { surface: Surface.rubber, first: 84, count: 24 },
      ]);

      const several = build(R, {
        zones: [zone(100, 190, Surface.rubber), zone(150, 170, Surface.dust)],
      });
      expect(several.runs).toEqual([
        { surface: Surface.rubber, first: 3, count: 13 },
        { surface: Surface.dust, first: 16, count: 5 },
        { surface: Surface.rubber, first: 21, count: 6 },
        { surface: Surface.rock, first: 27, count: 72 },
      ]);
    });

    describe('zoneOwners', () => {
      it('names the last authored zone over each segment, and -1 for the base', () => {
        const rough = zone(100, 190, Surface.rubber);
        const sand = zone(150, 170, Surface.dust);
        const owners = Array.from(zoneOwners(96, [rough, sand]));
        const expected = Array.from({ length: 96 }, (_, i) =>
          i >= 16 && i <= 20 ? 1 : i >= 3 && i <= 26 ? 0 : -1,
        );
        expect(owners).toEqual(expected);

        // The same zones the other way round: the bunker owns nothing.
        const hidden = Array.from(zoneOwners(96, [sand, rough]));
        expect(hidden.includes(0)).toBe(false);
        expect(hidden.filter((owner) => owner === 1)).toHaveLength(24);

        expect(Array.from(zoneOwners(96, []))).toEqual(new Array(96).fill(-1));
      });

      it('throws RangeError for a segment count or a zone angle that makes no sense', () => {
        const rough = zone(100, 190, Surface.rubber);
        for (const n of [0, -96, 96.5, NaN, Infinity]) {
          expect(() => zoneOwners(n, [rough]), String(n)).toThrow(RangeError);
        }
        for (const bad of [NaN, Infinity, -Infinity]) {
          expect(() => zoneOwners(96, [rough, { ...rough, from: bad }])).toThrow(RangeError);
          expect(() => zoneOwners(96, [{ ...rough, to: bad }])).toThrow(RangeError);
        }
      });

      it('agrees with the paint of a built planet, under the pads too', () => {
        const rng = createRng(31);
        for (let k = 0; k < 60; k++) {
          const { R: radius, spec, auto } = randomCase(rng);
          const t = buildTerrain(radius, spec, auto, CONFIG);
          const owners = zoneOwners(t.n, spec.zones);
          const wrong: number[] = [];
          for (let i = 0; i < t.n; i++) {
            const authored = owners[i] < 0 ? spec.base : spec.zones[owners[i]].surface;
            const auto = t.surf[i] === Surface.pad;
            if (!auto && t.surf[i] !== authored) wrong.push(i);
          }
          expect(wrong).toEqual([]);
        }
      });
    });
  });

  describe('shapes', () => {
    const R = 200;
    /** Height of each vertex above the nominal radius. */
    const heights = (t: Terrain, vertices: number[]): number[] => vertices.map((v) => t.r[v] - R);

    describe('bunkers', () => {
      it('dip by dustDepth times a half sine between their rims', () => {
        const t = build(R, { zones: [zone(60, 85, Surface.dust)] });
        const run = onlyRun(t, Surface.dust);
        expect(run.count * segOf(t, R)).toBeGreaterThan(80);
        verticesOf(run, t.n).forEach((v, k) => {
          const dip = tc.dustDepth * Math.sin((PI * k) / run.count);
          expect(t.r[v]).toBeCloseTo(R - dip, 10);
        });
        expect(t.minR).toBeCloseTo(R - tc.dustDepth, 10);
        // The rims and everything outside are untouched.
        const outside = t.runs.filter((other) => other !== run).flatMap((o) => verticesOf(o, t.n));
        expect(outside.every((v) => t.r[v] === R)).toBe(true);
      });

      it('are made shallower when narrow, so the dip is never steeper than dustMaxSlope', () => {
        const flat = build(R);
        for (const count of [2, 3, 5, 6]) {
          const t = build(R, {
            zones: [zoneOverSegments(40, 40 + count - 1, flat.n, Surface.dust)],
          });
          const run = onlyRun(t, Surface.dust);
          expect(run).toEqual({ surface: Surface.dust, first: 40, count });
          const width = count * segOf(t, R);
          const depth = (tc.dustMaxSlope * width) / PI;
          expect(depth).toBeLessThan(tc.dustDepth);
          verticesOf(run, t.n).forEach((v, k) => {
            expect(t.r[v]).toBeCloseTo(R - depth * Math.sin((PI * k) / count), 10);
          });
          // Rise over run of each wall segment, on ground that was level to begin with.
          const steepest = Math.max(
            ...verticesOf(run, t.n)
              .slice(1)
              .map((v) => Math.abs(t.r[v] - t.r[v - 1])),
          );
          expect(steepest / segOf(t, R)).toBeLessThanOrEqual(tc.dustMaxSlope);
          expect(steepest / segOf(t, R)).toBeGreaterThan(0.6 * tc.dustMaxSlope);
        }
        // Wide enough for the full depth: 25.2 u is just past dustDepth * PI / dustMaxSlope.
        const wide = build(R, { zones: [zoneOverSegments(40, 46, flat.n, Surface.dust)] });
        expect(7 * segOf(wide, R)).toBeGreaterThan((tc.dustDepth * PI) / tc.dustMaxSlope);
        expect(wide.r[40 + 3]).toBeCloseTo(R - tc.dustDepth * Math.sin((PI * 3) / 7), 10);
      });

      it('have no dip when one segment wide', () => {
        const flat = build(R);
        const t = build(R, { zones: [zoneOverSegments(40, 40, flat.n, Surface.dust)] });
        expect(onlyRun(t, Surface.dust).count).toBe(1);
        expect(bytesOf(t.r)).toEqual(bytesOf(flat.r));
      });
    });

    describe('liquids', () => {
      it('sit in a basin: full depth liquidBlend in from each shore, never above shoreDepth', () => {
        const t = build(R, { zones: [zone(100, 160, Surface.water)] });
        const run = onlyRun(t, Surface.water);
        const seg = segOf(t, R);
        expect(run.count * seg).toBeGreaterThan(200);
        interiorOf(run, t.n).forEach((v, index) => {
          const k = index + 1;
          const fromShore = Math.min(k, run.count - k) * seg;
          const bed = mix(0, -tc.liquidDepth, smooth(Math.min(1, fromShore / tc.liquidBlend)));
          expect(t.r[v]).toBeCloseTo(R + Math.min(bed, -tc.shoreDepth), 10);
        });
        // Three segments in (10.8 u) the bed is at full depth, to the bit.
        const third = (run.first + 3) % t.n;
        const middle = (run.first + Math.floor(run.count / 2)) % t.n;
        expect(t.r[third]).toBe(R - tc.liquidDepth);
        expect(t.r[middle]).toBe(R - tc.liquidDepth);
        expect(t.minR).toBe(R - tc.liquidDepth);
      });

      it('put a bank at each rim and ease the ground up to it over bankBlend', () => {
        const t = build(R, { zones: [zone(100, 160, Surface.water)] });
        const run = onlyRun(t, Surface.water);
        const n = t.n;
        const seg = segOf(t, R);
        const end = (run.first + run.count) % n;
        expect(t.r[run.first]).toBe(R + tc.bankHeight);
        expect(t.r[end]).toBe(R + tc.bankHeight);
        expect(t.maxR).toBe(R + tc.bankHeight);
        for (const j of [1, 2, 3, 4]) {
          const eased =
            j * seg < tc.bankBlend ? tc.bankHeight * smooth(1 - (j * seg) / tc.bankBlend) : 0;
          expect(t.r[(run.first + n - j) % n]).toBeCloseTo(R + eased, 10);
          expect(t.r[(end + j) % n]).toBeCloseTo(R + eased, 10);
        }
        // Two segments out is inside the blend, three is not.
        expect(t.r[(end + 2) % n]).toBeGreaterThan(R);
        expect(t.r[(end + 3) % n]).toBe(R);
      });

      it('keep the bed under the surface where the ground was high', () => {
        const hill = feature(130, 25, 20);
        const natural = build(R, { features: [hill] });
        const t = build(R, { features: [hill], zones: [zone(100, 160, Surface.water)] });
        const run = onlyRun(t, Surface.water);
        const interior = interiorOf(run, t.n);
        expect(interior.every((v) => t.r[v] <= R - tc.shoreDepth)).toBe(true);
        // One segment in, the blend alone would leave the bed well above the surface.
        const first = interior[0];
        const blended = mix(
          natural.r[first] - R,
          -tc.liquidDepth,
          smooth(segOf(t, R) / tc.liquidBlend),
        );
        expect(blended).toBeGreaterThan(5);
        expect(t.r[first]).toBe(R - tc.shoreDepth);
      });

      it('never lower ground that is already above the bank', () => {
        const hill = feature(130, 25, 20);
        const natural = build(R, { features: [hill] });
        const t = build(R, { features: [hill], zones: [zone(100, 160, Surface.water)] });
        const run = onlyRun(t, Surface.water);
        const n = t.n;
        const end = (run.first + run.count) % n;
        const near = [run.first, end, (run.first + n - 1) % n, (end + 1) % n, (end + 2) % n];
        for (const v of near) {
          expect(natural.r[v] - R).toBeGreaterThan(tc.bankHeight);
          expect(Object.is(t.r[v], natural.r[v])).toBe(true);
        }
      });

      it('bank a liquid one segment wide, and bed one two segments wide', () => {
        const flat = build(R);
        const one = build(R, { zones: [zoneOverSegments(50, 50, flat.n, Surface.lava)] });
        expect(onlyRun(one, Surface.lava)).toEqual({ surface: Surface.lava, first: 50, count: 1 });
        expect(heights(one, [50, 51])).toEqual([R + tc.bankHeight - R, R + tc.bankHeight - R]);

        const two = build(R, { zones: [zoneOverSegments(50, 51, flat.n, Surface.lava)] });
        expect(onlyRun(two, Surface.lava).count).toBe(2);
        expect(two.r[50]).toBe(R + tc.bankHeight);
        expect(two.r[52]).toBe(R + tc.bankHeight);
        // Its one inner vertex is a full segment from shore, which is all of this narrow blend.
        expect(two.r[51]).toBe(R - tc.liquidDepth);
      });

      it('put a bank between two different liquids that meet', () => {
        const flat = build(R);
        const t = build(R, {
          zones: [
            zoneOverSegments(40, 59, flat.n, Surface.water),
            zoneOverSegments(60, 79, flat.n, Surface.lava),
          ],
        });
        expect(runsOf(t, Surface.water, Surface.lava)).toHaveLength(2);
        expect(t.r[60]).toBe(R + tc.bankHeight);
        expect(t.r[59]).toBeLessThanOrEqual(R - tc.shoreDepth);
        expect(t.r[61]).toBeLessThanOrEqual(R - tc.shoreDepth);
      });

      it('bank the rim itself even with no blend at all', () => {
        const sheer = deriveConfig(CONFIG, { terrain: { bankBlend: 0, liquidBlend: 0 } });
        const t = build(R, { zones: [zone(100, 160, Surface.water)] }, [], sheer);
        const run = onlyRun(t, Surface.water);
        const n = t.n;
        const end = (run.first + run.count) % n;
        expect(t.r[run.first]).toBe(R + tc.bankHeight);
        expect(t.r[end]).toBe(R + tc.bankHeight);
        // Nothing eases up to the bank, and the bed is at full depth from the first vertex in.
        expect(t.r[(run.first + n - 1) % n]).toBe(R);
        expect(t.r[(end + 1) % n]).toBe(R);
        expect(interiorOf(run, n).every((v) => t.r[v] === R - tc.liquidDepth)).toBe(true);
      });
    });

    describe('flats', () => {
      it('level two pads with the natural ground at their centres', () => {
        const part = { seed: 11, amp: 4, features: [feature(350, 8, 10)] };
        const natural = build(115, part);
        const t = build(115, part, [teeAt(305, 115), greenAt(48, 115)]);
        const tee = padRunAt(t, 305);
        const green = padRunAt(t, 48);
        // 22 u and 38 u either side, in segments of about 3.6 u.
        expect(tee.count).toBe(12);
        expect(green.count).toBe(21);

        const teeLevel = surfaceRadius(natural, compassToRad(305));
        const greenLevel = surfaceRadius(natural, compassToRad(48));
        expect(Math.abs(teeLevel - greenLevel)).toBeGreaterThan(1);
        for (const v of verticesOf(tee, t.n)) expect(t.r[v]).toBe(t.r[tee.first]);
        for (const v of verticesOf(green, t.n)) expect(t.r[v]).toBe(t.r[green.first]);
        expect(t.r[tee.first]).toBeCloseTo(teeLevel, 9);
        expect(t.r[green.first]).toBeCloseTo(greenLevel, 9);
      });

      it('ease the ground onto the flat over flatBlend and touch nothing further out', () => {
        const part = { seed: 23, amp: 6 };
        const natural = build(R, part);
        const t = build(R, part, [teeAt(200, R)]);
        const run = onlyRun(t, Surface.pad);
        const seg = segOf(t, R);
        const level = t.r[run.first];
        for (let v = 0; v < t.n; v++) {
          const d = stepsFrom(run, v, t.n) * seg;
          if (d === 0) continue;
          if (d >= tc.flatBlend) {
            expect(Object.is(t.r[v], natural.r[v])).toBe(true);
          } else {
            const eased = mix(natural.r[v], level, smooth(1 - d / tc.flatBlend));
            expect(t.r[v]).toBeCloseTo(eased, 10);
          }
        }
        // The blend reaches three segments (10.8 u) and stops short of the fourth (14.4 u).
        const end = (run.first + run.count) % t.n;
        expect(t.r[(end + 3) % t.n]).not.toBe(natural.r[(end + 3) % t.n]);
      });

      it('sit at least bank high when a liquid is within flatBlend plus bankBlend', () => {
        const flat = build(R, {}, [teeAt(200, R)]);
        const tee = onlyRun(flat, Surface.pad);
        const n = flat.n;
        const seg = segOf(flat, R);
        const end = tee.first + tee.count;
        const reach = tc.flatBlend + tc.bankBlend;
        const levels: number[] = [];
        for (const gap of [0, 1, 3, 6, 7, 9]) {
          for (const side of ['after', 'before'] as const) {
            const water =
              side === 'after'
                ? zoneOverSegments(end + gap, end + gap + 19, n, Surface.water)
                : zoneOverSegments(
                    tee.first - gap - 20 + n,
                    tee.first - gap - 1 + n,
                    n,
                    Surface.water,
                  );
            const t = build(R, { zones: [water] }, [teeAt(200, R)]);
            const run = onlyRun(t, Surface.pad);
            expect(run).toEqual(tee);
            expect(gapBetween(run, onlyRun(t, Surface.water), n)).toBe(gap);
            // Natural ground is the nominal radius here, which is under the bank.
            const expected = gap * seg <= reach ? R + tc.bankHeight : R;
            for (const v of verticesOf(run, n)) expect(t.r[v]).toBe(expected);
            levels.push(t.r[run.first]);
          }
        }
        // 6 segments is 21.6 u and 7 is 25.2 u, either side of the 24 u reach.
        expect(6 * seg).toBeLessThan(reach);
        expect(7 * seg).toBeGreaterThan(reach);
        expect(new Set(levels)).toEqual(new Set([R + tc.bankHeight, R]));
      });

      it('keep two pads both exactly flat when they are 14 u apart', () => {
        // A hill under the green, so the two flats sit at different heights and the ground
        // between them has somewhere to go.
        const part = { seed: 8, amp: 6, features: [feature(120, 6, 12)] };
        const seenGaps = new Set<number>();
        let closest = Infinity;
        for (let teeCentre = 80; teeCentre <= 106; teeCentre += 0.05) {
          const t = build(R, part, [teeAt(teeCentre, R), greenAt(120, R)]);
          const tee = padRunAt(t, teeCentre);
          const green = padRunAt(t, 120);
          // One run when the two zones meet; otherwise the segments between them.
          const gap = tee === green ? 0 : gapBetween(tee, green, t.n);
          seenGaps.add(gap);
          if (gap === 0) continue; // They share a vertex or a run: the validator's pads-overlap.

          const arc = gap * segOf(t, R);
          for (const v of verticesOf(tee, t.n)) expect(t.r[v]).toBe(t.r[tee.first]);
          for (const v of verticesOf(green, t.n)) expect(t.r[v]).toBe(t.r[green.first]);
          if (arc >= tc.flatBlend && arc < closest) {
            closest = arc;
            expect(Math.abs(t.r[tee.first] - t.r[green.first])).toBeGreaterThan(1);
          }
        }
        // The closest the mesh allows at or past flatBlend: 4 segments of 3.6 u.
        expect(closest).toBeGreaterThanOrEqual(tc.flatBlend);
        expect(closest).toBeLessThan(tc.flatBlend + segOf(build(R), R));
        // Closer gaps were covered too, down to a single segment.
        expect([...seenGaps].sort((a, b) => a - b).slice(0, 5)).toEqual([0, 1, 2, 3, 4]);
      });

      it('level two pads that overlap as one flat, at the centre of the zone that starts it', () => {
        // The validator's pads-overlap forbids this. The build still makes one exact flat: the
        // run is levelled at the natural ground of the centre of the zone that painted its first
        // segment, here the narrower pad at 110, whose far half the wider one at 120 takes.
        const part = { seed: 8, amp: 6, features: [feature(120, 6, 12)] };
        const natural = build(R, part);
        const t = build(R, part, [teeAt(110, R), greenAt(120, R)]);
        const run = onlyRun(t, Surface.pad);
        expect(padRunAt(t, 110)).toBe(run);
        expect(padRunAt(t, 120)).toBe(run);
        const level = surfaceRadius(natural, compassToRad(110));
        for (const v of verticesOf(run, t.n)) expect(t.r[v]).toBeCloseTo(level, 9);
        // Not the height the other zone's centre would have given.
        expect(Math.abs(surfaceRadius(natural, compassToRad(120)) - level)).toBeGreaterThan(1);
      });

      it('level a pad inside another at the centre of the zone that painted the run first', () => {
        // The narrow pad at 123 is painted last, inside the wide one at 120. The one run is
        // levelled at the natural ground of the wide pad's centre, since that pad painted its
        // first segment.
        const part = { seed: 8, amp: 6, features: [feature(120, 6, 12)] };
        const natural = build(R, part);
        const t = build(R, part, [greenAt(120, R), teeAt(123, R)]);
        const run = onlyRun(t, Surface.pad);
        const level = surfaceRadius(natural, compassToRad(120));
        for (const v of verticesOf(run, t.n)) expect(t.r[v]).toBeCloseTo(level, 9);
        expect(level - surfaceRadius(natural, compassToRad(123))).toBeGreaterThan(1);
      });

      it('level a flat whose centre lies between the last vertex and the first', () => {
        // Compass 90 is vertex 0, so a centre just short of it reads the natural ground across
        // the closing vertex.
        const part = { seed: 23, amp: 6 };
        const natural = build(R, part);
        const n = natural.n;
        const centre = compassToRad(89.5);
        expect(segmentAt(natural, centre)).toBe(n - 1);
        const level = surfaceRadius(natural, centre);
        expect(Math.min(natural.r[n - 1], natural.r[0])).toBeLessThanOrEqual(level);
        expect(Math.max(natural.r[n - 1], natural.r[0])).toBeGreaterThanOrEqual(level);
        // Well off the nominal radius, so a wrong value for the closing vertex would show.
        expect(Math.abs(natural.r[0] - R)).toBeGreaterThan(1);

        const t = build(R, part, [teeAt(89.5, R)]);
        const run = onlyRun(t, Surface.pad);
        for (const v of verticesOf(run, n)) expect(t.r[v]).toBe(t.r[run.first]);
        expect(t.r[run.first]).toBeCloseTo(level, 9);
      });

      it('count a liquid exactly flatBlend plus bankBlend away as near', () => {
        const bare = build(R, {}, [teeAt(200, R)]);
        const tee = onlyRun(bare, Surface.pad);
        const n = bare.n;
        const end = tee.first + tee.count;
        // A reach of exactly three segments, so a gap of three is on the limit to the bit.
        const exact = deriveConfig(CONFIG, {
          terrain: { flatBlend: 3 * segOf(bare, R), bankBlend: 0 },
        });
        for (const [gap, expected] of [
          [3, R + tc.bankHeight],
          [4, R],
        ]) {
          const water = zoneOverSegments(end + gap, end + gap + 19, n, Surface.water);
          const t = build(R, { zones: [water] }, [teeAt(200, R)], exact);
          const run = onlyRun(t, Surface.pad);
          expect(run).toEqual(tee);
          expect(gapBetween(run, onlyRun(t, Surface.water), n)).toBe(gap);
          for (const v of verticesOf(run, n)) expect(t.r[v]).toBe(expected);
        }
      });

      it('level with no easing when flatBlend is 0', () => {
        const part = { seed: 23, amp: 6 };
        const abrupt = deriveConfig(CONFIG, { terrain: { flatBlend: 0 } });
        const natural = build(R, part, [], abrupt);
        const t = build(R, part, [teeAt(200, R)], abrupt);
        const run = onlyRun(t, Surface.pad);
        for (let v = 0; v < t.n; v++) {
          if (stepsFrom(run, v, t.n) === 0) expect(t.r[v]).toBe(t.r[run.first]);
          else expect(Object.is(t.r[v], natural.r[v])).toBe(true);
        }
      });
    });

    describe('order', () => {
      it('eases a bunker that is already dug onto a tee beside it', () => {
        const bare = build(R, {}, [teeAt(200, R)]);
        const tee = onlyRun(bare, Surface.pad);
        const n = bare.n;
        const seg = segOf(bare, R);
        const end = tee.first + tee.count;
        const t = build(R, { zones: [zoneOverSegments(end, end + 9, n, Surface.dust)] }, [
          teeAt(200, R),
        ]);
        const sand = onlyRun(t, Surface.dust);
        expect(sand).toEqual({ surface: Surface.dust, first: end % n, count: 10 });
        for (let k = 1; k < 10; k++) {
          const dug = -tc.dustDepth * Math.sin((PI * k) / 10);
          // The tee is at the nominal radius here. Three segments are inside its blend.
          const eased =
            k * seg < tc.flatBlend ? mix(dug, 0, smooth(1 - (k * seg) / tc.flatBlend)) : dug;
          expect(t.r[(end + k) % n]).toBeCloseTo(R + eased, 10);
        }
        expect(3 * seg).toBeLessThan(tc.flatBlend);
        expect(t.r[(end + 3) % n]).not.toBeCloseTo(R - tc.dustDepth * Math.sin((PI * 3) / 10), 3);
      });

      it('eases the ground onto a tee first and banks it for a liquid afterwards', () => {
        // A tee on a small hill, three segments of fairway, then water. Vertex `end` closes the
        // tee and `end + 3` is the water's rim. The two between are in the tee's blend and in the
        // bank's, and the natural ground there is under the bank.
        const hill = [feature(200, 2, 8)];
        const natural = build(R, { features: hill });
        const bare = build(R, { features: hill }, [teeAt(200, R)]);
        const tee = onlyRun(bare, Surface.pad);
        const n = bare.n;
        const seg = segOf(bare, R);
        const end = tee.first + tee.count;
        const water = zoneOverSegments(end + 3, end + 22, n, Surface.water);
        const t = build(R, { features: hill, zones: [water] }, [teeAt(200, R)]);
        expect(onlyRun(t, Surface.water).first).toBe((end + 3) % n);

        const bank = tc.bankHeight;
        const level = t.r[tee.first] - R;
        const ground = (v: number): number => natural.r[v % n] - R;
        expect(level).toBeGreaterThan(5);
        expect(ground(end + 1)).toBeLessThan(bank);
        expect(ground(end + 2)).toBeLessThan(bank);

        const ontoTee = (h: number, steps: number): number =>
          mix(h, level, smooth(1 - (steps * seg) / tc.flatBlend));
        const ontoBank = (h: number, steps: number): number =>
          mix(h, Math.max(h, bank), smooth(1 - (steps * seg) / tc.bankBlend));
        expect(t.r[(end + 1) % n]).toBeCloseTo(R + ontoBank(ontoTee(ground(end + 1), 1), 2), 9);
        expect(t.r[(end + 2) % n]).toBeCloseTo(R + ontoBank(ontoTee(ground(end + 2), 2), 1), 9);
        // The rim is 10.8 u from the tee, inside its blend, which lifts it past the bank.
        const rim = ontoTee(ground(end + 3), 3);
        expect(rim).toBeGreaterThan(bank);
        expect(t.r[(end + 3) % n]).toBeCloseTo(R + rim, 9);
        // Banking first and easing second would give something else, so this pins the order.
        const otherOrder = ontoTee(ontoBank(ground(end + 2), 1), 2);
        expect(Math.abs(otherOrder - ontoBank(ontoTee(ground(end + 2), 2), 1))).toBeGreaterThan(
          0.05,
        );

        // The first vertex of the bed is 14.4 u from the tee, outside its blend, so the bed is dug
        // from the natural ground.
        const bed = mix(ground(end + 4), -tc.liquidDepth, smooth(seg / tc.liquidBlend));
        expect(t.r[(end + 4) % n]).toBeCloseTo(R + Math.min(bed, -tc.shoreDepth), 9);
      });

      it('levels the pads in run order, so ground between two of them is eased twice', () => {
        const part = { seed: 8, amp: 6, features: [feature(120, 6, 12)] };
        const natural = build(R, part);
        let checked = 0;
        for (let teeCentre = 80; teeCentre <= 106 && checked === 0; teeCentre += 0.05) {
          const t = build(R, part, [teeAt(teeCentre, R), greenAt(120, R)]);
          const tee = padRunAt(t, teeCentre);
          const green = padRunAt(t, 120);
          if (tee === green || gapBetween(tee, green, t.n) !== 4) continue;
          const n = t.n;
          const seg = segOf(t, R);
          const end = (tee.first + tee.count) % n;
          expect((end + 4) % n).toBe(green.first);
          const teeLevel = t.r[tee.first];
          const greenLevel = t.r[green.first];
          for (const k of [1, 2, 3]) {
            const v = (end + k) % n;
            const afterTee = mix(natural.r[v], teeLevel, smooth(1 - (k * seg) / tc.flatBlend));
            const afterGreen = mix(
              afterTee,
              greenLevel,
              smooth(1 - ((4 - k) * seg) / tc.flatBlend),
            );
            expect(t.r[v]).toBeCloseTo(afterGreen, 9);
          }
          // The other order differs by far more than the tolerance above.
          const w = smooth(1 - (2 * seg) / tc.flatBlend);
          expect(Math.abs(w * w * (greenLevel - teeLevel))).toBeGreaterThan(0.1);
          checked++;
        }
        expect(checked).toBe(1);
      });
    });

    it('shapes only what the rules reach, on planets nobody designed', () => {
      const rng = createRng(2718);
      let shaped = 0;
      let untouched = 0;
      for (let k = 0; k < 200; k++) {
        const { R: radius, spec, auto } = randomCase(rng);
        const t = buildTerrain(radius, spec, auto, CONFIG);
        if (t.runs.length === 1) continue;
        const natural = buildTerrain(radius, { ...spec, zones: [] }, [], CONFIG);
        expect(natural.runs).toHaveLength(1);
        const n = t.n;
        const seg = segOf(t, radius);
        const moved: number[] = [];
        for (let v = 0; v < n; v++) {
          const inReach = t.runs.some((run) => {
            const d = stepsFrom(run, v, n) * seg;
            if (run.surface === Surface.dust) return interiorOf(run, n).includes(v);
            if (run.surface === Surface.pad) return d < tc.flatBlend;
            if (isLiquid(run.surface)) return d < tc.bankBlend;
            return false;
          });
          if (inReach) shaped++;
          else if (Object.is(t.r[v], natural.r[v])) untouched++;
          else moved.push(v);
        }
        expect(moved).toEqual([]);
      }
      expect(shaped).toBeGreaterThan(5000);
      expect(untouched).toBeGreaterThan(5000);
    });
  });

  describe('invariants', () => {
    it('hold on planets like the launch holes: level flats, banked rims, sunk beds', () => {
      // Shaped like planets of the nine: a lagoon with bunkers at the water's edge, a planet with
      // a hill and a bunker, a small moon with a green, a lava world.
      const planets: Case[] = [
        {
          R: 165,
          spec: specOf({
            seed: 17,
            amp: 5,
            zones: [
              zone(120, 250, Surface.water),
              zone(290, 40, Surface.water),
              zone(250, 262, Surface.dust),
              zone(108, 120, Surface.dust),
            ],
          }),
          auto: [greenAt(75, 165)],
        },
        {
          R: 115,
          spec: specOf({
            seed: 11,
            amp: 4,
            zones: [zone(140, 230, Surface.rubber), zone(8, 22, Surface.dust)],
            features: [feature(350, 8, 10)],
          }),
          auto: [teeAt(305, 115), greenAt(48, 115)],
        },
        {
          R: 46,
          spec: specOf({ seed: 29, amp: 2.5, base: Surface.rock }),
          auto: [greenAt(0, 46)],
        },
        {
          R: 150,
          spec: specOf({
            seed: 5,
            amp: 4,
            zones: [zone(20, 70, Surface.water), zone(110, 160, Surface.lava)],
          }),
          auto: [teeAt(300, 150), greenAt(240, 150)],
        },
      ];
      for (const { R, spec, auto } of planets) {
        const t = buildTerrain(R, spec, auto, CONFIG);
        expect(invariantBreaches(t, R, true)).toEqual([]);
        expect(runBreaches(t)).toEqual([]);
      }
    });

    it('hold on 400 planets nobody designed', () => {
      const rng = createRng(1618);
      const checked = { flats: 0, rims: 0, beds: 0, touching: 0, floored: 0 };
      for (let k = 0; k < 400; k++) {
        const { R, spec, auto } = randomCase(rng);
        const t = buildTerrain(R, spec, auto, CONFIG);
        const touching = flatsTouch(t);
        // Two pad zones that meet are painted as one run, which is levelled as one flat.
        const merged = runsOf(t, Surface.pad).length < auto.length;
        expect(invariantBreaches(t, R, !touching), `case ${k}`).toEqual([]);
        expect(runBreaches(t), `case ${k}`).toEqual([]);

        // Nothing is ever non-finite or under the floor, whatever the hills and craters did.
        const floor = tc.floorFrac * R;
        expect(Array.from(t.r).every((r) => Number.isFinite(r) && r >= floor)).toBe(true);
        expect(Array.from(t.invLen2).every(Number.isFinite)).toBe(true);
        expect(t.minR).toBe(Math.min(...Array.from(t.r)));
        expect(t.maxR).toBe(Math.max(...Array.from(t.r)));
        expect(t.maxConcaveKink).toBeGreaterThanOrEqual(0);
        expect(t.maxConcaveKink).toBeLessThanOrEqual(PI);
        expect(t.maxDrySlope).toBeGreaterThanOrEqual(0);
        expect(t.maxDrySlope).toBeLessThan(PI / 2);

        if (touching || merged) checked.touching++;
        else checked.flats += runsOf(t, Surface.pad).length;
        if (t.runs.length > 1) {
          for (const run of runsOf(t, Surface.water, Surface.lava)) {
            checked.rims += 2;
            checked.beds += run.count - 1;
          }
        }
        if (t.minR === floor) checked.floored++;
      }
      // The run was not empty of the things it checks.
      expect(checked.flats).toBeGreaterThan(400);
      expect(checked.rims).toBeGreaterThan(400);
      expect(checked.beds).toBeGreaterThan(5000);
      expect(checked.touching).toBeGreaterThan(0);
      expect(checked.floored).toBeGreaterThan(0);
    });

    it('keep a flat beside a liquid level, on every side and at every gap', () => {
      const R = 150;
      const part = { seed: 5, amp: 4 };
      let beside = 0;
      for (let centre = 0; centre < 360; centre += 1.5) {
        const zones = [zone(20, 70, Surface.water), zone(110, 160, Surface.lava)];
        const t = build(R, { ...part, zones }, [teeAt(centre, R), greenAt(centre + 150, R)]);
        if (flatsTouch(t)) continue;
        expect(invariantBreaches(t, R, true), `tee at ${centre}`).toEqual([]);
        const flats = runsOf(t, Surface.pad);
        const liquids = runsOf(t, Surface.water, Surface.lava);
        if (flats.some((f) => liquids.some((l) => gapBetween(f, l, t.n) <= 2))) beside++;
      }
      expect(beside).toBeGreaterThan(20);
    });
  });

  describe('the floor', () => {
    it('stops a crater deeper than the planet at floorFrac * R', () => {
      const R = 100;
      const t = build(R, { features: [feature(0, 20, -1000)] });
      const floor = tc.floorFrac * R;
      expect(floor).toBe(50);
      const atFloor = Array.from(t.r).filter((r) => r === floor);
      expect(atFloor.length).toBeGreaterThan(10);
      expect(t.minR).toBe(floor);
      expect(Array.from(t.r).every((r) => r >= floor)).toBe(true);
      // The far side of the planet is untouched.
      expect(t.maxR).toBe(R);
      expect(Array.from(t.x).every(Number.isFinite)).toBe(true);
      expect(Array.from(t.invLen2).every(Number.isFinite)).toBe(true);
    });

    it('holds for the deepest crater the format allows on the smallest planet', () => {
      const { radiusMin, featureHMax, featureWMax } = CONFIG.limits;
      const t = build(radiusMin, { features: [feature(0, featureWMax, -featureHMax)] });
      expect(radiusMin - featureHMax).toBeLessThan(0);
      expect(t.minR).toBe(tc.floorFrac * radiusMin);
      // The floor sits under what the validator allows, so such a level is still rejected.
      expect(t.minR).toBeLessThan(CONFIG.validate.minDepthFrac * radiusMin);
    });

    it('leaves a round body when every vertex is under it', () => {
      // Two craters as wide and deep as the format allows, on opposite sides of the smallest
      // planet: the ground is more than 60 u down all the way round.
      const craters = [feature(0, 90, -60), feature(180, 90, -60)];
      const t = build(20, { features: craters });
      const floor = tc.floorFrac * 20;
      expect(Array.from(t.r).every((r) => r === floor)).toBe(true);
      // The highest vertex is a floored one too.
      expect(t.minR).toBe(floor);
      expect(t.maxR).toBe(floor);
      expect(t.maxConcaveKink).toBe(0);
      expect(t.maxDrySlope).toBe(0);
    });

    it('follows the config', () => {
      const shallow = deriveConfig(CONFIG, { terrain: { floorFrac: 0.8 } });
      const t = build(100, { features: [feature(0, 20, -1000)] }, [], shallow);
      expect(t.minR).toBe(80);
    });
  });

  describe('bad input', () => {
    const good: Case = {
      R: 100,
      spec: specOf({
        seed: 3,
        amp: 4,
        zones: [zone(10, 60, Surface.dust)],
        features: [feature(200, 10, 8)],
      }),
      auto: [teeAt(300, 100)],
    };

    it('builds the good case the bad ones are made from', () => {
      const t = buildTerrain(good.R, good.spec, good.auto, CONFIG);
      expect(Array.from(t.r).every(Number.isFinite)).toBe(true);
    });

    it('throws RangeError for a radius that is not a finite number above 0', () => {
      for (const R of [NaN, Infinity, -Infinity, 0, -100]) {
        expect(() => buildTerrain(R, good.spec, good.auto, CONFIG), String(R)).toThrow(RangeError);
      }
    });

    it('throws RangeError for any non-finite number in the spec or the auto zones', () => {
      const bads = [NaN, Infinity, -Infinity];
      const { spec, auto } = good;
      const z = spec.zones[0];
      const f = spec.features[0];
      const a = auto[0];
      // Each with the name the error gives it. Several of these would be caught later anyway, as a
      // vertex that is not finite, but that message would not say which number was at fault.
      const specs: [string, (bad: number) => Case][] = [
        ['seed', (bad) => ({ ...good, spec: { ...spec, seed: bad } })],
        ['amp', (bad) => ({ ...good, spec: { ...spec, amp: bad } })],
        ['zones[0].from', (bad) => ({ ...good, spec: { ...spec, zones: [{ ...z, from: bad }] } })],
        ['zones[0].to', (bad) => ({ ...good, spec: { ...spec, zones: [{ ...z, to: bad }] } })],
        [
          'features[0].at',
          (bad) => ({ ...good, spec: { ...spec, features: [{ ...f, at: bad }] } }),
        ],
        ['features[0].w', (bad) => ({ ...good, spec: { ...spec, features: [{ ...f, w: bad }] } })],
        ['features[0].h', (bad) => ({ ...good, spec: { ...spec, features: [{ ...f, h: bad }] } })],
        ['auto[0].centre', (bad) => ({ ...good, auto: [{ ...a, centre: bad }] })],
        ['auto[0].halfWidth', (bad) => ({ ...good, auto: [{ ...a, halfWidth: bad }] })],
      ];
      for (const [name, make] of specs) {
        for (const bad of bads) {
          const made = make(bad);
          const attempt = (): Terrain => buildTerrain(made.R, made.spec, made.auto, CONFIG);
          expect(attempt, `${name} ${bad}`).toThrow(RangeError);
          expect(attempt, `${name} ${bad}`).toThrow(`terrain ${name} must be a finite number`);
        }
      }
    });

    it('throws RangeError when finite input still gives a non-finite vertex', () => {
      // A feature of no width centred on a vertex: 0 / 0 in the bell. Compass 90 is vertex 0.
      expect(() => build(100, { features: [feature(90, 0, 5)] })).toThrow(RangeError);
      expect(() => build(100, { features: [feature(90, 0, 5)] })).toThrow(/vertex 0/);
      // Heights that overflow.
      const huge = [feature(90, 30, 1.7e308), feature(90, 30, 1.7e308)];
      expect(() => build(100, { features: huge })).toThrow(RangeError);
      expect(() => build(100, { features: huge.map((f) => ({ ...f, h: -f.h })) })).toThrow(
        RangeError,
      );
      // A radius that overflows under a height that is itself finite. It takes a body too big for
      // any real config to sample, so the samples are spread out here. Vertex 10 is off both axes:
      // on an axis the missing check would be caught by chance, as a NaN coordinate.
      const sparse = deriveConfig(CONFIG, { terrain: { sampleSpacing: 1e306 } });
      expect(build(2e307, {}, [], sparse).n).toBe(126);
      const spike = feature(radToCompass((10 / 126) * TAU), 0.5, 1.7e308);
      expect(() => build(2e307, { features: [spike] }, [], sparse)).toThrow(
        'terrain vertex 10 is not finite',
      );
    });

    it('throws RangeError when the config leaves no outline to build', () => {
      const noSpacing = deriveConfig(CONFIG, { terrain: { sampleSpacing: 0 } });
      expect(() => build(100, {}, [], noSpacing)).toThrow(RangeError);
      const twoSided = deriveConfig(CONFIG, { terrain: { sampleSpacing: 1000, minSamples: 2 } });
      expect(() => build(100, {}, [], twoSided)).toThrow(RangeError);
      const fractional = deriveConfig(CONFIG, { terrain: { minSamples: 96.5 } });
      expect(() => build(20, {}, [], fractional)).toThrow(RangeError);
      const noFloor = deriveConfig(CONFIG, { terrain: { floorFrac: 0 } });
      expect(() => build(100, { features: [feature(0, 20, -1000)] }, [], noFloor)).toThrow(
        /no length/,
      );
    });
  });

  describe('window', () => {
    it('is asin(reach / minR) in whole segments, rounded up', () => {
      const cases: [Terrain, number][] = [
        // The reach is the largest disc's (the hull's 5 u) plus the skin.
        [build(36, { base: Surface.rubber }), 3], // 2.24 segments
        [build(115, { seed: 11, amp: 4 }), 2],
        [build(400, { seed: 2, amp: 18 }), 2],
        [build(20, { features: [feature(0, 90, -60)] }), 9], // floored at 10 u: 8.44 segments
        // Floored at 10.25 u: 8.22 segments. The angle matters here and not just its sine, which
        // is all a small-angle shortcut would use: reach / minR is 7.83 segments.
        [build(20.5, { features: [feature(0, 90, -60)] }), 9],
      ];
      expect(REACH).toBe(5.25);
      for (const [t, expected] of cases) {
        expect(t.window).toBe(Math.ceil(Math.asin(REACH / t.minR) / (TAU / t.n)));
        expect(t.window).toBe(expected);
      }
      // The case where the angle and its sine round to different counts.
      const shallow = cases[4][0];
      expect(Math.ceil(REACH / shallow.minR / (TAU / shallow.n))).toBe(8);
    });

    it('looks all the way round a body no bigger than the reach of the hull', () => {
      const bigBall = deriveConfig(CONFIG, { lander: { hullRadius: 40 } });
      const t = build(20, {}, [], bigBall);
      expect(t.window).toBe(48);
      expect(2 * t.window + 1).toBeGreaterThanOrEqual(t.n);
    });

    it('covers a brute-force search over every segment, for 10,000 ball positions a planet', () => {
      const planets: [string, Terrain][] = [
        ['Boing', build(36, { base: Surface.rubber })],
        [
          'smallest, cratered to the floor',
          build(20, { seed: 6, amp: 0.9, features: [feature(0, 90, -60)] }),
        ],
        [
          'Pip',
          build(
            115,
            {
              seed: 11,
              amp: 4,
              zones: [zone(140, 230, Surface.rubber), zone(8, 22, Surface.dust)],
              features: [feature(350, 8, 10)],
            },
            [teeAt(305, 115), greenAt(48, 115)],
          ),
        ],
        [
          'Lagoon',
          build(
            165,
            {
              seed: 17,
              amp: 5,
              zones: [
                zone(120, 250, Surface.water),
                zone(290, 40, Surface.water),
                zone(250, 262, Surface.dust),
                zone(108, 120, Surface.dust),
              ],
            },
            [greenAt(75, 165)],
          ),
        ],
        [
          'spiked',
          build(120, {
            seed: 21,
            amp: 5,
            features: [feature(40, 5, 30), feature(200, 0.5, 40), feature(120, 12, -30)],
          }),
        ],
        [
          'largest',
          build(400, { seed: 2, amp: 18, features: [feature(10, 0.5, 60), feature(190, 2, -60)] }),
        ],
      ];
      const rng = createRng(5150);
      for (const [name, t] of planets) {
        const n = t.n;
        let inContact = 0;
        const missed: string[] = [];
        for (let shot = 0; shot < 10_000; shot++) {
          // A centre on or outside the surface, as the contact query sees it before it searches.
          const angle = nextFloat(rng) * TAU;
          const d = surfaceRadius(t, angle) + nextFloat(rng) * 1.5 * REACH;
          const px = Math.cos(angle) * d;
          const py = Math.sin(angle) * d;
          const own = segmentAt(t, Math.atan2(py, px));

          let brute = Infinity;
          for (let i = 0; i < n; i++) {
            const dist2 = segmentDist2(t, i, px, py);
            brute = Math.min(brute, dist2);
            // Every segment the ball can touch is inside the window.
            const away = Math.min(Math.abs(i - own), n - Math.abs(i - own));
            if (dist2 <= REACH * REACH && away > t.window) missed.push(`${shot}: segment ${i}`);
          }
          let windowed = Infinity;
          for (let k = -t.window; k <= t.window; k++) {
            windowed = Math.min(windowed, segmentDist2(t, (own + k + n) % n, px, py));
          }
          if (brute <= REACH * REACH) {
            inContact++;
            if (windowed !== brute) missed.push(`${shot}: ${windowed} for ${brute}`);
          }
        }
        expect(missed, name).toEqual([]);
        expect(inContact, name).toBeGreaterThan(3000);
      }
    });
  });

  describe('slope and kink', () => {
    it('match a separate reckoning, on planets nobody designed', () => {
      const rng = createRng(3141);
      let withLiquid = 0;
      for (let k = 0; k < 150; k++) {
        const { R, spec, auto } = randomCase(rng);
        const t = buildTerrain(R, spec, auto, CONFIG);
        const solid = measure(t, true);
        expect(t.maxDrySlope).toBeCloseTo(solid.slope, 10);
        expect(t.maxConcaveKink).toBeCloseTo(solid.kink, 10);
        if (runsOf(t, Surface.water, Surface.lava).length > 0) withLiquid++;
      }
      expect(withLiquid).toBeGreaterThan(50);
    });

    it('leave out what is under a liquid', () => {
      // On a round planet the steepest wall and the sharpest corner are both inside the basin.
      const R = 200;
      const t = build(R, { zones: [zone(100, 160, Surface.water)] });
      const everything = measure(t, false);
      const solid = measure(t, true);
      expect(everything.slope).toBeGreaterThan(30 * DEG);
      expect(everything.kink).toBeGreaterThan(20 * DEG);
      expect(t.maxDrySlope).toBeCloseTo(solid.slope, 10);
      expect(t.maxConcaveKink).toBeCloseTo(solid.kink, 10);
      // What is left is the gentle rise of the bank.
      expect(t.maxDrySlope).toBeLessThan(5 * DEG);
      expect(t.maxConcaveKink).toBeLessThan(5 * DEG);
      expect(t.maxConcaveKink).toBeGreaterThan(0);
    });

    it('count a corner where solid ground ends and a liquid begins', () => {
      // One segment of fairway between two waters, with a spike on its first vertex. The ground
      // drops steeply from the spike to the fairway's far end, vertex 100, and less steeply from
      // there into the second water. Vertex 100 is the sharpest inward corner on the planet, and
      // the segment that starts there is liquid.
      const R = 200;
      const flat = build(R);
      const spike = feature(radToCompass((99 / flat.n) * TAU), 0.5, 30);
      const t = build(R, {
        features: [spike],
        zones: [
          zoneOverSegments(80, 98, flat.n, Surface.water),
          zoneOverSegments(100, 119, flat.n, Surface.water),
        ],
      });
      expect(t.surf.slice(98, 101)).toEqual([Surface.water, Surface.rock, Surface.water]);
      expect(t.r[99]).toBeCloseTo(R + 30, 9);
      const solid = measure(t, true);
      expect(solid.kinkAt).toBe(100);
      expect(solid.kink).toBeGreaterThan(15 * DEG);
      expect(t.maxConcaveKink).toBeCloseTo(solid.kink, 10);
    });

    it('find the kink at the bottom of a crater and the slope on its wall', () => {
      const R = 200;
      const t = build(R, { features: [feature(90, 0.6, -6)] });
      const found = measure(t, true);
      // Vertex 0 is the bottom. Its two walls rise to either side.
      expect(found.kinkAt).toBe(0);
      const rise = t.r[1] - t.r[0];
      const run = segOf(t, R);
      expect(rise).toBeGreaterThan(3);
      // Each wall is about atan(rise / run) off level, so the corner turns about twice that.
      expect(t.maxConcaveKink).toBeGreaterThan(1.9 * Math.atan(rise / run) - 0.05);
      expect(t.maxConcaveKink).toBeLessThan(2 * Math.atan(rise / run) + 0.05);
      expect(t.maxDrySlope).toBeCloseTo(
        Math.atan(rise / ((0.5 * (t.r[0] + t.r[1]) * TAU) / t.n)),
        12,
      );

      // A hill has no inward corner at its top, only gentle ones at its feet.
      const hill = build(R, { features: [feature(90, 0.6, 6)] });
      expect(measure(hill, true).kinkAt).not.toBe(0);
      expect(hill.maxConcaveKink).toBeLessThan(t.maxConcaveKink);
    });
  });

  describe('surfaceRadius and segmentAt', () => {
    const t = build(115, { seed: 11, amp: 4, features: [feature(350, 8, 10)] });
    const n = t.n;

    it('give the vertex radius at a vertex and a straight line between', () => {
      for (let i = 0; i < n; i++) {
        expect(surfaceRadius(t, (i / n) * TAU)).toBeCloseTo(t.r[i], 9);
        expect(segmentAt(t, ((i + 0.5) / n) * TAU)).toBe(i);
        for (const part of [0.25, 0.5, 0.9]) {
          const expected = t.r[i] + (t.r[i + 1] - t.r[i]) * part;
          expect(surfaceRadius(t, ((i + part) / n) * TAU)).toBeCloseTo(expected, 9);
        }
      }
    });

    it('take any finite angle, however many turns away', () => {
      const rng = createRng(7);
      for (let k = 0; k < 500; k++) {
        const angle = nextFloat(rng) * TAU;
        const turns = Math.floor(nextFloat(rng) * 9) - 4;
        expect(surfaceRadius(t, angle + turns * TAU)).toBeCloseTo(surfaceRadius(t, angle), 8);
      }
      expect(segmentAt(t, -0.5 * (TAU / n))).toBe(n - 1);
      expect(segmentAt(t, TAU + 0.5 * (TAU / n))).toBe(0);
      expect(segmentAt(t, -TAU - 0.5 * (TAU / n))).toBe(n - 1);
      expect(segmentAt(t, 2.5 * (TAU / n) - 3 * TAU)).toBe(2);
    });

    it('use the contact query rule: atan2, plus a turn if negative, then scale and floor', () => {
      // The rule of contract C.3 step 2, written out as the query will write it.
      const byQuery = (px: number, py: number): { segment: number; radius: number } => {
        let th = Math.atan2(py, px);
        if (th < 0) th += TAU;
        const f = th * t.invStep;
        let i0 = Math.floor(f);
        if (i0 >= n) i0 = n - 1;
        return { segment: i0, radius: t.r[i0] + (t.r[i0 + 1] - t.r[i0]) * (f - i0) };
      };
      const rng = createRng(99);
      const points: [number, number][] = [
        [1, 1e-300],
        [1, -1e-300],
        [1, -1e-17],
        [-1, 1e-17],
        [-1, -1e-17],
        [0, 1],
        [0, -1],
        [-1, 0],
      ];
      for (let k = 0; k < 10_000; k++) {
        const angle = nextFloat(rng) * TAU;
        const d = 50 + nextFloat(rng) * 200;
        points.push([Math.cos(angle) * d, Math.sin(angle) * d]);
      }
      const differ: string[] = [];
      for (const [px, py] of points) {
        const expected = byQuery(px, py);
        const angle = Math.atan2(py, px);
        const same =
          Object.is(segmentAt(t, angle), expected.segment) &&
          Object.is(surfaceRadius(t, angle), expected.radius);
        if (!same) differ.push(`${px}, ${py}`);
      }
      expect(differ).toEqual([]);
    });

    it('put an angle a rounding step below a whole turn at the end of the last segment', () => {
      expect(segmentAt(t, -1e-20)).toBe(n - 1);
      expect(surfaceRadius(t, -1e-20)).toBe(t.r[0]);
      expect(segmentAt(t, TAU - 1e-12)).toBe(n - 1);
    });

    it('answer segment 0, never -0, at a whole turn', () => {
      for (const angle of [0, -0, TAU, -TAU, 3 * TAU]) {
        expect(Object.is(segmentAt(t, angle), 0), String(angle)).toBe(true);
        expect(surfaceRadius(t, angle)).toBe(t.r[0]);
      }
    });

    it('throw RangeError for an angle that is not finite', () => {
      for (const angle of [NaN, Infinity, -Infinity]) {
        expect(() => segmentAt(t, angle)).toThrow(RangeError);
        expect(() => surfaceRadius(t, angle)).toThrow(RangeError);
      }
    });
  });
});
