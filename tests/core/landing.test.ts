import { describe, expect, it } from 'vitest';
import { CONFIG, DEFAULT_DEV, DEFAULT_TUNING, resolveTuning } from '../../src/core/config';
import type { Tuning } from '../../src/core/config';
import { INPUT_NONE, packInput } from '../../src/core/lander';
import { createDescent, readDescent } from '../../src/core/readout';
import { compileSystem } from '../../src/core/system';
import { EventKind, Fail, Status, Surface, SURFACE_KEYS } from '../../src/core/types';
import type { FailId, Lander, SimEvent, SurfaceId, System } from '../../src/core/types';
import { createWorld } from '../../src/core/world';
import type { World } from '../../src/core/world';
import { onePlanetDoc, railDoc } from './helpers';
import { compass, dropLander, fly, rad } from '../helpers/lander';
import type { Drop } from '../helpers/lander';

/*
 * The landing rule (docs/03, "The judgement"). Most arrivals are flown at a massless planet, so a
 * lander keeps the speed it was given until it touches and each measure is the one asked for.
 */

/** Where each solid surface is on SURFACES, compass degrees, at the middle of its zone. */
const AT: Readonly<Record<'pad' | 'rock' | 'dust' | 'ice' | 'rubber', number>> = {
  pad: 270,
  rock: 320,
  dust: 0,
  ice: 45,
  rubber: 135,
};

/** A massless round planet of R 200 with every surface on it. Its pads are at 270 and 90. */
const SURFACES: System = compileSystem(
  onePlanetDoc({
    R: 200,
    g: 0,
    zones: [
      { from: 345, to: 15, type: 'dust' },
      { from: 30, to: 60, type: 'ice' },
      { from: 120, to: 150, type: 'rubber' },
      { from: 160, to: 190, type: 'water' },
      { from: 200, to: 230, type: 'lava' },
    ],
  }),
);

/** The first touch: a landing, a wreck or a bounce. */
interface Touch {
  readonly event: SimEvent;
  readonly lander: Lander;
  readonly world: World;
}

function touch(
  system: System,
  drop: Drop,
  tuning: Tuning = DEFAULT_TUNING,
  input: number = INPUT_NONE,
): Touch {
  const world = createWorld(system, tuning);
  const lander = dropLander(world, 0, drop);
  const flown = fly(world, lander, input, 600, (l) => l.status !== Status.flying || l.flags !== 0);
  const event = flown.events.find(
    (e) =>
      e.kind === EventKind.landed || e.kind === EventKind.wrecked || e.kind === EventKind.bounce,
  );
  if (event === undefined) throw new Error(`no touch: ${JSON.stringify(lander)}`);
  return { event, lander, world };
}

type Limit = 'vn' | 'vt' | 'tilt' | 'spin';
const LIMIT_FAIL: Readonly<Record<Limit, FailId>> = {
  vn: Fail.tooFast,
  vt: Fail.sideways,
  tilt: Fail.tilted,
  spin: Fail.spinning,
};

/** The limit of `surface` for a measure, in the event's units. */
function limitOf(tuning: Tuning, surface: SurfaceId, limit: Limit): number {
  if (limit === 'vn') return tuning.landVn[surface];
  if (limit === 'vt') return tuning.landVt[surface];
  if (limit === 'tilt') return tuning.landTilt[surface];
  return tuning.landSpin[surface];
}

/**
 * An arrival at the middle of `surface` with one measure at `share` of its limit and every other
 * well inside: speed into the ground 0.4 of its limit, nothing along it, no tilt, no spin. A spin
 * is held by the turn input, with the turn rate set by the dev multiplier so that a full turn is
 * that spin, and the lander starts turned back by the angle it will turn before it touches.
 *
 * A tilt is measured against the ground line, not the local vertical at the centre. On round
 * open ground a leaning lander's feet sit `footY * sin(tilt)` to one side of its centre, so the
 * ground line's normal is turned from the centre's vertical by about that over the radius (half a
 * degree here at the limit). So a tilted arrival is aimed by its ground line: a first arrival
 * finds the normal, and the heading is set `value` from it, three times over, since the normal
 * moves a little with the feet.
 */
function arrival(surface: keyof typeof AT, limit: Limit, share: number): Touch {
  const id = Surface[surface];
  const value = share * limitOf(DEFAULT_TUNING, id, limit);
  const vn = limit === 'vn' ? value : 0.4 * DEFAULT_TUNING.landVn[id];
  const gap = 0.3;
  const angle = compass(AT[surface]);
  const drop: Drop = {
    angle,
    vn,
    vt: limit === 'vt' ? value : 0,
    tilt: limit === 'tilt' ? value : limit === 'spin' ? (-value * gap) / vn : 0,
    spin: limit === 'spin' ? value : 0,
    gap,
  };
  if (limit === 'tilt') {
    let aimed = drop;
    for (let pass = 0; pass < 3; pass++) {
      const { nx, ny } = touch(SURFACES, aimed).event;
      aimed = { ...drop, tilt: Math.atan2(ny, nx) + value - angle };
    }
    return touch(SURFACES, aimed);
  }
  if (limit !== 'spin') return touch(SURFACES, drop);
  const tuning = resolveTuning(CONFIG, { ...DEFAULT_DEV, turn: value / DEFAULT_TUNING.turnRate });
  return touch(SURFACES, drop, tuning, packInput(8, 0));
}

describe('the landing limits', () => {
  const solid = ['pad', 'rock', 'dust', 'ice', 'rubber'] as const;
  const cases = solid.flatMap((surface) =>
    (['vn', 'vt', 'tilt', 'spin'] as const).map((limit) => [surface, limit] as const),
  );

  it.each(cases)('on %s, %s just inside lands and just outside wrecks', (surface, limit) => {
    const id = Surface[surface];
    const bound = limitOf(DEFAULT_TUNING, id, limit);
    const measure = (event: SimEvent): number =>
      limit === 'vn' ? event.vn : Math.abs(event[limit]);

    if (surface === 'rubber' && limit === 'vn') {
      // Rubber judges only an arrival too slow to bounce, so its limit on speed into the ground
      // is never reached: just under the bounce lands, and anything faster bounces.
      const slow = DEFAULT_TUNING.rubberMin / DEFAULT_TUNING.rubberBounce;
      expect(slow).toBeLessThan(bound);
      const under = touch(SURFACES, { angle: compass(AT.rubber), vn: 0.97 * slow, gap: 0.3 });
      expect(under.event.kind).toBe(EventKind.landed);
      const over = touch(SURFACES, { angle: compass(AT.rubber), vn: 1.03 * bound, gap: 0.3 });
      expect(over.event.kind).toBe(EventKind.bounce);
      return;
    }

    const inside = arrival(surface, limit, 0.97);
    expect(inside.event.surface).toBe(id);
    expect(measure(inside.event)).toBeLessThan(bound);
    expect(measure(inside.event)).toBeGreaterThan(0.9 * bound);
    expect(inside.event.kind).toBe(EventKind.landed);
    expect(inside.lander.status).toBe(Status.landed);

    const outside = arrival(surface, limit, 1.03);
    expect(outside.event.surface).toBe(id);
    expect(measure(outside.event)).toBeGreaterThan(bound);
    expect(outside.event.kind).toBe(EventKind.wrecked);
    expect(outside.event.fail).toBe(LIMIT_FAIL[limit]);
    expect(outside.lander.status).toBe(Status.crashed);
  });

  /**
   * The slope: a massless planet with a hill in the middle of each surface, flown at spots down
   * its flank. A probe finds the ground line's normal at each spot, a second arrival comes in
   * along it, upright to it, and reads the slope there. One spot just under the limit and one
   * just over are then judged.
   */
  const HILLS: System = compileSystem(
    onePlanetDoc({
      R: 200,
      g: 0,
      zones: [
        { from: 335, to: 25, type: 'dust' },
        { from: 25, to: 75, type: 'ice' },
        { from: 105, to: 165, type: 'rubber' },
      ],
      features: [
        { at: 310, w: 4, h: 12 },
        { at: 0, w: 4, h: 12 },
        { at: 50, w: 4, h: 12 },
        { at: 135, w: 4, h: 12 },
      ],
    }),
  );
  const HILL_AT: Readonly<Record<'rock' | 'dust' | 'ice' | 'rubber', number>> = {
    rock: 310,
    dust: 0,
    ice: 50,
    rubber: 135,
  };

  /**
   * An arrival at `angle` along the ground line's normal there, upright to it. The normal depends
   * a little on where the feet are, so the arrival is aligned to the last one's normal three
   * times over.
   */
  function alongNormal(angle: number): Touch {
    const vn = 6;
    let arrived = touch(HILLS, { angle, vn, gap: 0.3 });
    for (let pass = 0; pass < 3; pass++) {
      const { nx, ny } = arrived.event;
      const world = createWorld(HILLS, DEFAULT_TUNING);
      const lander = dropLander(world, 0, {
        angle,
        vn,
        gap: 0.3,
        tilt: Math.atan2(ny, nx) - angle,
      });
      lander.vx = -vn * nx;
      lander.vy = -vn * ny;
      const flown = fly(world, lander, INPUT_NONE, 600, (l) => l.status !== Status.flying);
      const event = flown.events.find((e) => e.kind !== EventKind.liftoff);
      if (event === undefined) throw new Error('no touch');
      arrived = { event, lander, world };
    }
    return arrived;
  }

  it.each(['rock', 'dust', 'ice', 'rubber'] as const)(
    'on %s, a slope just inside lands and just outside wrecks',
    (surface) => {
      const limit = DEFAULT_TUNING.maxSlope;
      let inside: Touch | null = null;
      let outside: Touch | null = null;
      for (let d = 0.5; d <= 6 && (inside === null || outside === null); d += 0.05) {
        const arrived = alongNormal(compass(HILL_AT[surface] + d));
        const slope = arrived.event.slope;
        if (inside === null && slope < limit && slope > limit - rad(1.5)) inside = arrived;
        if (outside === null && slope > limit && slope < limit + rad(1.5)) outside = arrived;
      }
      if (inside === null || outside === null) throw new Error('no spot near the slope limit');
      for (const arrived of [inside, outside]) {
        expect(arrived.event.surface).toBe(Surface[surface]);
        expect(Math.abs(arrived.event.tilt)).toBeLessThan(rad(2));
        expect(Math.abs(arrived.event.vt)).toBeLessThan(1);
      }
      expect(inside.event.kind).toBe(EventKind.landed);
      expect(outside.event.kind).toBe(EventKind.wrecked);
      expect(outside.event.fail).toBe(Fail.steep);
    },
  );

  it('reads no slope on a pad, which is level', () => {
    const arrived = touch(SURFACES, { angle: compass(AT.pad) + 0.04, vn: 5, gap: 0.3 });
    expect(arrived.event.kind).toBe(EventKind.landed);
    expect(arrived.event.slope).toBe(0);
  });

  it('measures a lean on a pad against the local vertical, and off one against the feet', () => {
    // On a pad the ground's normal is the local vertical at the centre, exactly.
    const pad = touch(SURFACES, { angle: compass(AT.pad), vn: 5, tilt: rad(10), gap: 0.3 });
    expect(pad.event.tilt).toBeCloseTo(rad(10), 9);
    // Off a pad it is the ground line's: the feet sit footY * sin(tilt) to the side of the
    // centre, so on this round planet the lean reads more by about that over the feet's radius.
    const rock = touch(SURFACES, { angle: compass(AT.rock), vn: 5, tilt: rad(10), gap: 0.3 });
    const feet = 200 + DEFAULT_TUNING.footR;
    const shift = Math.atan2(DEFAULT_TUNING.footY * Math.sin(rad(10)), feet);
    expect(rock.event.tilt - rad(10)).toBeGreaterThan(0.8 * shift);
    expect(rock.event.tilt - rad(10)).toBeLessThan(1.2 * shift);
  });

  it('judges each limit by the row of the surface the closing foot met', () => {
    // 20 u/s into the ground: inside rock's 22, so only the row decides. Ice forgives no
    // sideways speed: 6 u/s along it breaks ice's 4 and not rock's 12.
    const rock = touch(SURFACES, { angle: compass(AT.rock), vn: 10, vt: 6, gap: 0.3 });
    const ice = touch(SURFACES, { angle: compass(AT.ice), vn: 10, vt: 6, gap: 0.3 });
    expect(rock.event.kind).toBe(EventKind.landed);
    expect(ice.event.fail).toBe(Fail.sideways);
    // Dust forgives a hard arrival.
    const dust = touch(SURFACES, { angle: compass(AT.dust), vn: 30, gap: 0.3 });
    expect(dust.event.kind).toBe(EventKind.landed);
    expect(touch(SURFACES, { angle: compass(AT.rock), vn: 30, gap: 0.3 }).event.fail).toBe(
      Fail.tooFast,
    );
  });

  it('breaks the limits in the rule order, and names the first', () => {
    // Too fast, too sideways and too tilted at once: speed into the ground is named.
    const all = touch(SURFACES, { angle: compass(AT.rock), vn: 40, vt: 20, tilt: rad(20) });
    expect(all.event.fail).toBe(Fail.tooFast);
    const two = touch(SURFACES, { angle: compass(AT.rock), vn: 10, vt: 20, tilt: rad(20) });
    expect(two.event.fail).toBe(Fail.sideways);
  });

  it('scales the limits on speed and tilt by the dev multiplier, not spin or slope', () => {
    const tuning = resolveTuning(CONFIG, { ...DEFAULT_DEV, limits: 2 });
    for (const id of [Surface.pad, Surface.rock, Surface.dust, Surface.ice, Surface.rubber]) {
      expect(tuning.landVn[id]).toBe(2 * DEFAULT_TUNING.landVn[id]);
      expect(tuning.landVt[id]).toBe(2 * DEFAULT_TUNING.landVt[id]);
      expect(tuning.landTilt[id]).toBeCloseTo(2 * DEFAULT_TUNING.landTilt[id], 15);
      expect(tuning.landSpin[id]).toBe(DEFAULT_TUNING.landSpin[id]);
    }
    expect(tuning.maxSlope).toBe(DEFAULT_TUNING.maxSlope);
    const hard = { angle: compass(AT.rock), vn: 30, gap: 0.3 };
    expect(touch(SURFACES, hard).event.fail).toBe(Fail.tooFast);
    expect(touch(SURFACES, hard, tuning).event.kind).toBe(EventKind.landed);
  });
});

describe('a good landing', () => {
  it('reads a tilt of exactly 0 for an upright landing on a pad of a small moon', () => {
    const moon = compileSystem(onePlanetDoc({ R: 24, g: 40 }));
    for (const angle of [compass(270), compass(90), compass(270) + 0.1, compass(90) - 0.07]) {
      const world = createWorld(moon, DEFAULT_TUNING);
      const lander = dropLander(world, 0, { angle, vn: 0, gap: 4 });
      const flown = fly(world, lander, INPUT_NONE, 600, (l) => l.status !== Status.flying);
      const event = flown.events[0];
      expect(event.kind).toBe(EventKind.landed);
      expect(event.surface).toBe(Surface.pad);
      expect(Math.abs(event.tilt)).toBeLessThan(1e-12);
      expect(event.slope).toBe(0);
      expect(lander.status).toBe(Status.landed);
      // The landed lander stands on the local vertical, and the readout says so.
      const readout = createDescent();
      readDescent(world, lander, readout);
      expect(Math.abs(readout.tilt)).toBeLessThan(1e-12);
      expect(Math.abs(readout.height)).toBeLessThan(1e-9);
    }
  });

  it('sets the lander down on the body: its velocity, upright to the ground, no spin, both feet down', () => {
    const arrived = touch(SURFACES, {
      angle: compass(AT.rock),
      vn: 8,
      vt: 3,
      tilt: rad(6),
      spin: 0,
      gap: 0.3,
    });
    const { lander, event, world } = arrived;
    expect(event.kind).toBe(EventKind.landed);
    expect(lander.status).toBe(Status.landed);
    expect(lander.vx).toBe(0);
    expect(lander.vy).toBe(0);
    expect(lander.spin).toBe(0);
    expect(lander.heading).toBeCloseTo(Math.atan2(event.ny, event.nx), 15);
    expect(lander.pad).toBe(-1);
    expect(event.pad).toBe(-1);
    expect(lander.x).toBe(world.bodies[0] + lander.offX);
    // Both feet within the skin of the ground.
    const readout = createDescent();
    readDescent(world, lander, readout);
    expect(Math.abs(readout.height)).toBeLessThan(DEFAULT_TUNING.skin);
  });

  it('names the pad when both feet are on its flat, and grades the landing', () => {
    const soft = touch(SURFACES, { angle: compass(AT.pad), vn: 4, gap: 0.3 });
    expect(soft.event.pad).toBe(0);
    expect(soft.lander.pad).toBe(0);
    expect(soft.event.perfect).toBe(true);
    const firm = touch(SURFACES, { angle: compass(AT.pad), vn: 20, gap: 0.3 });
    expect(firm.event.kind).toBe(EventKind.landed);
    expect(firm.event.perfect).toBe(false);
  });

  it('lands on a moving moon and then rides it bit for bit', () => {
    const system = compileSystem(railDoc({ g: 60 }));
    const world = createWorld(system, DEFAULT_TUNING);
    const moon = 1;
    const lander = dropLander(world, moon, { angle: compass(270), vn: 6, gap: 1 });
    const flown = fly(world, lander, INPUT_NONE, 600, (l) => l.status !== Status.flying);
    expect(flown.events.map((e) => e.kind)).toEqual([EventKind.landed]);
    expect(lander.pad).toBe(0);
    const k = 4 * moon;
    for (let t = 0; t < 1200; t++) {
      fly(world, lander, INPUT_NONE, 1);
      expect(lander.x).toBe(world.bodies[k] + lander.offX);
      expect(lander.y).toBe(world.bodies[k + 1] + lander.offY);
    }
  });
});

describe('the other touches', () => {
  it('crashes a lander whose hull strikes the ground', () => {
    const upsideDown = touch(SURFACES, { angle: compass(AT.rock), vn: 3, tilt: Math.PI });
    expect(upsideDown.event.kind).toBe(EventKind.wrecked);
    expect(upsideDown.event.fail).toBe(Fail.hull);
    expect(upsideDown.lander.status).toBe(Status.crashed);
  });

  it('crashes a lander that touches down too tilted on its side, by the tilt', () => {
    const side = touch(SURFACES, { angle: compass(AT.rock), vn: 3, tilt: rad(60) });
    expect(side.event.fail).toBe(Fail.tilted);
  });

  it.each([
    ['water', 175, Status.water],
    ['lava', 215, Status.lava],
  ] as const)('loses a lander to %s', (name, at, status) => {
    const sunk = touch(SURFACES, { angle: compass(at), vn: 5, gap: 2 });
    expect(sunk.lander.status).toBe(status);
    expect(sunk.event.kind).toBe(EventKind.wrecked);
    expect(SURFACE_KEYS[sunk.event.surface]).toBe(name);
  });

  it('records a wreck on its body, for drawing on a moving one', () => {
    const crashed = touch(SURFACES, { angle: compass(AT.rock), vn: 40 });
    expect(crashed.lander.body).toBe(0);
    expect(crashed.lander.x).toBe(crashed.world.bodies[0] + crashed.lander.offX);
  });
});

describe('rubber', () => {
  it('bounces a lander that closes fast, and stops it by its stopping rule', () => {
    const tuning = DEFAULT_TUNING;
    const system = compileSystem(onePlanetDoc({ R: 200, g: 72, base: 'rubber' }));
    const world = createWorld(system, tuning);
    const lander = dropLander(world, 0, { angle: compass(0), vn: 0, gap: 30 });
    const bounces: SimEvent[] = [];
    let landed: SimEvent | null = null;
    for (let t = 0; t < 120 * 60 && lander.status === Status.flying; t++) {
      const flown = fly(world, lander, INPUT_NONE, 1);
      for (const event of flown.events) {
        if (event.kind === EventKind.landed) landed = event;
        if (event.kind !== EventKind.bounce) continue;
        bounces.push(event);
        // The speed into the ground comes back turned round, times the bounce.
        const out = lander.vx * event.nx + lander.vy * event.ny;
        expect(out).toBeCloseTo(event.vn * tuning.rubberBounce, 9);
      }
    }
    expect(bounces.length).toBeGreaterThan(5);
    // Each arrival is slower than the one before by about the bounce's share. Contact begins
    // within the skin, a hair above the ground, so a slow arrival can differ by a few hundredths.
    for (let i = 1; i < bounces.length; i++) {
      const share = bounces[i].vn / bounces[i - 1].vn;
      expect(share).toBeGreaterThan(0.75);
      expect(share).toBeLessThan(0.97);
    }
    if (landed === null) throw new Error('it never stopped');
    expect(landed.surface).toBe(Surface.rubber);
    expect(landed.vn * tuning.rubberBounce).toBeLessThan(tuning.rubberMin);
    expect(lander.status).toBe(Status.landed);
    // Upright where it came to rest: each bounce off a segment of the round outline sends it a
    // little along the ground.
    expect(Math.abs(lander.heading - Math.atan2(lander.y, lander.x))).toBeLessThan(rad(0.5));
    expect(lander.recoveries).toBe(0);
  });

  it('bounces the hull as it does the feet, and crashes it below the stopping speed', () => {
    const fast = touch(SURFACES, { angle: compass(AT.rubber), vn: 20, tilt: Math.PI });
    expect(fast.event.kind).toBe(EventKind.bounce);
    expect(fast.event.vn).toBeCloseTo(20, 0);
    // Turned round, times the bounce, against the touched normal.
    const out = fast.lander.vx * fast.event.nx + fast.lander.vy * fast.event.ny;
    expect(out).toBeCloseTo(fast.event.vn * DEFAULT_TUNING.rubberBounce, 9);
    const slow = touch(SURFACES, { angle: compass(AT.rubber), vn: 5, tilt: Math.PI });
    expect(slow.event.fail).toBe(Fail.hull);
  });

  it('caps the rebound', () => {
    const tuning = DEFAULT_TUNING;
    const fast = touch(SURFACES, { angle: compass(AT.rubber), vn: 600, gap: 0.3 });
    expect(fast.event.kind).toBe(EventKind.bounce);
    const out = fast.lander.vx * fast.event.nx + fast.lander.vy * fast.event.ny;
    expect(out).toBeCloseTo(tuning.maxRebound, 9);
  });
});
