import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../src/core/config';
import { createEvents, nextEvent } from '../../src/core/events';
import { createJourney } from '../../src/core/journey';
import { createLander } from '../../src/core/lander';
import { DEG } from '../../src/core/maths';
import { EventKind, Fail, Status, Surface } from '../../src/core/types';
import type { EventBuffer, Lander } from '../../src/core/types';
import { createWorld, placeOnPad } from '../../src/core/world';
import { createSession, sessionRespawn, sessionTick } from '../../src/game/session';
import { compileFile, HOME_FILE } from '../core/helpers';

/*
 * The session (docs/02, The session) from synthetic events and statuses: landed, flying and
 * wrecked, a wreck's reason and its broken limit, the countdown to the respawn, R at once, and a
 * wreck whose event was dropped.
 */

const system = compileFile(HOME_FILE);
const tuning = DEFAULT_TUNING;

function setup(): {
  world: ReturnType<typeof createWorld>;
  lander: Lander;
  journey: ReturnType<typeof createJourney>;
  events: EventBuffer;
} {
  const world = createWorld(system, tuning);
  const lander = createLander();
  placeOnPad(lander, world, 0);
  return { world, lander, journey: createJourney(), events: createEvents() };
}

describe('the session', () => {
  it('starts landed on the home pad', () => {
    const { lander } = setup();
    const s = createSession(lander);
    expect(s.state).toBe('landed');
    expect(lander.pad).toBe(0);
  });

  it('goes flying on a lift-off and landed on a landing, with its grade', () => {
    const { world, lander, journey, events } = setup();
    const s = createSession(lander);
    lander.status = Status.flying;
    nextEvent(events, EventKind.liftoff);
    sessionTick(s, lander, journey, world, events);
    expect(s.state).toBe('flying');
    expect(s.liftoffNow).toBe(true);
    expect(s.liftoffs).toBe(1);

    events.count = 0;
    sessionTick(s, lander, journey, world, events);
    expect(s.liftoffNow).toBe(false);

    lander.status = Status.landed;
    const e = nextEvent(events, EventKind.landed)!;
    e.surface = Surface.pad;
    e.pad = 1;
    e.perfect = true;
    sessionTick(s, lander, journey, world, events);
    expect(s.state).toBe('landed');
    expect(s.landedNow).toBe(true);
    expect(s.landing).toEqual({ surface: Surface.pad, pad: 1, perfect: true });
  });

  it.each([
    [Fail.tooFast, 41, 28, 41],
    [Fail.sideways, 30, 16, 30],
    [Fail.tilted, 20 * DEG, 14 * DEG, 20 * DEG],
    [Fail.spinning, -120 * DEG, 90 * DEG, 120 * DEG],
    [Fail.steep, 25 * DEG, 20 * DEG, 25 * DEG],
  ])(
    'keeps a wreck by limit %i with the measure and the limit it broke',
    (fail, measure, limit, value) => {
      const { world, lander, journey, events } = setup();
      const s = createSession(lander);
      lander.status = Status.crashed;
      const e = nextEvent(events, EventKind.wrecked)!;
      e.fail = fail;
      e.surface = Surface.pad;
      e.vn = fail === Fail.tooFast ? measure : 1;
      e.vt = fail === Fail.sideways ? measure : 0;
      e.tilt = fail === Fail.tilted ? measure : 0;
      e.spin = fail === Fail.spinning ? measure : 0;
      e.slope = fail === Fail.steep ? measure : 0;
      sessionTick(s, lander, journey, world, events);
      expect(s.state).toBe('wrecked');
      expect(s.wreckedNow).toBe(true);
      expect(s.wreck.fail).toBe(fail);
      expect(s.wreck.value).toBeCloseTo(value, 12);
      expect(s.wreck.limit).toBeCloseTo(limit, 12);
      expect(s.respawnLeft).toBe(tuning.respawnTicks);
    },
  );

  it('counts the wreck down and respawns on the checkpoint after respawnTicks', () => {
    const { world, lander, journey, events } = setup();
    const s = createSession(lander);
    lander.status = Status.water;
    lander.x += 300;
    nextEvent(events, EventKind.wrecked);
    sessionTick(s, lander, journey, world, events);
    expect(s.wreck.status).toBe(Status.water);
    events.count = 0;
    for (let i = 1; i < tuning.respawnTicks; i += 1) {
      sessionTick(s, lander, journey, world, events);
      expect(s.state).toBe('wrecked');
      expect(s.wreckTicks).toBe(i);
    }
    sessionTick(s, lander, journey, world, events);
    expect(s.state).toBe('landed');
    expect(s.respawnedNow).toBe(true);
    expect(s.respawns).toBe(1);
    expect(lander.status).toBe(Status.landed);
    expect(lander.pad).toBe(journey.checkpoint);
    expect(lander.fuel).toBe(tuning.fuelUnits);
    sessionTick(s, lander, journey, world, events);
    expect(s.respawnedNow).toBe(false);
  });

  it('keeps the status as the reason when the wreck event was dropped', () => {
    const { world, lander, journey, events } = setup();
    const s = createSession(lander);
    lander.status = Status.crashed;
    sessionTick(s, lander, journey, world, events);
    expect(s.state).toBe('wrecked');
    expect(s.wreck.fail).toBe(Fail.none);
    expect(s.wreck.value).toBe(0);
  });

  it('respawns at once on R, from flight', () => {
    const { world, lander, journey } = setup();
    const s = createSession(lander);
    lander.status = Status.flying;
    lander.y -= 200;
    s.state = 'flying';
    sessionRespawn(s, lander, journey, world);
    expect(s.state).toBe('landed');
    expect(s.respawnedNow).toBe(true);
    expect(lander.pad).toBe(0);
  });
});
