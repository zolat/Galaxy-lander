/**
 * The descent readout for the HUD (docs/05): how high the lander is above the ground under it,
 * how fast it closes on that ground and slides along it, and how far it leans from the local
 * vertical, against the planet whose ground is nearest, with that ground's landing limits beside
 * them so the HUD can colour each number.
 *
 * The local vertical stands in for the ground line here: the readout is a guide while flying, and
 * the judgement (landing.ts) measures against the ground line at touchdown. On a pad the two
 * agree exactly. Off a pad they differ for a leaning lander: its feet sit `footY * sin(tilt)` to
 * one side of its centre, so on round ground the judged tilt is larger than this one by about
 * that over the radius (0.7 degrees on Pip at a 10 degree lean, 1.9 on a moon of R 30).
 *
 * OPEN: whether the tilt readout should be measured against the ground under the feet, as the
 * judgement is, rather than the local vertical.
 *
 * The game calls it every frame, so it allocates nothing and writes into the caller's record.
 */
import { atan2, cos, sin, TAU } from './maths';
import { isLiquid } from './terrain';
import { Surface } from './types';
import type { Lander, SurfaceId, Terrain } from './types';
import type { World } from './world';

export { createOrbitInfo, FlightState, flightState, orbitInfo } from './orbit';
export type { FlightStateId, OrbitInfo } from './orbit';

export interface Descent {
  /** Nearest planet by height, -1 for none in the system. */
  body: number;
  /** Height of the lowest foot above the ground under the lander, u. */
  height: number;
  /** Speed into the ground (positive is closing) and along it, against that body, u/s. */
  vn: number;
  vt: number;
  /** Angle between the lander's up and the local vertical, radians, signed. */
  tilt: number;
  /** The surface under the lander and its limits. */
  surface: SurfaceId;
  limitVn: number;
  limitVt: number;
  limitTilt: number;
}

/** A readout of nothing: no body, every number 0. */
export function createDescent(): Descent {
  return {
    body: -1,
    height: 0,
    vn: 0,
    vt: 0,
    tilt: 0,
    surface: Surface.rock,
    limitVn: 0,
    limitVt: 0,
    limitTilt: 0,
  };
}

/** Where a point is over a terrain: its polar angle's segment and the ground's radius there. */
interface Under {
  /** In: the point, relative to the body's centre. */
  x: number;
  y: number;
  /** Out. */
  seg: number;
  ground: number;
}

const UNDER: Under = { x: 0, y: 0, seg: 0, ground: 0 };

/**
 * Into `UNDER`: the segment under the polar angle of `UNDER.x, UNDER.y` and the ground's radius
 * there, the vertex radii linear between vertices, with a liquid read at its level. The same index
 * rule as the contact query. The point travels in the record so no float crosses the call.
 */
function groundUnder(terrain: Terrain): void {
  const n = terrain.n;
  let th = atan2(UNDER.y, UNDER.x);
  if (th < 0) th += TAU;
  const f = th * terrain.invStep;
  let i = Math.floor(f) | 0;
  if (i >= n) i = n - 1;
  const r = terrain.r;
  let ground = r[i] + (r[i + 1] - r[i]) * (f - i);
  if (isLiquid(terrain.surf[i]) && ground < terrain.liquidR) ground = terrain.liquidR;
  UNDER.seg = i;
  UNDER.ground = ground;
}

/**
 * Fills `out` for the lander against the planet whose ground is nearest its centre, measured
 * straight down. The feet are where the lander's heading puts them now. With no planet in the
 * system, `out` is the readout of nothing.
 */
export function readDescent(world: World, lander: Lander, out: Descent): void {
  const system = world.system;
  const bodies = world.bodies;
  const tuning = world.tuning;
  const planets = system.planets;
  let bestBody = -1;
  let bestHeight = Infinity;
  for (let p = 0; p < planets.length; p++) {
    const i = planets[p];
    const terrain = system.bodies[i].terrain;
    if (terrain === null) continue;
    const cx = lander.x - bodies[4 * i];
    const cy = lander.y - bodies[4 * i + 1];
    UNDER.x = cx;
    UNDER.y = cy;
    groundUnder(terrain);
    const height = Math.sqrt(cx * cx + cy * cy) - UNDER.ground;
    if (height < bestHeight) {
      bestHeight = height;
      bestBody = i;
    }
  }
  out.body = bestBody;
  if (bestBody < 0) {
    out.height = 0;
    out.vn = 0;
    out.vt = 0;
    out.tilt = 0;
    out.surface = Surface.rock;
    out.limitVn = 0;
    out.limitVt = 0;
    out.limitTilt = 0;
    return;
  }

  const terrain = system.bodies[bestBody].terrain;
  // Cannot happen: only planets were searched, and every planet has a terrain.
  if (terrain === null) return;
  const k = 4 * bestBody;
  const cx = lander.x - bodies[k];
  const cy = lander.y - bodies[k + 1];
  const d = Math.sqrt(cx * cx + cy * cy);
  const vx = d > 0 ? cx / d : 0;
  const vy = d > 0 ? cy / d : -1;
  const ux = cos(lander.heading);
  const uy = sin(lander.heading);

  // The lowest foot: each foot's height above the ground straight under it, less its radius.
  const fx = cx - ux * tuning.footY;
  const fy = cy - uy * tuning.footY;
  const sx = uy * tuning.footX;
  const sy = ux * tuning.footX;
  let height = Infinity;
  for (let f = 0; f < 2; f++) {
    const px = f === 0 ? fx + sx : fx - sx;
    const py = f === 0 ? fy - sy : fy + sy;
    UNDER.x = px;
    UNDER.y = py;
    groundUnder(terrain);
    const footHeight = Math.sqrt(px * px + py * py) - UNDER.ground - tuning.footR;
    if (footHeight < height) height = footHeight;
  }
  UNDER.x = cx;
  UNDER.y = cy;
  groundUnder(terrain);
  const surface = terrain.surf[UNDER.seg];

  const rvx = lander.vx - bodies[k + 2];
  const rvy = lander.vy - bodies[k + 3];
  out.height = height;
  out.vn = -(rvx * vx + rvy * vy);
  out.vt = rvx * -vy + rvy * vx;
  out.tilt = atan2(vx * uy - vy * ux, vx * ux + vy * uy);
  out.surface = surface;
  out.limitVn = tuning.landVn[surface];
  out.limitVt = tuning.landVt[surface];
  out.limitTilt = tuning.landTilt[surface];
}
