import { describe, expect, it } from 'vitest';
import { radToCompass } from '../../src/core/angles';
import { ContactKind, createContactQuery, queryTerrain } from '../../src/core/collide';
import type { ContactQuery } from '../../src/core/collide';
import { CONFIG, DEFAULT_TUNING } from '../../src/core/config';
import type { Tuning } from '../../src/core/config';
import { createRng, nextFloat } from '../../src/core/rng';
import { compileSystem } from '../../src/core/system';
import { isLiquid, segmentAt, surfaceRadius } from '../../src/core/terrain';
import { Surface } from '../../src/core/types';
import type { SurfaceId, System, Terrain } from '../../src/core/types';
import { compileFile, FIXTURE_FILES, hashSystem, nearestOnOutline, onePlanetDoc } from './helpers';

/*
 * The contact query: what one of the lander's discs touches (collide.ts). Lifted from Planet
 * Golf's contact tests (its M1 core contract, C.3), the query half only: the ball's response is
 * not lifted, and the landing rule that takes its place has tests of its own.
 *
 * The query is checked against the rule as written: a search of every segment, written here in
 * the plainest way, on thousands of positions drawn at random, for the hull's radius and the
 * foot's. It shares no code with src/core beyond the terrain itself.
 */

const tuning = DEFAULT_TUNING;
/** The hull's radius, the largest disc: what Planet Golf's ball radius was to these tests. */
const BALL_R = tuning.hullR;
/** The foot's radius, the smallest disc. */
const FOOT_R = tuning.footR;
const DEGREES = Math.PI / 180;
const TAU = 2 * Math.PI;

const fixture = (name: string): System => {
  const file = FIXTURE_FILES.find((candidate) => candidate.includes(name));
  if (file === undefined) throw new Error(`no fixture named ${name}`);
  return compileFile(file);
};

const terrainOf = (system: System, body = 0): Terrain => {
  const terrain = system.bodies[body].terrain;
  if (terrain === null) throw new Error(`body ${body} is not a planet`);
  return terrain;
};

/** One planet with real slopes and one surface: R 120, 5 u of noise, all rock. */
const BUMPY = compileSystem(onePlanetDoc({ R: 120, g: 72, seed: 21, amp: 5, base: 'rock' }));
/** Every surface on one round planet: water and lava in basins behind banks, and a pad. */
const HAZARDS = fixture('fx-surfaces');
/** Two hills with a slot between them: the sharpest corners a level may have. */
const NOTCH = compileSystem(
  onePlanetDoc({
    R: 200,
    g: 72,
    features: [
      { at: 360 - 6.92, w: 4, h: 60 },
      { at: 6.92, w: 4, h: 60 },
    ],
  }),
);
/** A small rubber moon, on which the search has to look three segments each way. */
const BOING = compileSystem(onePlanetDoc({ R: 36, g: 30, base: 'rubber' }));

/** A round planet of R 120 and g 72 with one surface. */
const round = (base: 'rock' | 'dust' | 'ice' | 'rubber', g = 72): System =>
  compileSystem(onePlanetDoc({ R: 120, g, base }));

/** What a contact query should find, by the rules of section C.3. Null for nothing. */
interface Found {
  readonly kind: number;
  readonly nx: number;
  readonly ny: number;
  readonly pen: number;
  readonly seg: number;
  readonly surface: SurfaceId;
  readonly deep: boolean;
}

/**
 * The query the slow way: the disc's own segment from terrain.ts, and the nearest point of the
 * outline from a search of every segment. `r` is the disc's radius.
 */
const expectedQuery = (
  terrain: Terrain,
  use: Tuning,
  px: number,
  py: number,
  r: number,
): Found | null => {
  const d = Math.hypot(px, py);
  if (d > terrain.maxR + r + use.broadMargin) return null;
  const angle = Math.atan2(py, px);
  const own = segmentAt(terrain, angle);
  const rI = surfaceRadius(terrain, angle);
  const outX = d < use.epsNormal ? 1 : px / d;
  const outY = d < use.epsNormal ? 0 : py / d;
  const under = terrain.surf[own];

  if (isLiquid(under) && d < terrain.liquidR) {
    const pen = r + terrain.liquidR - d;
    return { kind: 2, nx: outX, ny: outY, pen, seg: own, surface: under, deep: false };
  }
  if (d < rI) {
    const pen = rI - d + r;
    return {
      kind: isLiquid(under) ? 2 : 1,
      nx: outX,
      ny: outY,
      pen,
      seg: own,
      surface: under,
      deep: true,
    };
  }

  const nearest = nearestOnOutline(terrain, px, py);
  if (nearest.distance > r + use.skin) return null;
  // On a tie solid ground beats a liquid, and otherwise the segment the search meets first
  // wins. The search runs from `window` segments before the ball's own to `window` after.
  const solid = nearest.tied.filter((i) => !isLiquid(terrain.surf[i]));
  const pool = solid.length > 0 ? solid : nearest.tied;
  const order = (i: number): number => (i - (own - terrain.window) + 2 * terrain.n) % terrain.n;
  const seg = pool.reduce((first, i) => (order(i) < order(first) ? i : first));
  const surface = terrain.surf[seg];
  const pen = r - nearest.distance;
  if (isLiquid(surface)) return { kind: 2, nx: outX, ny: outY, pen, seg, surface, deep: false };
  if (nearest.distance < use.epsNormal) {
    return { kind: 1, nx: outX, ny: outY, pen, seg, surface, deep: false };
  }
  const nx = (px - nearest.x) / nearest.distance;
  const ny = (py - nearest.y) / nearest.distance;
  return { kind: 1, nx, ny, pen, seg, surface, deep: false };
};

const ask = (
  terrain: Terrain,
  px: number,
  py: number,
  r: number = BALL_R,
  use: Tuning = tuning,
): ContactQuery => {
  const q = createContactQuery();
  q.px = px;
  q.py = py;
  q.r = r;
  queryTerrain(terrain, use, q);
  return q;
};

/** A point at polar angle `angle`, `above` the interpolated surface there. */
const pointAbove = (terrain: Terrain, angle: number, above: number): [number, number] => {
  const r = surfaceRadius(terrain, angle) + above;
  return [Math.cos(angle) * r, Math.sin(angle) * r];
};

describe('queryTerrain', () => {
  it('finds nothing beyond the reach of the highest ground', () => {
    const terrain = terrainOf(BUMPY);
    const limit = terrain.maxR + BALL_R + tuning.broadMargin;
    for (const angle of [0, 1, 2.5, 4, 6]) {
      const q = ask(terrain, Math.cos(angle) * (limit + 1e-6), Math.sin(angle) * (limit + 1e-6));
      expect(q.kind).toBe(ContactKind.none);
    }
    expect(ContactKind).toEqual({ none: 0, solid: 1, liquid: 2 });
    expect(Object.isFrozen(ContactKind)).toBe(true);
  });

  it('finds nothing for a position that is not a number, and does not throw', () => {
    const terrain = terrainOf(BUMPY);
    for (const [px, py] of [
      [NaN, 0],
      [0, NaN],
      [NaN, NaN],
      [Infinity, 0],
      [0, -Infinity],
    ]) {
      expect(ask(terrain, px, py).kind).toBe(ContactKind.none);
    }
  });

  it('returns the kind it writes, and a blank record reads as no contact', () => {
    const blank = createContactQuery();
    expect(blank.kind).toBe(ContactKind.none);
    expect(blank.deep).toBe(false);
    expect(createContactQuery()).not.toBe(blank);
    const terrain = terrainOf(BUMPY);
    const q = createContactQuery();
    q.r = BALL_R;
    [q.px, q.py] = pointAbove(terrain, 1, BALL_R - 0.5);
    expect(queryTerrain(terrain, tuning, q)).toBe(ContactKind.solid);
    expect(q.kind).toBe(ContactKind.solid);
    [q.px, q.py] = pointAbove(terrain, 1, BALL_R + 3);
    expect(queryTerrain(terrain, tuning, q)).toBe(ContactKind.none);
    expect(q.kind).toBe(ContactKind.none);
  });

  describe.each([
    ['noisy rock', BUMPY, BALL_R],
    ['every surface, water and lava behind banks', HAZARDS, BALL_R],
    ['the notch', NOTCH, BALL_R],
    ['a small moon', BOING, BALL_R],
    ['noisy rock, for a foot', BUMPY, FOOT_R],
    ['every surface, for a foot', HAZARDS, FOOT_R],
    ['the notch, for a foot', NOTCH, FOOT_R],
    ['a small moon, for a foot', BOING, FOOT_R],
  ])('against a search of every segment, on %s', (_name, system, r) => {
    const terrain = terrainOf(system);
    const rng = createRng(20_251 + terrain.n + r);
    const seen = { none: 0, solid: 0, liquidByDepth: 0, liquidByTouch: 0, deep: 0, tied: 0 };
    const wrong: string[] = [];
    const POINTS = 6000;
    for (let n = 0; n < POINTS; n++) {
      // From well inside the ground to out of reach above it.
      const angle = nextFloat(rng) * TAU;
      const [px, py] = pointAbove(terrain, angle, -2 + nextFloat(rng) * (r + 4));
      const want = expectedQuery(terrain, tuning, px, py, r);
      const got = ask(terrain, px, py, r);
      if (want === null) {
        seen.none += 1;
        if (got.kind !== ContactKind.none) wrong.push(`${px}, ${py}: found ${got.kind}, not none`);
        continue;
      }
      if (want.deep) seen.deep += 1;
      else if (want.kind === ContactKind.solid) seen.solid += 1;
      else if (Math.hypot(px, py) < terrain.liquidR) seen.liquidByDepth += 1;
      else seen.liquidByTouch += 1;
      if (nearestOnOutline(terrain, px, py).tied.length > 1) seen.tied += 1;
      const same =
        got.kind === want.kind &&
        got.seg === want.seg &&
        got.surface === want.surface &&
        got.deep === want.deep &&
        Math.abs(got.pen - want.pen) < 1e-9 &&
        Math.abs(got.nx - want.nx) < 1e-9 &&
        Math.abs(got.ny - want.ny) < 1e-9;
      if (!same) wrong.push(`${px}, ${py}: ${JSON.stringify(got)} against ${JSON.stringify(want)}`);
      // Whatever it found, the normal is a unit vector.
      if (Math.abs(Math.hypot(got.nx, got.ny) - 1) > 1e-12) wrong.push(`${px}, ${py}: normal`);
    }

    it('finds the same contact, or the same lack of one, at 6,000 points', () => {
      expect(wrong).toEqual([]);
      expect(seen.none + seen.solid + seen.liquidByDepth + seen.liquidByTouch + seen.deep).toBe(
        POINTS,
      );
    });

    it('was asked about every kind of place this ground has', () => {
      expect(seen.none).toBeGreaterThan(500);
      expect(seen.solid).toBeGreaterThan(1000);
      expect(seen.deep).toBeGreaterThan(500);
      // Points nearest a corner of the outline, where two segments are equally near.
      expect(seen.tied).toBeGreaterThan(20);
      if (system === HAZARDS) {
        expect(seen.liquidByDepth).toBeGreaterThan(300);
        expect(seen.liquidByTouch).toBeGreaterThan(20);
      }
    });
  });

  it('needs the whole of its search window on a small moon, and has it', () => {
    // Planet Golf's Boing, R 36: the hull is a sixth of the planet across, and the nearest
    // ground to a point can be three segments round from the segment under it.
    const terrain = terrainOf(BOING);
    expect(terrain.window).toBe(3);
    expect(terrainOf(BUMPY).window).toBe(2);
  });

  describe('the skin', () => {
    const terrain = terrainOf(round('rock'));
    /** The middle of a segment on bare ground, and the way out of it. */
    const seg = Math.round(terrain.n * 0.75);
    const mx = (terrain.x[seg] + terrain.x[seg + 1]) / 2;
    const my = (terrain.y[seg] + terrain.y[seg + 1]) / 2;
    const outX = mx / Math.hypot(mx, my);
    const outY = my / Math.hypot(mx, my);
    const at = (gap: number): ContactQuery =>
      ask(terrain, mx + outX * (BALL_R + gap), my + outY * (BALL_R + gap));

    it('counts a disc as touching from a quarter of a unit above the ground', () => {
      expect(tuning.skin).toBe(0.25);
      expect(at(0.25 + 1e-9).kind).toBe(ContactKind.none);
      const hovering = at(0.25 - 1e-9);
      expect(hovering.kind).toBe(ContactKind.solid);
      expect(hovering.surface).toBe(Surface.rock);
      expect(hovering.seg).toBe(seg);
    });

    it('gives the depth as the disc radius less the distance: negative while it hovers', () => {
      expect(at(0.2).pen).toBeCloseTo(-0.2, 12);
      expect(at(0).pen).toBeCloseTo(0, 12);
      expect(at(-1.5).pen).toBeCloseTo(1.5, 12);
      expect(at(-4.9).pen).toBeCloseTo(4.9, 12);
    });

    it('measures the radius it is given: a foot touches lower than the hull', () => {
      const foot = (gap: number): ContactQuery =>
        ask(terrain, mx + outX * (FOOT_R + gap), my + outY * (FOOT_R + gap), FOOT_R);
      expect(foot(0.25 + 1e-9).kind).toBe(ContactKind.none);
      expect(foot(0.25 - 1e-9).kind).toBe(ContactKind.solid);
      expect(foot(-1).pen).toBeCloseTo(1, 12);
      // A foot's centre the hull's radius above the ground touches nothing.
      expect(ask(terrain, mx + outX * BALL_R, my + outY * BALL_R, FOOT_R).kind).toBe(
        ContactKind.none,
      );
    });

    it('gives the normal of the segment, out of the ground', () => {
      for (const gap of [0.2, 0, -1.5, -4.9]) {
        const q = at(gap);
        expect(q.nx).toBeCloseTo(outX, 12);
        expect(q.ny).toBeCloseTo(outY, 12);
        expect(q.deep).toBe(false);
      }
    });
  });

  describe('liquids', () => {
    const terrain = terrainOf(HAZARDS);
    const R = 200;
    /** Compass bearing of the middle of each basin of the surfaces fixture. */
    const BASINS = [
      ['water', 175, Surface.water],
      ['lava', 215, Surface.lava],
    ] as const;

    it.each(BASINS)(
      'takes a ball whose centre is under the level of the %s',
      (_name, at, surface) => {
        expect(terrain.liquidR).toBe(R);
        const angle = (at - 90) * DEGREES;
        const px = Math.cos(angle) * (R - 0.5);
        const py = Math.sin(angle) * (R - 0.5);
        // The bed is 7 u under the level here, out of the hull's reach: the level takes it.
        expect(nearestOnOutline(terrain, px, py).distance).toBeGreaterThan(BALL_R + tuning.skin);
        const q = ask(terrain, px, py);
        expect(q.kind).toBe(ContactKind.liquid);
        expect(q.surface).toBe(surface);
        expect(q.deep).toBe(false);
        expect([q.nx, q.ny]).toEqual([px / (R - 0.5), py / (R - 0.5)]);
        expect(q.pen).toBeCloseTo(BALL_R + 0.5, 12);
      },
    );

    it.each(BASINS)('lets a ball pass just over the middle of the %s', (_name, at) => {
      const angle = (at - 90) * DEGREES;
      const q = ask(terrain, Math.cos(angle) * (R + 0.01), Math.sin(angle) * (R + 0.01));
      expect(q.kind).toBe(ContactKind.none);
    });

    it.each(BASINS)(
      'takes a ball that touches the %s near its shore, above the level',
      (_name, at, surface) => {
        // Sweep the basin a little above the level. Near the shore the bed is within reach.
        let touched = 0;
        for (let offset = -14; offset <= 14; offset += 0.25) {
          const angle = (at + offset - 90) * DEGREES;
          const px = Math.cos(angle) * (R + 1.5);
          const py = Math.sin(angle) * (R + 1.5);
          const nearest = nearestOnOutline(terrain, px, py);
          if (nearest.tied.length !== 1 || nearest.distance > BALL_R + tuning.skin) continue;
          if (terrain.surf[nearest.seg] !== surface) continue;
          touched += 1;
          const q = ask(terrain, px, py);
          expect(q.kind).toBe(ContactKind.liquid);
          expect(q.surface).toBe(surface);
          expect(q.seg).toBe(nearest.seg);
          expect(q.pen).toBeCloseTo(BALL_R - nearest.distance, 12);
          // Radial, not the bed's normal: a splash goes up.
          expect(q.nx).toBeCloseTo(px / (R + 1.5), 12);
          expect(q.ny).toBeCloseTo(py / (R + 1.5), 12);
        }
        expect(touched).toBeGreaterThan(4);
      },
    );

    it('gives a tie between the bank and the liquid beside it to the bank', () => {
      // A disc that comes down exactly on the corner where the bank meets the water is equally
      // near both segments. It has come down on the bank.
      let liquidFirst = 0;
      let solidFirst = 0;
      const n = terrain.n;
      for (let v = 0; v < n; v++) {
        const before = (v + n - 1) % n;
        const liquidBefore = isLiquid(terrain.surf[before]);
        if (liquidBefore === isLiquid(terrain.surf[v])) continue;
        // The outward normals of the two segments that meet at vertex v.
        const normal = (i: number): [number, number] => {
          const ex = terrain.x[i + 1] - terrain.x[i];
          const ey = terrain.y[i + 1] - terrain.y[i];
          const length = Math.hypot(ex, ey);
          return [ey / length, -ex / length];
        };
        const [ax, ay] = normal(before);
        const [bx, by] = normal(v);
        // Only an outward corner has a region where the corner itself is the nearest point.
        if (ax * by - ay * bx <= 1e-6) continue;
        const mid = Math.hypot(ax + bx, ay + by);
        const px = terrain.x[v] + ((ax + bx) / mid) * BALL_R;
        const py = terrain.y[v] + ((ay + by) / mid) * BALL_R;
        expect(nearestOnOutline(terrain, px, py).tied).toEqual(
          before < v ? [before, v] : [v, before],
        );
        const q = ask(terrain, px, py);
        const solidSeg = liquidBefore ? v : before;
        expect(q.kind).toBe(ContactKind.solid);
        expect(q.seg).toBe(solidSeg);
        expect(isLiquid(q.surface)).toBe(false);
        expect(q.pen).toBeCloseTo(0, 9);
        if (liquidBefore) liquidFirst += 1;
        else solidFirst += 1;
      }
      // Both ends of a basin: the liquid segment comes first in the search at one, last at the other.
      expect(liquidFirst).toBeGreaterThan(0);
      expect(solidFirst).toBeGreaterThan(0);
    });
  });

  describe('the failsafe', () => {
    it('answers radially for a centre that is under the surface, and says so', () => {
      const terrain = terrainOf(BUMPY);
      for (const angle of [0.3, 1.7, 2.9, 4.4, 5.8]) {
        for (const under of [0.01, 1, 10, 50]) {
          const [px, py] = pointAbove(terrain, angle, -under);
          const q = ask(terrain, px, py);
          const d = Math.hypot(px, py);
          expect(q.deep).toBe(true);
          expect(q.kind).toBe(ContactKind.solid);
          expect(q.nx).toBeCloseTo(px / d, 12);
          expect(q.ny).toBeCloseTo(py / d, 12);
          // Out to the surface, and a disc radius beyond it.
          expect(q.pen).toBeCloseTo(under + BALL_R, 9);
          expect(q.seg).toBe(segmentAt(terrain, angle));
          expect(q.surface).toBe(terrain.surf[q.seg]);
        }
      }
    });

    it('still points somewhere for a disc on the very centre of the planet', () => {
      const terrain = terrainOf(BUMPY);
      for (const [px, py] of [
        [0, 0],
        [1e-9, -1e-9],
      ]) {
        const q = ask(terrain, px, py);
        expect(q.deep).toBe(true);
        expect([q.nx, q.ny]).toEqual([1, 0]);
        expect(q.pen).toBeGreaterThan(100);
      }
    });

    it('calls it liquid when the surface over the ball is liquid', () => {
      // A pool one segment wide has both its corners on the bank, 0.6 u above the level, and no
      // bed. A centre between the level and that segment is under the surface, but not under
      // the level.
      const plain = terrainOf(round('rock'));
      const seg = Math.round(plain.n * 0.75);
      const at = radToCompass(((seg + 0.5) / plain.n) * TAU);
      const pool = compileSystem(
        onePlanetDoc({
          R: 120,
          g: 72,
          zones: [{ from: at - 0.5, to: at + 0.5, type: 'water' }],
        }),
      );
      const terrain = terrainOf(pool);
      expect(terrain.runs.filter((run) => run.surface === Surface.water)).toEqual([
        { surface: Surface.water, first: seg, count: 1 },
      ]);
      expect(terrain.r[seg]).toBeGreaterThanOrEqual(120 + CONFIG.terrain.bankHeight);
      const angle = ((seg + 0.5) / terrain.n) * TAU;
      const q = ask(terrain, Math.cos(angle) * 120.3, Math.sin(angle) * 120.3);
      expect(q.deep).toBe(true);
      expect(q.kind).toBe(ContactKind.liquid);
      expect(q.surface).toBe(Surface.water);
      expect(q.seg).toBe(seg);
    });
  });

  it('names segment 0, not -0, for a disc exactly on the +x axis', () => {
    // The angle of such a point is -0 when its y is, and the floor of -0 is -0. Under the
    // surface the segment reported is the disc's own, with no search to replace it.
    const terrain = terrainOf(round('rock'));
    const q = ask(terrain, 119, -0);
    expect(q.deep).toBe(true);
    expect(Object.is(q.seg, 0)).toBe(true);
    expect(Object.is(ask(terrain, 119, 0).seg, 0)).toBe(true);
  });

  it('writes every output field, whatever the record held before', () => {
    const terrain = terrainOf(HAZARDS);
    const rng = createRng(77);
    for (let n = 0; n < 500; n++) {
      const angle = nextFloat(rng) * TAU;
      const [px, py] = pointAbove(terrain, angle, -1 + nextFloat(rng) * (BALL_R + 1));
      const fresh = ask(terrain, px, py);
      // The same question in a record full of rubbish.
      const used = createContactQuery();
      used.px = px;
      used.py = py;
      used.r = BALL_R;
      used.kind = 9;
      used.nx = NaN;
      used.ny = NaN;
      used.pen = NaN;
      used.seg = -5;
      used.surface = Surface.lava;
      used.deep = !fresh.deep;
      queryTerrain(terrain, tuning, used);
      if (fresh.kind === ContactKind.none) expect(used.kind).toBe(ContactKind.none);
      else expect(used).toEqual(fresh);
    }
  });

  it('never writes to the terrain', () => {
    const before = hashSystem(HAZARDS);
    const terrain = terrainOf(HAZARDS);
    const rng = createRng(5);
    for (let n = 0; n < 2000; n++) {
      const [px, py] = pointAbove(terrain, nextFloat(rng) * TAU, -3 + nextFloat(rng) * 10);
      ask(terrain, px, py);
    }
    expect(hashSystem(HAZARDS)).toBe(before);
  });
});
