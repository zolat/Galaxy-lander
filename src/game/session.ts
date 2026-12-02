/**
 * The session (docs/02, The session): the lander's state as the game sees it, `landed`, `flying`
 * or `wrecked`, kept from the step's events and the lander's status. A wreck keeps its reason for
 * the HUD and counts down `tuning.respawnTicks` before it puts the lander back on the checkpoint
 * pad. R does that at once. Pure: it reads the world and writes nothing in it but the respawn.
 */
import type { Tuning } from '../core/config';
import { respawn } from '../core/journey';
import type { Journey } from '../core/journey';
import { EventKind, Fail, isWrecked, Status, Surface } from '../core/types';
import type { EventBuffer, FailId, Lander, SimEvent, StatusId, SurfaceId } from '../core/types';
import type { World } from '../core/world';

export type SessionState = 'landed' | 'flying' | 'wrecked';

/** Why the last wreck happened, with its measures, for the toast. */
export interface WreckReason {
  /** The wreck's status: crashed, water, lava, sun or blackhole. */
  status: StatusId;
  /** The landing limit broken first, `Fail.none` for a liquid or a star. */
  fail: FailId;
  surface: SurfaceId;
  /** The touchdown's measures (docs/03): u/s, u/s, radians, rad/s, radians. */
  vn: number;
  vt: number;
  tilt: number;
  spin: number;
  slope: number;
  /** The broken measure, unsigned, in its own unit, and the limit it broke. 0 and 0 for none. */
  value: number;
  limit: number;
  /** Where it happened, u. */
  x: number;
  y: number;
}

/** The last landing, for the toast. */
export interface LandingInfo {
  surface: SurfaceId;
  /** The pad landed on, or -1 for open ground. */
  pad: number;
  perfect: boolean;
}

export interface Session {
  state: SessionState;
  /** Ticks left before the respawn, while wrecked. */
  respawnLeft: number;
  /** Ticks since the wreck, while wrecked. */
  wreckTicks: number;
  readonly wreck: WreckReason;
  readonly landing: LandingInfo;
  /** Counts, which serve the HUD as serials: each moves on the tick its thing happens. */
  wrecks: number;
  landings: number;
  liftoffs: number;
  respawns: number;
  /** This tick's edges, cleared at the start of each sessionTick. */
  landedNow: boolean;
  wreckedNow: boolean;
  liftoffNow: boolean;
  respawnedNow: boolean;
}

function stateOf(status: StatusId): SessionState {
  if (isWrecked(status)) return 'wrecked';
  return status === Status.landed ? 'landed' : 'flying';
}

/** A session for a lander as it stands now (normally landed on the home pad). */
export function createSession(lander: Lander): Session {
  return {
    state: stateOf(lander.status),
    respawnLeft: 0,
    wreckTicks: 0,
    wreck: {
      status: Status.crashed,
      fail: Fail.none,
      surface: Surface.rock,
      vn: 0,
      vt: 0,
      tilt: 0,
      spin: 0,
      slope: 0,
      value: 0,
      limit: 0,
      x: 0,
      y: 0,
    },
    landing: { surface: Surface.pad, pad: -1, perfect: false },
    wrecks: 0,
    landings: 0,
    liftoffs: 0,
    respawns: 0,
    landedNow: false,
    wreckedNow: false,
    liftoffNow: false,
    respawnedNow: false,
  };
}

/** The broken measure and its limit, by the limit that failed first (docs/03, The judgement). */
function brokenLimit(r: WreckReason, tuning: Tuning): void {
  const s = r.surface;
  switch (r.fail) {
    case Fail.tooFast:
      r.value = Math.abs(r.vn);
      r.limit = tuning.landVn[s];
      return;
    case Fail.sideways:
      r.value = Math.abs(r.vt);
      r.limit = tuning.landVt[s];
      return;
    case Fail.tilted:
      r.value = Math.abs(r.tilt);
      r.limit = tuning.landTilt[s];
      return;
    case Fail.spinning:
      r.value = Math.abs(r.spin);
      r.limit = tuning.landSpin[s];
      return;
    case Fail.steep:
      r.value = Math.abs(r.slope);
      r.limit = tuning.maxSlope;
      return;
    case Fail.hull:
      r.value = Math.abs(r.vn);
      r.limit = 0;
      return;
    default:
      r.value = 0;
      r.limit = 0;
  }
}

function startWreck(s: Session, lander: Lander, tuning: Tuning, e: SimEvent | null): void {
  const r = s.wreck;
  r.status = lander.status;
  r.x = lander.x;
  r.y = lander.y;
  if (e !== null) {
    r.fail = e.fail;
    r.surface = e.surface;
    r.vn = e.vn;
    r.vt = e.vt;
    r.tilt = e.tilt;
    r.spin = e.spin;
    r.slope = e.slope;
  } else {
    // The event was dropped (a full buffer): the reason is the status alone.
    r.fail = Fail.none;
    r.surface = lander.surface;
    r.vn = 0;
    r.vt = 0;
    r.tilt = 0;
    r.spin = 0;
    r.slope = 0;
  }
  brokenLimit(r, tuning);
  s.state = 'wrecked';
  s.respawnLeft = tuning.respawnTicks;
  s.wreckTicks = 0;
  s.wrecks += 1;
  s.wreckedNow = true;
}

/** Back on the checkpoint pad now: landed, a full tank. Clears the wreck's countdown. */
export function sessionRespawn(s: Session, lander: Lander, journey: Journey, world: World): void {
  respawn(lander, journey, world);
  s.state = stateOf(lander.status);
  s.respawnLeft = 0;
  s.wreckTicks = 0;
  s.respawns += 1;
  s.respawnedNow = true;
}

/**
 * After a tick of `advance`: reads the tick's events and the lander's status, and runs the wreck's
 * countdown, respawning when it ends. The edges say what changed this tick.
 */
export function sessionTick(
  s: Session,
  lander: Lander,
  journey: Journey,
  world: World,
  events: EventBuffer,
): void {
  s.landedNow = false;
  s.wreckedNow = false;
  s.liftoffNow = false;
  s.respawnedNow = false;
  const tuning = world.tuning;

  if (s.state === 'wrecked') {
    s.wreckTicks += 1;
    s.respawnLeft -= 1;
    if (s.respawnLeft <= 0) sessionRespawn(s, lander, journey, world);
    return;
  }

  let wreckEvent: SimEvent | null = null;
  for (let i = 0; i < events.count; i += 1) {
    const e = events.items[i];
    if (e.kind === EventKind.liftoff) {
      s.liftoffs += 1;
      s.liftoffNow = true;
    } else if (e.kind === EventKind.landed) {
      s.landing.surface = e.surface;
      s.landing.pad = e.pad;
      s.landing.perfect = e.perfect;
      s.landings += 1;
      s.landedNow = true;
    } else if (e.kind === EventKind.wrecked) {
      wreckEvent = e;
    }
  }
  if (isWrecked(lander.status)) {
    startWreck(s, lander, tuning, wreckEvent);
    return;
  }
  s.state = stateOf(lander.status);
}
