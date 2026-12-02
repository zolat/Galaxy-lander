/**
 * Contact and the landing rule (docs/03, "Contact and the landing rule").
 *
 * After each piece of the step's drift, every near planet is tested against the lander's three
 * discs in a fixed order: the hull, the left foot, the right foot. Each test is the contact query
 * of collide.ts with that disc's radius. What a touch means:
 *
 * | Touching                                   | Result                                      |
 * |--------------------------------------------|---------------------------------------------|
 * | A liquid, by any disc                      | `water` or `lava`                           |
 * | Rubber, closing, fast enough to bounce     | A bounce                                    |
 * | The hull on solid ground (rubber: closing) | `crashed`, `Fail.hull`                      |
 * | A foot on solid ground, not closing        | Nothing: pushed out by its penetration      |
 * | A foot on solid ground, closing            | The touchdown is judged                     |
 *
 * "Closing" is the lander centre's velocity against the planet, along the touched normal, and
 * every speed the judgement measures is the centre's too.
 *
 * The touchdown is measured against the ground line: the line between the points of ground
 * closest to the two feet, whatever segment the closing foot met. When both points lie on one
 * pad's flat, the ground is that pad's level arc and its normal is taken as the local vertical at
 * the lander's centre, which the chord between the two points approximates to a fraction of a
 * degree. So an upright landing on a pad reads a tilt of exactly 0 however small the moon.
 *
 * Why it cannot tunnel. Planet Golf's proof is for a disc: a disc of radius r whose centre moves
 * less than r plus the skin between two tests overlaps the ground before its centre can cross it,
 * so the query finds it from outside. The lander is three discs, so the proof is carried over
 * disc by disc, with the smallest radius (the foot's, 3 u) standing for all three:
 *
 * 1. Drift. The step cuts its drift into `n` equal pieces with
 *      n = ceil((|v - vBody|max + |spin| * reach) * h / maxTravel),  1 <= n <= maxSubMoves,
 *    over every near planet. A disc's centre is at most `reach` from the lander's centre, so in
 *    one piece it moves at most `|v - vBody| * h / n` with the centre and `|spin| * reach * h / n`
 *    with the turn, which the heading takes in equal shares across the pieces. Together that is
 *    at most `maxTravel` = `contact.maxTravelFrac * minDiscR` (1.2 u), against every near planet.
 * 2. A response moves the whole lander. A bounce turns the speed into the ground round times at
 *    most `max(1, rubberBounce)`, and a push out moves every disc by the penetration of the one
 *    pushed. So the piece after a response moves a disc at most `maxTravel * max(1, rubberBounce)`
 *    against the ground, and the planet's rail can close at most `railTravelMax` in a step:
 *      invariant 2:  maxTravel * max(1, rubberBounce) + railTravelMax < minDiscR + skin.
 * 3. Corners. In the sharpest inward corner a system may have (`contact.maxConcaveKinkDeg`), a
 *    disc bouncing off one wall must not reach through the other in one piece:
 *      invariant 1:  maxTravelFrac * max(1, rubberBounce) / cos(maxConcaveKink) < 1.
 * 4. The cap. `n` is capped at `maxSubMoves`, so the bound holds only while
 *      (speed + turnRate * reach) * h <= maxSubMoves * maxTravel  (38.4 u a tick).
 *    The validator's `speed-bound` rule holds a lander at its system's speed bound to
 *    `1 / speedMargin` of that (`speedMargin` is 2), and `resolveTuning` holds the turn's sweep
 *    to the rest (invariant 9: `turnRate * reach * h <= (1 - 1 / speedMargin)` of it; 0.44 u at
 *    the first guesses, with a reach of 15.04 u, and 1.75 u at `dev.turn` 4). Dev multipliers on
 *    thrust and fuel are outside the validator's bound, so a Tuning panel set to them can break
 *    this, as it can in Planet Golf.
 * 5. Windows. Each terrain's search window is built at compile for the largest disc (the hull,
 *    5 u, so 5.25 u with the skin), so it serves the feet too. The ground line's search for the
 *    foot that is not touching uses the same window: for a foot further than that from the
 *    ground, the nearest point within the window stands in, which on a smooth outline is the
 *    same point.
 *
 * The tunnel test throws landers at every planet of the home and fixture systems at many
 * headings, spins and speeds and holds `recoveries`, the count of times the query's radial
 * failsafe answered, at 0. So does the fuzz.
 *
 * This is a hot-path file: nothing in it may allocate except the create* functions, and no float
 * crosses a call: positions and speeds travel in scratch records made once at module load.
 */
import type { Tuning } from './config';
import { ContactKind, createContactQuery, queryTerrain } from './collide';
import { nextEvent } from './events';
import { atan2, PI, TAU } from './maths';
import { isLiquid } from './terrain';
import { EventKind, Fail, Flag, Status, Surface } from './types';
import type {
  EventBuffer,
  EventKindId,
  F64,
  FailId,
  Lander,
  SurfaceId,
  System,
  Terrain,
} from './types';

/**
 * The lander's pose during one piece of the drift: its up vector and the centres of its discs, in
 * the world frame. The step keeps one and turns the up vector piece by piece.
 */
export interface Pose {
  ux: number;
  uy: number;
  /** The hull. */
  hx: number;
  hy: number;
  /** The left foot. */
  lx: number;
  ly: number;
  /** The right foot. */
  rx: number;
  ry: number;
}

export function createPose(): Pose {
  return { ux: 0, uy: -1, hx: 0, hy: 0, lx: 0, ly: 0, rx: 0, ry: 0 };
}

/**
 * The centres of the discs for the lander's position and `pose.ux, pose.uy`, with the arithmetic
 * of `landerParts` (lander.ts).
 */
export function setPoseParts(pose: Pose, lander: Lander, tuning: Tuning): void {
  const ux = pose.ux;
  const uy = pose.uy;
  const fx = lander.x - ux * tuning.footY;
  const fy = lander.y - uy * tuning.footY;
  const sx = uy * tuning.footX;
  const sy = ux * tuning.footX;
  pose.hx = lander.x;
  pose.hy = lander.y;
  pose.lx = fx + sx;
  pose.ly = fy - sy;
  pose.rx = fx - sx;
  pose.ry = fy + sy;
}

/** A touchdown's measures (docs/03, "The judgement"), and the surface whose row judges them. */
export interface Measures {
  surface: SurfaceId;
  /** Speed into the ground, u/s, positive closing. */
  vn: number;
  /** Speed along the ground, u/s, signed. */
  vt: number;
  /** Lander's up against the ground normal, radians, positive clockwise. */
  tilt: number;
  /** rad/s, signed. */
  spin: number;
  /** Ground normal against the local vertical at the centre, radians, 0 or more. */
  slope: number;
}

export function createMeasures(): Measures {
  return { surface: Surface.rock, vn: 0, vt: 0, tilt: 0, spin: 0, slope: 0 };
}

/**
 * The first limit the measures break, in the rule's order (speed into the ground, speed along it,
 * tilt, spin, slope), or `Fail.none`. Each limit is "at most", and each comparison is written so
 * that a NaN breaks it. The surface must be solid: a liquid's limits are all 0.
 */
export function judgeTouchdown(tuning: Tuning, m: Measures): FailId {
  const s = m.surface;
  if (!(m.vn <= tuning.landVn[s])) return Fail.tooFast;
  if (!(Math.abs(m.vt) <= tuning.landVt[s])) return Fail.sideways;
  if (!(Math.abs(m.tilt) <= tuning.landTilt[s])) return Fail.tilted;
  if (!(Math.abs(m.spin) <= tuning.landSpin[s])) return Fail.spinning;
  if (!(m.slope <= tuning.maxSlope)) return Fail.steep;
  return Fail.none;
}

/** Every measure under half its limit: the landing's grade. */
function isPerfect(tuning: Tuning, m: Measures): boolean {
  const s = m.surface;
  return (
    m.vn < tuning.landVn[s] / 2 &&
    Math.abs(m.vt) < tuning.landVt[s] / 2 &&
    Math.abs(m.tilt) < tuning.landTilt[s] / 2 &&
    Math.abs(m.spin) < tuning.landSpin[s] / 2 &&
    m.slope < tuning.maxSlope / 2
  );
}

/** The point of a planet's outline nearest a point, both relative to the planet's centre. */
interface GroundPoint {
  /** In. */
  px: number;
  py: number;
  /** Out: the point, and the segment it lies on. */
  x: number;
  y: number;
  seg: number;
}

function createGroundPoint(): GroundPoint {
  return { px: 0, py: 0, x: 0, y: 0, seg: 0 };
}

/**
 * The ground under a foot: the nearest point of the outline to `g.px, g.py`, searched over the
 * terrain's window of segments either side of the point's own, as the contact query searches,
 * but with no cut-off for distance, so a foot that is not touching has a ground point too. Solid
 * ground takes a tie from a liquid. A liquid's ground is its level, straight under the point:
 * that is where a foot over water would meet it.
 */
function groundPoint(terrain: Terrain, g: GroundPoint): void {
  const px = g.px;
  const py = g.py;
  const n = terrain.n;
  let th = atan2(py, px);
  if (th < 0) th += TAU;
  let i0 = Math.floor(th * terrain.invStep) | 0;
  if (i0 >= n) i0 = n - 1;
  const xs = terrain.x;
  const ys = terrain.y;
  const invLen2 = terrain.invLen2;
  const surf = terrain.surf;
  const window = terrain.window;
  let best = Infinity;
  let bestLiquid = false;
  let seg = i0;
  let cx = xs[i0];
  let cy = ys[i0];
  let i = i0 - window;
  if (i < 0) i += n;
  for (let k = -window; k <= window; k++) {
    const ax = xs[i];
    const ay = ys[i];
    const ex = xs[i + 1] - ax;
    const ey = ys[i + 1] - ay;
    const t = ((px - ax) * ex + (py - ay) * ey) * invLen2[i];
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
  if (bestLiquid) {
    const d = Math.sqrt(px * px + py * py);
    if (d > 0) {
      cx = (px / d) * terrain.liquidR;
      cy = (py / d) * terrain.liquidR;
    }
  }
  g.x = cx;
  g.y = cy;
  g.seg = seg;
}

/** Segment `seg` of an outline of `n` segments lies in the run starting at `first`. */
function inRun(first: number, count: number, seg: number, n: number): boolean {
  let k = seg - first;
  if (k < 0) k += n;
  return k < count;
}

/** The pad whose flat holds both segments on this body, or -1. */
function padUnder(system: System, body: number, n: number, segA: number, segB: number): number {
  const pads = system.pads;
  for (let p = 0; p < pads.length; p++) {
    const pad = pads[p];
    if (pad.body !== body) continue;
    const run = pad.run;
    if (inRun(run.first, run.count, segA, n) && inRun(run.first, run.count, segB, n)) return p;
  }
  return -1;
}

/** Where a planet is during one piece of the step, in the world frame, and how fast it moves. */
interface Frame {
  body: number;
  bx: number;
  by: number;
  bvx: number;
  bvy: number;
  /** Where the planet will be when the step ends: a landed lander rides from there. */
  ex: number;
  ey: number;
}

function createFrame(): Frame {
  return { body: -1, bx: 0, by: 0, bvx: 0, bvy: 0, ex: 0, ey: 0 };
}

/** The contact found for the disc being tested. */
const QUERY = createContactQuery();
/** The placed lander's discs, checked before a landing stands. */
const CHECK = createContactQuery();
const LEFT = createGroundPoint();
const RIGHT = createGroundPoint();
const FRAME = createFrame();
const MEASURES = createMeasures();

/** Pushes the lander, and the pose with it, out of the ground by `QUERY.pen` along its normal. */
function pushOut(lander: Lander, pose: Pose): void {
  const pen = QUERY.pen;
  if (!(pen > 0)) return;
  const dx = QUERY.nx * pen;
  const dy = QUERY.ny * pen;
  lander.x += dx;
  lander.y += dy;
  pose.hx += dx;
  pose.hy += dy;
  pose.lx += dx;
  pose.ly += dy;
  pose.rx += dx;
  pose.ry += dy;
}

/**
 * The lander is a wreck. Its offset from the body, as the body is when the step ends, is kept so
 * the wreck can be drawn riding a moving planet. The wreck itself moves no more.
 */
function wreckOn(lander: Lander, status: Lander['status']): void {
  lander.status = status;
  lander.offX = lander.x - FRAME.ex;
  lander.offY = lander.y - FRAME.ey;
}

/** The measures against the contact in `QUERY`: for a hull strike and a bounce. */
function measureContact(lander: Lander, pose: Pose): void {
  const nx = QUERY.nx;
  const ny = QUERY.ny;
  const rvx = lander.vx - FRAME.bvx;
  const rvy = lander.vy - FRAME.bvy;
  MEASURES.surface = QUERY.surface;
  MEASURES.vn = -(rvx * nx + rvy * ny);
  MEASURES.vt = rvx * -ny + rvy * nx;
  MEASURES.tilt = atan2(nx * pose.uy - ny * pose.ux, nx * pose.ux + ny * pose.uy);
  MEASURES.spin = lander.spin;
  const cx = lander.x - FRAME.bx;
  const cy = lander.y - FRAME.by;
  MEASURES.slope = Math.abs(atan2(nx * cy - ny * cx, nx * cx + ny * cy));
}

/** Writes the measures and the rest of a touchdown's record into a claimed event. */
function emitTouch(
  events: EventBuffer | null,
  kind: EventKindId,
  lander: Lander,
  fail: FailId,
  pad: number,
  perfect: boolean,
): void {
  if (events === null) return;
  const event = nextEvent(events, kind);
  if (event === null) return;
  event.x = lander.x;
  event.y = lander.y;
  event.nx = lander.nx;
  event.ny = lander.ny;
  event.body = FRAME.body;
  event.surface = MEASURES.surface;
  event.pad = pad;
  event.vn = MEASURES.vn;
  event.vt = MEASURES.vt;
  event.tilt = MEASURES.tilt;
  event.spin = MEASURES.spin;
  event.slope = MEASURES.slope;
  event.fail = fail;
  event.perfect = perfect;
}

/** A liquid took the lander. */
function sink(lander: Lander, events: EventBuffer | null): void {
  wreckOn(lander, QUERY.surface === Surface.water ? Status.water : Status.lava);
  lander.flags |= Flag.impact;
  MEASURES.surface = QUERY.surface;
  MEASURES.vn = 0;
  MEASURES.vt = 0;
  MEASURES.tilt = 0;
  MEASURES.spin = lander.spin;
  MEASURES.slope = 0;
  emitTouch(events, EventKind.wrecked, lander, Fail.none, -1, false);
}

/** The hull struck the ground. */
function strikeHull(lander: Lander, pose: Pose, events: EventBuffer | null): void {
  measureContact(lander, pose);
  wreckOn(lander, Status.crashed);
  lander.flags |= Flag.impact;
  emitTouch(events, EventKind.wrecked, lander, Fail.hull, -1, false);
}

/** A disc closing on rubber fast enough: push out, turn the speed into the ground round. */
function bounce(lander: Lander, pose: Pose, events: EventBuffer | null, tuning: Tuning): void {
  measureContact(lander, pose);
  pushOut(lander, pose);
  const nx = QUERY.nx;
  const ny = QUERY.ny;
  const rvx = lander.vx - FRAME.bvx;
  const rvy = lander.vy - FRAME.bvy;
  const vn = rvx * nx + rvy * ny;
  let out = -vn * tuning.rubberBounce;
  // OPEN: rubber's numbers. Rubber gives back most of what it takes, and the rebound is capped
  // as Planet Golf caps it (contact.maxRebound).
  if (out > tuning.maxRebound) out = tuning.maxRebound;
  lander.vx = FRAME.bvx + rvx + (out - vn) * nx;
  lander.vy = FRAME.bvy + rvy + (out - vn) * ny;
  lander.flags |= Flag.impact;
  emitTouch(events, EventKind.bounce, lander, Fail.none, -1, false);
}

/**
 * A foot closing on solid ground: measure the touchdown against the ground line and judge it. A
 * good one puts the lander down, riding the body; any other is a crash.
 */
function touchDown(
  lander: Lander,
  system: System,
  tuning: Tuning,
  terrain: Terrain,
  pose: Pose,
  events: EventBuffer | null,
): void {
  const bx = FRAME.bx;
  const by = FRAME.by;
  const body = FRAME.body;
  // The row is the surface the closing foot met.
  MEASURES.surface = QUERY.surface;
  const contactNx = QUERY.nx;
  const contactNy = QUERY.ny;

  LEFT.px = pose.lx - bx;
  LEFT.py = pose.ly - by;
  groundPoint(terrain, LEFT);
  RIGHT.px = pose.rx - bx;
  RIGHT.py = pose.ry - by;
  groundPoint(terrain, RIGHT);
  const pad = padUnder(system, body, terrain.n, LEFT.seg, RIGHT.seg);

  // The local vertical at the lander's centre.
  const cx = lander.x - bx;
  const cy = lander.y - by;
  const dc = Math.sqrt(cx * cx + cy * cy);
  const vx = dc > 0 ? cx / dc : contactNx;
  const vy = dc > 0 ? cy / dc : contactNy;

  let nx: number;
  let ny: number;
  if (pad >= 0) {
    // A pad's flat is a level arc: its normal under the lander is the local vertical.
    nx = vx;
    ny = vy;
  } else {
    const gx = RIGHT.x - LEFT.x;
    const gy = RIGHT.y - LEFT.y;
    const len = Math.sqrt(gx * gx + gy * gy);
    if (len > tuning.epsNormal) {
      // The ground line from the left point to the right, turned a quarter turn anticlockwise on
      // screen: the way out of the ground for a lander standing the right way up.
      nx = gy / len;
      ny = -gx / len;
      // Upside down, the feet swap sides: the normal must still point out of the ground.
      const mx = LEFT.x + RIGHT.x;
      const my = LEFT.y + RIGHT.y;
      if (nx * mx + ny * my < 0) {
        nx = -nx;
        ny = -ny;
      }
    } else {
      // Both feet are nearest one point, a sharp crest: the touched normal is all there is.
      nx = contactNx;
      ny = contactNy;
    }
  }

  // OPEN: the speeds are the centre's, not the closing foot's, so a spin adds nothing to them.
  const rvx = lander.vx - FRAME.bvx;
  const rvy = lander.vy - FRAME.bvy;
  MEASURES.vn = -(rvx * nx + rvy * ny);
  MEASURES.vt = rvx * -ny + rvy * nx;
  MEASURES.tilt = atan2(nx * pose.uy - ny * pose.ux, nx * pose.ux + ny * pose.uy);
  MEASURES.spin = lander.spin;
  MEASURES.slope = Math.abs(atan2(nx * vy - ny * vx, nx * vx + ny * vy));
  lander.nx = nx;
  lander.ny = ny;
  lander.flags |= Flag.contact;

  // OPEN: landed or crashed, with no middle band between them. A landed lander does not slide,
  // on ice or anywhere.
  let fail = judgeTouchdown(tuning, MEASURES);
  if (fail === Fail.none) {
    // OPEN: the heading is set to the ground normal on landing.
    const stand = STAND;
    stand.ux = nx;
    stand.uy = ny;
    if (pad >= 0) {
      standHeight(tuning, terrain, system.pads[pad].run.first);
      stand.offX = stand.rho * nx;
      stand.offY = stand.rho * ny;
    } else {
      // Both feet rest on the ground line, with the centre kept where it was along the ground.
      const mx = (LEFT.x + RIGHT.x) / 2;
      const my = (LEFT.y + RIGHT.y) / 2;
      const along = (cx - mx) * -ny + (cy - my) * nx;
      const up = tuning.footY + tuning.footR;
      stand.offX = mx - ny * along + nx * up;
      stand.offY = my + nx * along + ny * up;
    }
    fail = checkStand(terrain, tuning);
    if (fail === Fail.none) {
      lander.status = Status.landed;
      lander.heading = atan2(ny, nx);
      lander.spin = 0;
      lander.body = body;
      lander.offX = stand.offX;
      lander.offY = stand.offY;
      lander.x = FRAME.ex + stand.offX;
      lander.y = FRAME.ey + stand.offY;
      lander.vx = FRAME.bvx;
      lander.vy = FRAME.bvy;
      lander.pad = pad;
      lander.surface = MEASURES.surface;
      lander.flags |= Flag.landed;
      emitTouch(events, EventKind.landed, lander, Fail.none, pad, isPerfect(tuning, MEASURES));
      return;
    }
    if (CHECK.kind === ContactKind.liquid) {
      QUERY.surface = CHECK.surface;
      sink(lander, events);
      return;
    }
  }
  wreckOn(lander, Status.crashed);
  lander.flags |= Flag.impact;
  emitTouch(events, EventKind.wrecked, lander, fail, pad, false);
}

/** A pose a lander would stand in: its centre from the body's centre, and its up. */
interface Stand {
  offX: number;
  offY: number;
  ux: number;
  uy: number;
  /** Out of `standHeight`. */
  rho: number;
}

function createStand(): Stand {
  return { offX: 0, offY: 0, ux: 0, uy: -1, rho: 0 };
}

const STAND = createStand();

/**
 * Into `STAND.rho`: how far from the body's centre a lander standing upright on a pad's level arc
 * has its centre. The arc's radius is that of vertex `vertex`, any vertex of the flat. Each foot's
 * disc then touches the arc, `radius + footR` from the body's centre.
 */
function standHeight(tuning: Tuning, terrain: Terrain, vertex: number): void {
  const reach = terrain.r[vertex] + tuning.footR;
  STAND.rho = tuning.footY + Math.sqrt(reach * reach - tuning.footX * tuning.footX);
}

/**
 * Checks the pose in `STAND` that a good touchdown would put the lander in, before it stands: the
 * hull must touch nothing and each foot must stand outside the ground and out of any liquid.
 * Returns `Fail.hull` for the hull, `Fail.steep` for a foot sunk in ground too rough to stand on,
 * or `Fail.none`. `CHECK.kind` is liquid when a liquid would take the lander. The radial failsafe
 * answering here is not counted: this checks a pose, not a contact the drift found.
 */
function checkStand(terrain: Terrain, tuning: Tuning): FailId {
  const q = CHECK;
  const stand = STAND;
  q.px = stand.offX;
  q.py = stand.offY;
  q.r = tuning.hullR;
  if (queryTerrain(terrain, tuning, q) !== ContactKind.none) return Fail.hull;
  const fx = stand.offX - stand.ux * tuning.footY;
  const fy = stand.offY - stand.uy * tuning.footY;
  const sx = stand.uy * tuning.footX;
  const sy = stand.ux * tuning.footX;
  q.r = tuning.footR;
  for (let f = 0; f < 2; f++) {
    q.px = f === 0 ? fx + sx : fx - sx;
    q.py = f === 0 ? fy - sy : fy + sy;
    const kind = queryTerrain(terrain, tuning, q);
    if (kind === ContactKind.liquid) return Fail.hull;
    if (kind === ContactKind.solid && q.deep) return Fail.steep;
  }
  q.kind = ContactKind.none;
  return Fail.none;
}

/**
 * Tests the lander's discs against one planet after piece `sub` of `subCount` of the step's
 * drift, and answers every contact (docs/03, "The judgement"). Returns true if any disc touched,
 * a loss included. `bodies` holds the bodies at the END of the step, so the planet is taken to be
 * where it was after this piece: its end position less its velocity times the time still to run.
 * `pose` holds the disc centres for the lander's position and is kept up to date with any push.
 */
export function contactPlanet(
  lander: Lander,
  system: System,
  tuning: Tuning,
  bodies: F64,
  body: number,
  sub: number,
  subCount: number,
  pose: Pose,
  events: EventBuffer | null,
): boolean {
  const terrain = system.bodies[body].terrain;
  if (terrain === null) return false;
  const k = 4 * body;
  const bvx = bodies[k + 2];
  const bvy = bodies[k + 3];
  const hs = tuning.h / subCount;
  // Exactly 0 after the last piece, so the planet is then exactly where the buffer has it.
  const toRun = (subCount - sub) * hs;
  const bx = bodies[k] - bvx * toRun;
  const by = bodies[k + 1] - bvy * toRun;
  FRAME.body = body;
  FRAME.bx = bx;
  FRAME.by = by;
  FRAME.bvx = bvx;
  FRAME.bvy = bvy;
  FRAME.ex = bodies[k];
  FRAME.ey = bodies[k + 1];

  const q = QUERY;
  let touched = false;
  // The hull, the left foot, the right foot.
  for (let d = 0; d < 3; d++) {
    if (d === 0) {
      q.px = pose.hx - bx;
      q.py = pose.hy - by;
      q.r = tuning.hullR;
    } else if (d === 1) {
      q.px = pose.lx - bx;
      q.py = pose.ly - by;
      q.r = tuning.footR;
    } else {
      q.px = pose.rx - bx;
      q.py = pose.ry - by;
      q.r = tuning.footR;
    }
    const kind = queryTerrain(terrain, tuning, q);
    if (kind === ContactKind.none) continue;
    touched = true;
    if (q.deep) lander.recoveries += 1;
    lander.body = body;
    lander.surface = q.surface;
    lander.nx = q.nx;
    lander.ny = q.ny;
    lander.flags |= Flag.contact;
    if (kind === ContactKind.liquid) {
      sink(lander, events);
      return true;
    }

    const closing = (lander.vx - bvx) * q.nx + (lander.vy - bvy) * q.ny;
    if (q.surface === Surface.rubber && closing < 0) {
      // Written so that a NaN speed does not bounce.
      if (-closing * tuning.rubberBounce >= tuning.rubberMin) {
        bounce(lander, pose, events, tuning);
        continue;
      }
      // Too slow to bounce: the stopping rule. A hull has struck, and a foot is judged by
      // rubber's row.
      if (d === 0) strikeHull(lander, pose, events);
      else touchDown(lander, system, tuning, terrain, pose, events);
      return true;
    }
    if (d === 0 && q.surface !== Surface.rubber) {
      strikeHull(lander, pose, events);
      return true;
    }
    if (d !== 0 && closing < 0) {
      touchDown(lander, system, tuning, terrain, pose, events);
      return true;
    }
    // Moving away or along: a lift-off, a skim, or rubber not closing. Out of the ground only.
    pushOut(lander, pose);
  }
  return touched;
}

/**
 * Stands the lander on a pad: landed, upright on the pad's level flat at the pad's own angle,
 * riding its body from where `bodies` has it, with nothing else changed (the tank is the
 * caller's). The world.ts and journey.ts entry points call this.
 */
export function standOnPad(
  lander: Lander,
  system: System,
  tuning: Tuning,
  bodies: F64,
  pad: number,
): void {
  const p = system.pads[pad];
  const terrain = system.bodies[p.body].terrain;
  // Cannot happen: the compiler puts every pad on a planet. The test is here for the compiler.
  if (terrain === null) throw new RangeError('a pad is on a body with no terrain');
  standHeight(tuning, terrain, p.run.first);
  const rho = STAND.rho;
  const k = 4 * p.body;
  // The heading in -PI..PI, the same angle as the pad's own.
  let heading = p.angle;
  if (heading > PI) heading -= TAU;
  lander.status = Status.landed;
  lander.heading = heading;
  lander.spin = 0;
  lander.body = p.body;
  lander.offX = rho * p.nx;
  lander.offY = rho * p.ny;
  lander.x = bodies[k] + lander.offX;
  lander.y = bodies[k + 1] + lander.offY;
  lander.vx = bodies[k + 2];
  lander.vy = bodies[k + 3];
  lander.surface = Surface.pad;
  lander.nx = p.nx;
  lander.ny = p.ny;
  lander.pad = pad;
  lander.airTicks = 0;
  lander.warpTicks = 0;
  lander.dominant = p.body;
  lander.flags = 0;
}
