/**
 * A planet's cutaway as plain polygons, built once per system from the compiled terrain (Planet
 * Golf's M2-M3 contract, I.4): liquids, crust, three strata and the coloured surface bands,
 * then the outline. Every layer is shaped so that the drawing order alone hides what must not
 * show, so the view needs no masks.
 *
 * Pure: no pixi.js import, not even a type, so the tests run it in Node. Points are body-local
 * and flat (x0, y0, x1, y1, ...).
 */
import type { RENDER } from '../core/feel';
import { isLiquid } from '../core/terrain';
import type { Body, Terrain } from '../core/types';

/** One filled polygon. */
export interface Layer {
  readonly colour: number;
  readonly points: readonly number[];
}
export interface LookPalette {
  readonly crust: number;
  /** Outermost first, drawn in that order. */
  readonly strata: readonly [number, number, number];
}
export interface PlanetGeometry {
  /** Drawn first: the crust covers everything of them below the basin floor. */
  readonly liquids: readonly Layer[];
  readonly crust: Layer;
  readonly strata: readonly Layer[];
  /** One strip per solid run. */
  readonly bands: readonly Layer[];
  /** A closed polygon for the outline stroke: the ground, or the liquid's surface over a liquid. */
  readonly outline: readonly number[];
}

/**
 * Builds the cutaway of a planet. `surfaceColours` is indexed by `SurfaceId` and colours both the
 * bands and the liquids. Throws RangeError for a body that has no terrain (anything but a planet).
 */
export function buildPlanetGeometry(
  body: Body,
  look: LookPalette,
  surfaceColours: readonly number[],
  cfg: typeof RENDER,
): PlanetGeometry {
  const t = body.terrain;
  if (t === null) {
    throw new RangeError(`body "${body.id}" has no terrain: only a planet has a cutaway`);
  }
  const n = t.n;

  const crust: number[] = [];
  for (let j = 0; j < n; j++) crust.push(t.x[j], t.y[j]);

  // A stratum stays a band and a gap under the ground at every vertex, so it can never show
  // above the surface, whatever the terrain does there.
  const strata: Layer[] = [];
  for (let i = 0; i < look.strata.length; i++) {
    const points: number[] = [];
    for (let j = 0; j < n; j++) {
      const radius = Math.min(
        cfg.strataFracs[i] * body.R,
        t.r[j] - cfg.surfaceBandU - cfg.strataGapU,
      );
      pushAlong(points, t, j, radius);
    }
    strata.push({ colour: look.strata[i], points });
  }

  const bands: Layer[] = [];
  const liquids: Layer[] = [];
  for (const run of t.runs) {
    const points: number[] = [];
    if (isLiquid(run.surface)) {
      // The liquid's surface, then a floor deep enough to reach under the basin's bed.
      const top = t.liquidR;
      const floor = t.liquidR - cfg.liquidDepthU;
      for (let k = 0; k <= run.count; k++) pushAlong(points, t, (run.first + k) % n, top);
      for (let k = run.count; k >= 0; k--) pushAlong(points, t, (run.first + k) % n, floor);
      liquids.push({ colour: surfaceColours[run.surface], points });
    } else {
      // The run's ground forwards, then the same vertices pulled in along their own radials,
      // backwards: a strip that follows the ground exactly and shares its edge vertices with the
      // neighbouring strips, so there is no gap between runs.
      for (let k = 0; k <= run.count; k++) {
        const j = (run.first + k) % n;
        points.push(t.x[j], t.y[j]);
      }
      for (let k = run.count; k >= 0; k--) {
        const j = (run.first + k) % n;
        pushAlong(points, t, j, t.r[j] - cfg.surfaceBandU);
      }
      bands.push({ colour: surfaceColours[run.surface], points });
    }
  }

  // Over a liquid the line follows the liquid's surface, not the hidden basin floor.
  const outline: number[] = [];
  for (let j = 0; j < n; j++) {
    const nearLiquid = isLiquid(t.surf[j]) || isLiquid(t.surf[(j + n - 1) % n]);
    if (nearLiquid && t.r[j] < t.liquidR) pushAlong(outline, t, j, t.liquidR);
    else outline.push(t.x[j], t.y[j]);
  }

  return { liquids, crust: { colour: look.crust, points: crust }, strata, bands, outline };
}

/** Pushes the point at `radius` along vertex j's direction from the centre, never past the centre. */
function pushAlong(out: number[], t: Terrain, j: number, radius: number): void {
  const k = Math.max(radius, 0) / t.r[j];
  out.push(t.x[j] * k, t.y[j] * k);
}
