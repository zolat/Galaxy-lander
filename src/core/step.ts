/**
 * The step: one fixed tick of a lander. Play, the coast line, the fuzz and every test call this
 * one function (hard rule 3), so what the coast line draws is what the lander then does.
 *
 * The integrator is Planet Golf's semi-implicit Euler: gravity and thrust change the velocity
 * first (the kick), then the new velocity moves the lander (the drift). Gravity is sampled once,
 * at the centre, where the step starts. Near a planet the drift is cut into equal pieces short
 * enough that no disc of the lander can pass through the ground between two contact tests, the
 * turn included (landing.ts has the bound written out), and each piece is followed by the
 * contact tests of landing.ts. Away from every planet the drift is one move.
 *
 * `world.bodies` holds every body's state at the END of the step (bodies.ts), so the lander moves
 * from tick k to k + 1 against the bodies of tick k + 1.
 *
 * The order within a step (docs/03, "The step"): not flying (0), the turn (1), gravity and air
 * (2), thrust (3), the kick (4), the drift with contact (5), stars (6), gates (7), bookkeeping
 * (8). A landed lander that lifts off this tick does not turn: it carries on from (2).
 *
 * This is a hot-path file: nothing in it may allocate, and no float crosses a call.
 */
import { nextEvent } from './events';
import { contactPlanet, createPose, setPoseParts } from './landing';
import { inputThrottle, inputTurn, THROTTLE_STEPS, TURN_STEPS } from './lander';
import { cos, PI, sin, TAU } from './maths';
import { BodyKind, EventKind, Flag, Status } from './types';
import type { EventBuffer, F64, Lander } from './types';
import type { World } from './world';

/** The lander's pose through the drift's pieces. */
const POSE = createPose();

/** A landed lander rides its body: position and velocity from the body and the offset. */
function ride(lander: Lander, bodies: F64): void {
  const k = 4 * lander.body;
  lander.x = bodies[k] + lander.offX;
  lander.y = bodies[k + 1] + lander.offY;
  lander.vx = bodies[k + 2];
  lander.vy = bodies[k + 3];
  lander.airTicks = 0;
}

/**
 * Advances the lander by one tick of `world`, whose bodies must already be where this tick ends
 * (`advance` in world.ts sees to it). `input` is a packed input (lander.ts). Lift-offs, landings,
 * wrecks, bounces and warps are reported to `events` when it is given; the caller clears it.
 */
export function step(
  lander: Lander,
  world: World,
  input: number,
  events: EventBuffer | null,
): void {
  // 0. Not flying. The flags say what this step did, so they are cleared whatever happens next.
  lander.flags = 0;
  const status = lander.status;
  if (status !== Status.flying && status !== Status.landed) return;
  const system = world.system;
  const tuning = world.tuning;
  const bodies = world.bodies;
  const h = tuning.h;
  const throttle = inputThrottle(input);
  // A tank that cannot cover the tick burns what is left, for a matching share of the push.
  const burn = throttle < lander.fuel ? throttle : lander.fuel > 0 ? lander.fuel : 0;
  if (status === Status.landed && burn === 0) {
    ride(lander, bodies);
    return;
  }

  // 2. Gravity, summed over every body with mass, the body that pulls hardest, and the drag of
  // any atmosphere the lander is in, all at the centre as the step begins.
  const list = system.bodies;
  const count = list.length;
  const gravity = tuning.gravity;
  const epsDist2 = tuning.epsDist2;
  const px = lander.x;
  const py = lander.y;
  const vx = lander.vx;
  const vy = lander.vy;
  let ax = 0;
  let ay = 0;
  let best = 0;
  let dom = -1;
  let atmo = false;
  for (let i = 0; i < count; i++) {
    const body = list[i];
    if (body.kind === BodyKind.anchor) continue;
    const k = 4 * i;
    const dx = bodies[k] - px;
    const dy = bodies[k + 1] - py;
    const raw2 = dx * dx + dy * dy;
    const d2 = raw2 < epsDist2 ? epsDist2 : raw2;
    const d = Math.sqrt(d2);
    const mu = body.mu;
    if (mu > 0) {
      // Inverse square down to the softening radius, constant inside it.
      const a = (mu * gravity) / (d2 < body.soft2 ? body.soft2 : d2);
      ax += (a * dx) / d;
      ay += (a * dy) / d;
      const pull = mu / raw2;
      if (pull > best) {
        best = pull;
        dom = i;
      }
    }
    // Air drags the lander towards the body's own velocity, thickest at the ground.
    const top = body.atmoTop;
    if (top > 0 && d < top) {
      let density = (top - d) * body.atmoInvH;
      if (density > 1) density = 1;
      const kd = body.atmoDrag * density;
      ax -= kd * (vx - bodies[k + 2]);
      ay -= kd * (vy - bodies[k + 3]);
      atmo = true;
    }
  }

  // 3. Thrust along the heading as the step begins. The heading's pair is worked out once.
  const ux = cos(lander.heading);
  const uy = sin(lander.heading);
  const push = (burn / THROTTLE_STEPS) * tuning.thrust;
  const tx = push * ux;
  const ty = push * uy;
  if (burn > 0) {
    lander.fuel -= burn;
    lander.flags |= Flag.thrust;
    if (lander.fuel === 0) lander.flags |= Flag.fuelOut;
  }

  if (status === Status.landed) {
    // 0, continued. The lander lifts off only if this tick's kick would carry it away from the
    // ground it stands on, against the body as it moves: the push along the ground's normal
    // beats the net pull of gravity there, the body's own swing on its rail included. Otherwise
    // the fuel is spent and nothing else happens.
    const k = 4 * lander.body;
    const away =
      (vx + (ax + tx) * h - bodies[k + 2]) * lander.nx +
      (vy + (ay + ty) * h - bodies[k + 3]) * lander.ny;
    if (!(away > 0)) {
      ride(lander, bodies);
      return;
    }
    lander.status = Status.flying;
    lander.flags |= Flag.liftoff;
    if (events !== null) {
      const event = nextEvent(events, EventKind.liftoff);
      if (event !== null) {
        event.x = px;
        event.y = py;
        event.nx = lander.nx;
        event.ny = lander.ny;
        event.body = lander.body;
        event.surface = lander.surface;
        event.pad = lander.pad;
      }
    }
    lander.pad = -1;
  } else {
    // 1. The turn. The spin moves towards the commanded rate by at most turnAccel * h; the
    // heading then turns by spin * h, spread across the drift's pieces below.
    // OPEN: rate control (the input commands a rate, reached quickly) or momentum (the input
    // pushes the spin, which keeps going).
    const want = (inputTurn(input) / TURN_STEPS) * tuning.turnRate;
    const most = tuning.turnAccel * h;
    const gap = want - lander.spin;
    if (gap > most) lander.spin += most;
    else if (gap < -most) lander.spin -= most;
    else lander.spin = want;
  }
  lander.dominant = dom;
  if (atmo) lander.flags |= Flag.atmo;

  // 4. Kick.
  lander.vx = vx + (ax + tx) * h;
  lander.vy = vy + (ay + ty) * h;

  // 5. Drift, with the velocity the kick has just made, and contact.
  //
  // Which planets could the lander touch this step? One whose highest ground is within reach of
  // where the lander starts: its reach, a margin, and a few steps' worth of the fastest it moves
  // against any planet. The whole lander is within its reach of the centre at any heading, so
  // the turn needs nothing more here.
  const planets = system.planets;
  const planetCount = planets.length;
  let fastest2 = 0;
  for (let p = 0; p < planetCount; p++) {
    const k = 4 * planets[p];
    const rvx = lander.vx - bodies[k + 2];
    const rvy = lander.vy - bodies[k + 3];
    const rv2 = rvx * rvx + rvy * rvy;
    if (rv2 > fastest2) fastest2 = rv2;
  }
  const near =
    tuning.reach + tuning.broadMargin + tuning.nearTravelFactor * (Math.sqrt(fastest2) * h);
  let nearMask = 0;
  let nearFastest2 = 0;
  for (let p = 0; p < planetCount; p++) {
    const i = planets[p];
    const k = 4 * i;
    const bvx = bodies[k + 2];
    const bvy = bodies[k + 3];
    // Measured from where the planet was when the step began: the buffer holds where it ends.
    const dx = lander.x - (bodies[k] - bvx * h);
    const dy = lander.y - (bodies[k + 1] - bvy * h);
    const limit = list[i].maxR + near;
    if (dx * dx + dy * dy <= limit * limit) {
      nearMask |= 1 << i;
      const rvx = lander.vx - bvx;
      const rvy = lander.vy - bvy;
      const rv2 = rvx * rvx + rvy * rvy;
      if (rv2 > nearFastest2) nearFastest2 = rv2;
    }
  }

  const heading = lander.heading;
  const spin = lander.spin;
  let contactBody = -1;
  if (nearMask === 0) {
    lander.x += lander.vx * h;
    lander.y += lander.vy * h;
    lander.heading = heading + spin * h;
  } else {
    // Enough pieces that no disc moves further than maxTravel against a near planet in one: the
    // centre's speed against it, and the turn's sweep at the reach.
    const sweep = (spin < 0 ? -spin : spin) * tuning.reach;
    let pieces = Math.ceil(((Math.sqrt(nearFastest2) + sweep) * h) / tuning.maxTravel);
    if (pieces < 1) pieces = 1;
    else if (pieces > tuning.maxSubMoves) pieces = tuning.maxSubMoves;
    const hs = h / pieces;
    // The up vector turns by the same angle each piece. With no spin the turn is exactly none.
    const turn = spin * hs;
    const cr = spin === 0 ? 1 : cos(turn);
    const sr = spin === 0 ? 0 : sin(turn);
    const pose = POSE;
    pose.ux = ux;
    pose.uy = uy;
    let q = 1;
    for (; q <= pieces && lander.status === Status.flying; q++) {
      lander.x += lander.vx * hs;
      lander.y += lander.vy * hs;
      const pux = pose.ux;
      const puy = pose.uy;
      pose.ux = pux * cr - puy * sr;
      pose.uy = pux * sr + puy * cr;
      setPoseParts(pose, lander, tuning);
      for (let p = 0; p < planetCount; p++) {
        const i = planets[p];
        if ((nearMask & (1 << i)) === 0) continue;
        if (contactPlanet(lander, system, tuning, bodies, i, q, pieces, pose, events)) {
          contactBody = i;
          if (lander.status !== Status.flying) break;
        }
      }
    }
    // A landing has set the heading to the ground's normal. Otherwise the heading has turned
    // through the pieces the drift ran.
    if (lander.status !== Status.landed) {
      lander.heading = q > pieces ? heading + spin * h : heading + turn * (q - 1);
    }
  }
  // Kept within -PI..PI, so a lander that spins for a long time does not lose precision.
  if (lander.heading > PI) lander.heading -= TAU;
  else if (lander.heading < -PI) lander.heading += TAU;

  // 6. Stars. A star has no surface: inside its kill radius the lander is gone.
  if (lander.status === Status.flying) {
    const stars = system.stars;
    const starCount = stars.length;
    for (let s = 0; s < starCount; s++) {
      const i = stars[s];
      const body = list[i];
      const k = 4 * i;
      const dx = lander.x - bodies[k];
      const dy = lander.y - bodies[k + 1];
      if (dx * dx + dy * dy < body.killR * body.killR) {
        lander.status = body.kind === BodyKind.sun ? Status.sun : Status.blackhole;
        lander.body = i;
        lander.offX = dx;
        lander.offY = dy;
        lander.flags |= Flag.impact;
        if (events !== null) {
          const event = nextEvent(events, EventKind.wrecked);
          if (event !== null) {
            event.x = lander.x;
            event.y = lander.y;
            event.body = i;
            event.spin = lander.spin;
          }
        }
        break;
      }
    }
  }

  // 7. Wormhole gates, as Planet Golf's: a lander strictly inside a gate comes out of its partner
  // at the same offset turned through half a turn, with its velocity, heading and spin unchanged.
  // The cooldown counts down on every step the lander starts in flight.
  if (lander.warpTicks > 0) {
    lander.warpTicks -= 1;
  } else if (lander.status === Status.flying) {
    const gates = system.gates;
    const gateCount = gates.length;
    for (let g = 0; g < gateCount; g++) {
      const gate = gates[g];
      const dx = lander.x - gate.x;
      const dy = lander.y - gate.y;
      if (dx * dx + dy * dy < tuning.gateR2) {
        const exit = gates[gate.partner];
        const exitX = exit.x - dx;
        const exitY = exit.y - dy;
        if (events !== null) {
          const event = nextEvent(events, EventKind.warp);
          if (event !== null) {
            event.x = lander.x;
            event.y = lander.y;
            event.x2 = exitX;
            event.y2 = exitY;
            event.gate = g;
          }
        }
        lander.x = exitX;
        lander.y = exitY;
        lander.warpTicks = tuning.warpSteps;
        lander.flags |= Flag.warped;
        break;
      }
    }
  }

  // 8. Bookkeeping. Air ticks count the flying steps since the last contact.
  if (lander.status === Status.landed || contactBody >= 0) lander.airTicks = 0;
  else if (lander.status === Status.flying) lander.airTicks += 1;
}
