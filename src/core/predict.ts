/**
 * The coast line (docs/03, "Prediction"): where the lander goes if the engine is cut now, worked
 * out by flying a copy of it ahead with `step`, the one step function play uses (hard rule 3). The
 * line is not an estimate of the flight: it is the flight, sampled. Lifted from Planet Golf's
 * `predictFlight`.
 *
 * It flies with no throttle and no turn, so a spinning lander's spin dies away as it would if the
 * player let go of everything. The line stops at the first touch of a planet's surface (a
 * landing, a crash, a liquid or a bounce), a star, or the horizon, `tuning.previewSteps`. Point j
 * of a run is the copy after step `j * sampleEvery + 1`, so a line can be laid over a lander
 * flown with the engine off tick for tick, and the last point is always where the copy ended.
 *
 * This is a hot-path file: the game runs it every frame. Nothing here allocates except the
 * create* functions and, once per system and tuning, the scratch world they make.
 */
import { bodiesAt } from './bodies';
import type { Tuning } from './config';
import { clearEvents, createEvents } from './events';
import { createMeasures, judgeTouchdown } from './landing';
import { copyLander, createLander, INPUT_NONE } from './lander';
import { atan2, cos, sin } from './maths';
import { step } from './step';
import { EventKind, Fail, Flag, isWrecked, Status, Surface } from './types';
import type { EventBuffer, FailId, Lander, SurfaceId } from './types';
import { copyWorld, createWorld } from './world';
import type { World } from './world';

/** How a coast line ends. */
export const CoastEnd = Object.freeze({ horizon: 0, ground: 1, star: 2 } as const);

export interface Coast {
  /** x, y pairs. */
  readonly points: Float64Array;
  count: number;
  /** Point indices where a new run starts (after a warp). */
  readonly breaks: Int32Array;
  breakCount: number;
  /** How it ended: 0 the horizon, 1 ground, 2 a wreck that is not ground (a star). */
  end: number;
  endBody: number;
  endSurface: SurfaceId;
  /** Where that body will be at the end tick (to draw a ghost of a moving body). */
  endBodyX: number;
  endBodyY: number;
  endTick: number;
  /**
   * For ground: the landing measures on arrival with the present heading, and what they would be
   * judged. A bounce and a liquid are judged `Fail.none`: the line says what it met in
   * `endSurface`. A hull strike is `Fail.hull`.
   */
  vn: number;
  vt: number;
  tilt: number;
  fail: FailId;
  /** Scratch for the flight ahead. Not for drawing. */
  readonly scratchLander: Lander;
  readonly scratchEvents: EventBuffer;
  scratchWorld: World | null;
}

/**
 * Buffers for the coast lines of this tuning: one point per `sampleEvery` steps of its horizon,
 * plus the end point and one spare, and `maxBreaks` breaks. A new tuning with a longer horizon
 * (`dev.preview`) wants a new coast; an old one still works, its line cut short.
 */
export function createCoast(tuning: Tuning): Coast {
  const points = Math.ceil(tuning.previewSteps / tuning.sampleEvery) + 2;
  return {
    points: new Float64Array(2 * points),
    count: 0,
    breaks: new Int32Array(tuning.maxBreaks),
    breakCount: 0,
    end: CoastEnd.horizon,
    endBody: -1,
    endSurface: Surface.rock,
    endBodyX: 0,
    endBodyY: 0,
    endTick: 0,
    vn: 0,
    vt: 0,
    tilt: 0,
    fail: Fail.none,
    scratchLander: createLander(),
    scratchEvents: createEvents(),
    scratchWorld: null,
  };
}

/** The scratch world for `world`'s system and tuning, made once and kept. */
function createScratchWorld(coast: Coast, world: World): World {
  const scratch = createWorld(world.system, world.tuning);
  coast.scratchWorld = scratch;
  return scratch;
}

const ARRIVAL = createMeasures();

/**
 * Where the lander goes with the engine off, by the real step. Does not disturb `world` or
 * `lander`. A lander that is not flying has no line: `count` is 0 and `end` the horizon.
 */
export function predictCoast(world: World, lander: Lander, coast: Coast): void {
  coast.count = 0;
  coast.breakCount = 0;
  coast.end = CoastEnd.horizon;
  coast.endBody = -1;
  coast.endSurface = Surface.rock;
  coast.endBodyX = 0;
  coast.endBodyY = 0;
  coast.endTick = world.tick;
  coast.vn = 0;
  coast.vt = 0;
  coast.tilt = 0;
  coast.fail = Fail.none;
  if (lander.status !== Status.flying) return;

  let scratch = coast.scratchWorld;
  if (scratch === null || scratch.system !== world.system || scratch.tuning !== world.tuning) {
    scratch = createScratchWorld(coast, world);
  }
  copyWorld(scratch, world);
  const copy = coast.scratchLander;
  copyLander(copy, lander);
  const events = coast.scratchEvents;
  const tuning = world.tuning;
  const points = coast.points;
  const maxPoints = points.length >> 1;
  const breaks = coast.breaks;
  const maxBreaks = breaks.length;
  const sampleEvery = tuning.sampleEvery;
  const steps = tuning.previewSteps;
  let count = 0;
  let breakCount = 0;
  let end: number = CoastEnd.horizon;

  for (let k = 0; k < steps; k++) {
    clearEvents(events);
    scratch.tick += 1;
    bodiesAt(scratch.system, tuning, scratch.tick, scratch.bodies);
    step(copy, scratch, INPUT_NONE, events);
    if ((copy.flags & Flag.warped) !== 0 && breakCount < maxBreaks) {
      breaks[breakCount] = count;
      breakCount += 1;
    }
    // One slot is always kept back for the end point.
    if (k % sampleEvery === 0 && count < maxPoints - 1) {
      points[2 * count] = copy.x;
      points[2 * count + 1] = copy.y;
      count += 1;
    }
    if (copy.status !== Status.flying) {
      end =
        copy.status === Status.sun || copy.status === Status.blackhole
          ? CoastEnd.star
          : CoastEnd.ground;
      break;
    }
    // A bounce is the first touch too: the line shows where the lander comes down, not after.
    if ((copy.flags & Flag.impact) !== 0) {
      end = CoastEnd.ground;
      break;
    }
  }

  // The line finishes exactly where the copy did, whether or not that step was a sample.
  if (count === 0 || points[2 * count - 2] !== copy.x || points[2 * count - 1] !== copy.y) {
    if (count < maxPoints) {
      points[2 * count] = copy.x;
      points[2 * count + 1] = copy.y;
      count += 1;
    }
  }
  coast.count = count;
  coast.breakCount = breakCount;
  coast.end = end;
  coast.endTick = scratch.tick;
  if (end === CoastEnd.horizon) return;

  const body = copy.body;
  coast.endBody = body;
  coast.endSurface = copy.surface;
  if (body >= 0) {
    coast.endBodyX = scratch.bodies[4 * body];
    coast.endBodyY = scratch.bodies[4 * body + 1];
  }
  if (end !== CoastEnd.ground) return;

  // The touch's record: the measures as the step took them.
  let found = -1;
  for (let i = 0; i < events.count; i++) {
    const kind = events.items[i].kind;
    if (kind === EventKind.landed || kind === EventKind.wrecked || kind === EventKind.bounce) {
      found = i;
    }
  }
  if (found < 0) return;
  const event = events.items[found];
  coast.vn = event.vn;
  coast.vt = event.vt;
  // Against the present heading, not the copy's, which the dying spin has turned a little.
  const ux = cos(lander.heading);
  const uy = sin(lander.heading);
  const tilt = atan2(event.nx * uy - event.ny * ux, event.nx * ux + event.ny * uy);
  coast.tilt = tilt;
  if (
    event.kind === EventKind.bounce ||
    (isWrecked(copy.status) && copy.status !== Status.crashed)
  ) {
    coast.fail = Fail.none;
  } else if (event.fail === Fail.hull) {
    coast.fail = Fail.hull;
  } else {
    ARRIVAL.surface = event.surface;
    ARRIVAL.vn = event.vn;
    ARRIVAL.vt = event.vt;
    ARRIVAL.tilt = tilt;
    ARRIVAL.spin = event.spin;
    ARRIVAL.slope = event.slope;
    coast.fail = judgeTouchdown(tuning, ARRIVAL);
  }
}
