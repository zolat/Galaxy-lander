/**
 * Contact between one of the lander's discs and a planet's surface: finding it.
 *
 * A planet's surface is a closed polyline (terrain.ts). `queryTerrain` finds the point of it
 * nearest a disc's centre, which gives the contact normal, the depth and the surface the disc is
 * on. Every part of the lander is a disc (docs/03, "The lander"), so the step queries the hull and
 * then each foot, each with its own radius. What a contact means (a landing, a crash, a bounce, a
 * loss) is the landing rule's, in landing.ts, and not this file's.
 *
 * Lifted from Planet Golf's collide.ts. The query is kept with its guarantees: the liquid test,
 * the closest point over a window of segments, and the radial failsafe for a centre found under
 * the surface, which must never run in play. The caller counts each time it does (`q.deep`), and
 * the tests hold that count at 0. Planet Golf's ball response (`collidePlanet`) is not lifted.
 *
 * Everything is worked out in the planet's own frame: positions relative to the body, which may
 * be moving along its rail.
 *
 * This is a hot-path file: nothing in it may allocate after module load, and no float crosses a
 * call.
 */
import type { Tuning } from './config';
import { atan2, TAU } from './maths';
import { isLiquid } from './terrain';
import { Surface } from './types';
import type { SurfaceId, Terrain } from './types';

/** What a contact query found: nothing in reach, solid ground, or a liquid. */
export const ContactKind = Object.freeze({ none: 0, solid: 1, liquid: 2 } as const);

/** One contact query: where a disc is, how big it is, and what it touches there. */
export interface ContactQuery {
  /** In: the disc's centre relative to the body's centre. */
  px: number;
  py: number;
  /**
   * In: the disc's radius, u: the hull's or a foot's (docs/03, "The query"). It travels in the
   * record and not as an argument because no float crosses a call on the hot path.
   */
  r: number;
  /** Out: a `ContactKind`. The fields below are written whenever it is not `none`. */
  kind: number;
  /** Out: unit normal, pointing out of the ground. Radial for a liquid and for the failsafe. */
  nx: number;
  ny: number;
  /**
   * Out: how far the disc reaches into the surface: its radius less its distance from it.
   * Negative while the disc only hovers inside the skin.
   */
  pen: number;
  /** Out: the segment touched, and its surface. */
  seg: number;
  surface: SurfaceId;
  /** Out: the disc's centre was under the surface, so the radial failsafe answered. */
  deep: boolean;
}

/** A blank query record. Queries are scratch, so one is made once and reused. */
export function createContactQuery(): ContactQuery {
  return {
    px: 0,
    py: 0,
    r: 0,
    kind: ContactKind.none,
    nx: 0,
    ny: -1,
    pen: 0,
    seg: 0,
    surface: Surface.rock,
    deep: false,
  };
}

/**
 * What a disc of radius `q.r` at `q.px, q.py` touches on this terrain. Returns `q.kind`, and fills
 * the other output fields unless it is `none`.
 *
 * The disc is in contact from `skin` outside touching, so a foot standing on the ground is found
 * every step though rounding leaves it a hair above the surface.
 *
 * The window of segments searched is the terrain's, built at compile for the largest of the
 * lander's discs, so a disc larger than that is outside what the query is proved for.
 */
export function queryTerrain(terrain: Terrain, tuning: Tuning, q: ContactQuery): number {
  const px = q.px;
  const py = q.py;
  const discR = q.r;
  q.kind = ContactKind.none;

  // Too far out to touch even the highest ground. Written so that a NaN position is out of reach
  // too: it would otherwise index the terrain with a NaN.
  const d2 = px * px + py * py;
  const far = terrain.maxR + discR + tuning.broadMargin;
  if (!(d2 <= far * far)) return ContactKind.none;
  const d = Math.sqrt(d2);

  // The segment under the disc's own angle, by the same rule as `segmentAt` in terrain.ts, so
  // placing a lander and testing its contact name the same segment for the same point. The `| 0`
  // makes the index a plain integer: a disc exactly on the +x axis has an angle of -0, whose
  // floor is -0.
  const n = terrain.n;
  let th = atan2(py, px);
  if (th < 0) th += TAU;
  const f = th * terrain.invStep;
  let i0 = Math.floor(f) | 0;
  // An angle a rounding step short of a whole turn scales to n itself.
  if (i0 >= n) i0 = n - 1;
  const surf = terrain.surf;
  const under = surf[i0];
  const radii = terrain.r;
  const rI = radii[i0] + (radii[i0 + 1] - radii[i0]) * (f - i0);

  let kind: number;
  let pen: number;
  let radial = false;
  let nx = 0;
  let ny = 0;
  let seg = i0;
  let deep = false;

  if (isLiquid(under) && d < terrain.liquidR) {
    // OPEN: a liquid takes a disc when its centre sinks below the liquid's level, which is set
    // from the planet's nominal radius and not from the bed. Over a deep basin the lander is
    // gone before it reaches the floor.
    kind = ContactKind.liquid;
    radial = true;
    pen = discR + (terrain.liquidR - d);
  } else if (d < rI) {
    // The failsafe: the centre is under the surface, where the nearest point of the outline
    // says nothing about which way is out. Straight up is the only safe answer. This must never
    // run in play; the caller counts it.
    kind = isLiquid(under) ? ContactKind.liquid : ContactKind.solid;
    radial = true;
    pen = rI - d + discR;
    deep = true;
  } else {
    // The centre is outside, so the nearest point of the outline is the contact. It lies within
    // `window` segments of the disc's own: terrain.ts sizes that from the lowest ground and the
    // largest disc.
    const xs = terrain.x;
    const ys = terrain.y;
    const invLen2 = terrain.invLen2;
    const window = terrain.window;
    let best = Infinity;
    let bestLiquid = false;
    let cx = 0;
    let cy = 0;
    let i = i0 - window;
    if (i < 0) i += n;
    for (let k = -window; k <= window; k++) {
      const ax = xs[i];
      const ay = ys[i];
      const ex = xs[i + 1] - ax;
      const ey = ys[i + 1] - ay;
      const t = ((px - ax) * ex + (py - ay) * ey) * invLen2[i];
      // Past either end the nearest point is the vertex itself, as stored. Two segments that
      // share a vertex then measure the very same distance to it, and the tie rule below can
      // tell that they are level.
      let qx = ax;
      let qy = ay;
      if (t >= 1) {
        qx = xs[i + 1];
        qy = ys[i + 1];
      } else if (t > 0) {
        qx = ax + ex * t;
        qy = ay + ey * t;
      }
      const ox = px - qx;
      const oy = py - qy;
      const dist2 = ox * ox + oy * oy;
      // Nearest wins, and the first found keeps a tie, except that solid ground takes a tie
      // from a liquid: a foot that lands exactly on the bank beside the water has landed.
      if (dist2 < best || (dist2 === best && bestLiquid && !isLiquid(surf[i]))) {
        best = dist2;
        bestLiquid = isLiquid(surf[i]);
        seg = i;
        cx = qx;
        cy = qy;
      }
      i += 1;
      if (i === n) i = 0;
    }

    const dist = Math.sqrt(best);
    if (!(dist <= discR + tuning.skin)) return ContactKind.none;
    pen = discR - dist;
    if (bestLiquid) {
      kind = ContactKind.liquid;
      radial = true;
    } else {
      kind = ContactKind.solid;
      if (dist < tuning.epsNormal) {
        // The centre is on the outline itself: no direction to divide out.
        radial = true;
      } else {
        nx = (px - cx) / dist;
        ny = (py - cy) / dist;
      }
    }
  }

  if (radial) {
    if (d < tuning.epsNormal) {
      // On the body's centre every direction points out. Any fixed one keeps the normal a unit
      // vector, which the landing rule relies on.
      nx = 1;
      ny = 0;
    } else {
      nx = px / d;
      ny = py / d;
    }
  }
  q.kind = kind;
  q.nx = nx;
  q.ny = ny;
  q.pen = pen;
  q.seg = seg;
  q.surface = surf[seg];
  q.deep = deep;
  return kind;
}
