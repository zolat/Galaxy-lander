import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RENDER } from '../../src/core/feel';
import { isLiquid } from '../../src/core/terrain';
import { Surface, type Body, type System, type LookKey, type Terrain } from '../../src/core/types';
import { buildPlanetGeometry, type PlanetGeometry } from '../../src/render/planetGeometry';
import { LOOKS, SURFACE_COLOURS, THEME } from '../../src/render/theme';
import { compileSystem } from '../../src/core/system';
import { compileFile, starDoc, SYSTEM_FILES } from '../core/helpers';

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

/** Rounding of a radius scaled along its own direction: a few ulps of a few hundred u. */
const EPS = 1e-9;

interface Case {
  readonly name: string;
  readonly body: Body;
  readonly t: Terrain;
  readonly geo: PlanetGeometry;
}

const levels: readonly [string, System][] = SYSTEM_FILES.map((file) => [file, compileFile(file)]);
const cases: readonly Case[] = levels.flatMap(([file, level]) =>
  level.planets.map((i) => {
    const body = level.bodies[i];
    const t = body.terrain;
    if (t === null) throw new Error(`${file}: planet ${body.id} has no terrain`);
    const geo = buildPlanetGeometry(body, LOOKS[body.look as LookKey], SURFACE_COLOURS, RENDER);
    return { name: `${file} ${body.id}`, body, t, geo };
  }),
);

const radius = (points: readonly number[], k: number): number =>
  Math.hypot(points[2 * k], points[2 * k + 1]);

/** True when the point lies on vertex j's ray from the centre, at the given radius. */
function onRay(points: readonly number[], k: number, t: Terrain, j: number, r: number): boolean {
  const ux = t.x[j] / t.r[j];
  const uy = t.y[j] / t.r[j];
  const px = points[2 * k];
  const py = points[2 * k + 1];
  return Math.abs(px - ux * r) < EPS && Math.abs(py - uy * r) < EPS;
}

const solidRuns = (t: Terrain) => t.runs.filter((run) => !isLiquid(run.surface));
const liquidRuns = (t: Terrain) => t.runs.filter((run) => isLiquid(run.surface));

describe('buildPlanetGeometry on every planet of the system files and the fixtures', () => {
  it('covers planets with liquids and runs that wrap past vertex 0', () => {
    // Without these the liquid and wrap cases below would pass on nothing.
    expect(cases.length).toBeGreaterThan(SYSTEM_FILES.length);
    expect(cases.some(({ t }) => liquidRuns(t).length > 0)).toBe(true);
    expect(cases.some(({ t }) => t.runs.some((run) => run.first + run.count > t.n))).toBe(true);
  });

  it.each(cases)('$name: no NaN or infinity in any layer', ({ geo }) => {
    const all = [
      ...geo.liquids.flatMap((l) => l.points),
      ...geo.crust.points,
      ...geo.strata.flatMap((l) => l.points),
      ...geo.bands.flatMap((l) => l.points),
      ...geo.outline,
    ];
    expect(all.length).toBeGreaterThan(0);
    expect(all.every(Number.isFinite)).toBe(true);
  });

  it.each(cases)(
    '$name: the crust is the ground polygon in the crust colour',
    ({ body, t, geo }) => {
      expect(geo.crust.colour).toBe(LOOKS[body.look as LookKey].crust);
      expect(geo.crust.points.length).toBe(2 * t.n);
      for (let j = 0; j < t.n; j++) {
        expect(geo.crust.points[2 * j]).toBe(t.x[j]);
        expect(geo.crust.points[2 * j + 1]).toBe(t.y[j]);
      }
    },
  );

  it.each(cases)(
    '$name: every stratum vertex is at least a band under the ground',
    ({ body, t, geo }) => {
      const look = LOOKS[body.look as LookKey];
      expect(geo.strata.map((l) => l.colour)).toEqual([...look.strata]);
      expect(geo.strata.length).toBe(RENDER.strataFracs.length);
      geo.strata.forEach((layer, i) => {
        expect(layer.points.length).toBe(2 * t.n);
        for (let j = 0; j < t.n; j++) {
          const r = radius(layer.points, j);
          expect(t.r[j] - r).toBeGreaterThanOrEqual(RENDER.surfaceBandU + RENDER.strataGapU - EPS);
          expect(r).toBeLessThanOrEqual(RENDER.strataFracs[i] * body.R + EPS);
          expect(onRay(layer.points, j, t, j, r)).toBe(true);
        }
      });
    },
  );

  it.each(cases)('$name: the band strips cover every solid segment exactly once', ({ t, geo }) => {
    const runs = solidRuns(t);
    expect(geo.bands.length).toBe(runs.length);
    const cover = new Array<number>(t.n).fill(0);
    geo.bands.forEach((band, b) => {
      const run = runs[b];
      expect(band.colour).toBe(SURFACE_COLOURS[run.surface]);
      const m = run.count + 1;
      expect(band.points.length).toBe(4 * m);
      for (let k = 0; k < m; k++) {
        const j = (run.first + k) % t.n;
        // Forwards along the ground, bit for bit, so neighbouring strips meet with no gap.
        expect(band.points[2 * k]).toBe(t.x[j]);
        expect(band.points[2 * k + 1]).toBe(t.y[j]);
        // Backwards, a band's depth in along the same ray.
        expect(onRay(band.points, 2 * m - 1 - k, t, j, t.r[j] - RENDER.surfaceBandU)).toBe(true);
      }
      for (let k = 0; k < run.count; k++) cover[(run.first + k) % t.n] += 1;
    });
    for (let s = 0; s < t.n; s++) expect(cover[s]).toBe(isLiquid(t.surf[s]) ? 0 : 1);
  });

  it.each(cases)(
    '$name: liquid layers sit on liquid runs only, flush in the basin',
    ({ t, geo }) => {
      const runs = liquidRuns(t);
      expect(geo.liquids.length).toBe(runs.length);
      geo.liquids.forEach((layer, l) => {
        const run = runs[l];
        expect(layer.colour).toBe(SURFACE_COLOURS[run.surface]);
        expect([THEME.water, THEME.lava]).toContain(layer.colour);
        const m = run.count + 1;
        expect(layer.points.length).toBe(4 * m);
        const floor = t.liquidR - RENDER.liquidDepthU;
        for (let k = 0; k < m; k++) {
          const j = (run.first + k) % t.n;
          expect(onRay(layer.points, k, t, j, t.liquidR)).toBe(true);
          expect(onRay(layer.points, 2 * m - 1 - k, t, j, floor)).toBe(true);
          // The floor reaches under the bed, so no background shows between liquid and ground.
          expect(t.r[j]).toBeGreaterThanOrEqual(floor);
        }
      });
    },
  );

  it.each(cases)(
    '$name: the outline is at liquidR over a liquid and on the ground elsewhere',
    ({ t, geo }) => {
      expect(geo.outline.length).toBe(2 * t.n);
      for (let j = 0; j < t.n; j++) {
        const nearLiquid = isLiquid(t.surf[j]) || isLiquid(t.surf[(j + t.n - 1) % t.n]);
        if (nearLiquid && t.r[j] < t.liquidR) {
          expect(onRay(geo.outline, j, t, j, t.liquidR)).toBe(true);
        } else {
          expect(geo.outline[2 * j]).toBe(t.x[j]);
          expect(geo.outline[2 * j + 1]).toBe(t.y[j]);
        }
      }
    },
  );

  it('moves both shore vertices of a drowned basin out to liquidR, and no other', () => {
    // No system file has a shore vertex below the liquid's surface, so the cases above never
    // reach that rule from the side where the liquid comes before the vertex. Flood a real
    // planet by hand: water on segments 0 to k - 1, rock on the rest, liquidR over the top.
    const { body, t } = cases[0];
    const k = Math.floor(t.n / 4);
    const surf = Array.from({ length: t.n }, (_, s) => (s < k ? Surface.water : Surface.rock));
    const runs = [
      { surface: Surface.water, first: 0, count: k },
      { surface: Surface.rock, first: k, count: t.n - k },
    ];
    const terrain: Terrain = { ...t, surf, runs, liquidR: t.maxR + 1 };
    const flooded: Body = { ...body, terrain };
    const geo = buildPlanetGeometry(flooded, LOOKS.terra, SURFACE_COLOURS, RENDER);
    for (let j = 0; j < t.n; j++) {
      // Vertices 0 to k touch a water segment: 0 and k are the shores.
      if (j <= k) {
        expect(onRay(geo.outline, j, t, j, terrain.liquidR), `vertex ${j}`).toBe(true);
      } else {
        expect(geo.outline[2 * j], `vertex ${j}`).toBe(t.x[j]);
        expect(geo.outline[2 * j + 1], `vertex ${j}`).toBe(t.y[j]);
      }
    }
  });

  it('refuses a body with no terrain', () => {
    const system = compileSystem(starDoc({ kind: 'sun', R: 60, g: 400 }));
    const star = system.bodies[system.stars[0]];
    expect(() => buildPlanetGeometry(star, LOOKS.terra, SURFACE_COLOURS, RENDER)).toThrow(
      RangeError,
    );
  });
});

describe('the pure render files', () => {
  // Vitest and the Playwright runner load these in Node, where pixi.js cannot run.
  const PURE = ['theme.ts', 'planetGeometry.ts', 'viewMaths.ts', 'interpolate.ts', 'dotLayout.ts'];
  const PIXI = /(?:from\s*|import\s*\(\s*|import\s+|require\s*\(\s*)['"]pixi\.js(?:\/[^'"]*)?['"]/;

  it('the pattern catches every form of import', () => {
    for (const code of [
      "import { Graphics } from 'pixi.js';",
      'import type { Container } from "pixi.js";',
      "import 'pixi.js/math-extras';",
      "const p = import('pixi.js');",
    ]) {
      expect(PIXI.test(code), code).toBe(true);
    }
    expect(PIXI.test("import { RENDER } from '../core/feel';")).toBe(false);
  });

  it.each(PURE)('src/render/%s holds no pixi.js import', (name) => {
    const file = path.join(ROOT, 'src/render', name);
    if (!existsSync(file)) return;
    expect(PIXI.test(readFileSync(file, 'utf8'))).toBe(false);
  });

  it('the first two exist, so the check reads something', () => {
    expect(existsSync(path.join(ROOT, 'src/render/theme.ts'))).toBe(true);
    expect(existsSync(path.join(ROOT, 'src/render/planetGeometry.ts'))).toBe(true);
  });
});
