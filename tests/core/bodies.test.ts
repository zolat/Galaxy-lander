import { describe, expect, it } from 'vitest';
import { bodiesAt, createBodies } from '../../src/core/bodies';
import { CONFIG, DEFAULT_TUNING, deriveConfig, resolveTuning } from '../../src/core/config';
import type { Tuning } from '../../src/core/config';
import { TAU } from '../../src/core/maths';
import { compileSystem } from '../../src/core/system';
import { BodyKind } from '../../src/core/types';
import type { System } from '../../src/core/types';
import {
  compileFile,
  nestedMoonsDoc,
  onePlanetDoc,
  parsed,
  railDoc,
  readSystemDoc,
  starDoc,
  SYSTEM_FILES,
} from './helpers';

/*
 * Bodies on rails (lifted from Planet Golf, whose test plan's Rails row ran them on its nine
 * holes): on the system files, on moons of moons and on a fast rail, and the layout and
 * conventions of the body state that the step is built on.
 *
 * Expected positions come from the documents by the definition of a compass angle, with plain
 * Math. The velocity checks use no formula for velocity at all: they difference positions.
 */

const h = DEFAULT_TUNING.h;

/** The state of every body at a tick, in a buffer of its own. */
const stateAt = (system: System, tick: number, tuning: Tuning = DEFAULT_TUNING): Float64Array => {
  const out = createBodies(system);
  bodiesAt(system, tuning, tick, out);
  return out;
};

/** A unit vector for a compass angle in degrees, by the definition: 0 is up, clockwise. */
const compassDir = (deg: number): { x: number; y: number } => ({
  x: Math.sin((deg * Math.PI) / 180),
  y: -Math.cos((deg * Math.PI) / 180),
});

/** Body `i` and the orbiting bodies above it, nearest first. Empty for a body that is fixed. */
const chainOf = (system: System, i: number): number[] => {
  const chain: number[] = [];
  for (let j = i; system.bodies[j].parent >= 0; j = system.bodies[j].parent) chain.push(j);
  return chain;
};

const movingBodies = (system: System): number[] =>
  system.bodies.flatMap((body, i) => (body.moves ? [i] : []));

/** Ticks in one lap of body `i`. Not always a whole number: see `repeatTicks`. */
const lapTicks = (system: System, i: number): number => TAU / Math.abs(system.bodies[i].omega) / h;

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/**
 * The first tick after 0 at which body `i` and every body above it have each made a whole number
 * of laps. A system period is a whole number of thousandths of a second and a tick is 1/120 s, so
 * one lap need not be whole ticks (44.001 s is 5,280.12), but 25 laps always are. A system can
 * therefore be retuned to any period the format allows without this file changing.
 */
const repeatTicks = (system: System, i: number): number =>
  chainOf(system, i).reduce((joint, j) => {
    const lap = lapTicks(system, j);
    let laps = 1;
    while (Math.abs(laps * lap - Math.round(laps * lap)) > 1e-6) {
      laps += 1;
      if (laps > 25) throw new Error('a period is not whole thousandths of a second');
    }
    const whole = Math.round(laps * lap);
    return (joint / gcd(joint, whole)) * whole;
  }, 1);

/** Ticks spread over the first two laps of the system's slowest body, each with a tick either side. */
const sampleTicks = (system: System): number[] => {
  const slowest = Math.max(...movingBodies(system).map((i) => lapTicks(system, i)));
  const ticks: number[] = [];
  for (let k = 1; k <= 2 * slowest; k += 37) ticks.push(k);
  return ticks;
};

/**
 * What the central difference of a circle's position is off by: `orbitR * |omega|^3 * h^2 / 6`,
 * the first term the difference leaves out. Summed over the chain of orbits above body `i`.
 */
const differenceError = (system: System, i: number): number =>
  chainOf(system, i).reduce((sum, j) => {
    const body = system.bodies[j];
    return sum + (body.orbitR * Math.abs(body.omega) ** 3 * h * h) / 6;
  }, 0);

const NESTED = 'moons of moons';
/** Planet Golf's fastest rail, Ember of its hole 7: 480 u at 38 s a lap. */
const FAST = 'a fast rail';
const railLevels: [name: string, system: System][] = [
  ...SYSTEM_FILES.map((file): [string, System] => [file, compileFile(file)]),
  [NESTED, compileSystem(nestedMoonsDoc())],
  [FAST, compileSystem(railDoc({ orbitR: 480, period: 38, phase: 30 }))],
];
const withMotion = railLevels.filter(([, system]) => system.moving);
const withoutMotion = railLevels.filter(([, system]) => !system.moving);

describe('createBodies', () => {
  it('makes a zeroed Float64Array with four numbers for each body', () => {
    for (const [, system] of railLevels) {
      const state = createBodies(system);
      expect(state).toBeInstanceOf(Float64Array);
      expect(state).toHaveLength(4 * system.bodies.length);
      expect(Array.from(state).every((value) => Object.is(value, 0))).toBe(true);
    }
  });

  it('makes a new buffer on every call', () => {
    const system = compileSystem(railDoc());
    const first = createBodies(system);
    first.fill(7);
    const second = createBodies(system);
    expect(second).not.toBe(first);
    expect(second.buffer).not.toBe(first.buffer);
    expect(Array.from(second)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });
});

describe('bodiesAt', () => {
  describe('layout and conventions', () => {
    it('writes a fixed body as its position and no velocity, whatever the tick', () => {
      const doc = starDoc({ kind: 'sun', R: 60, g: 400 });
      doc.bodies.push({
        id: 'maw',
        kind: 'blackhole',
        name: 'Maw',
        R: 36,
        g: 4600,
        x: -800,
        y: -500,
      });
      const system = compileSystem(parsed(doc));
      for (const tick of [0, 1, 5279, 1_000_000, -1, -5279]) {
        expect(Array.from(stateAt(system, tick))).toEqual([
          ...[0, 0, 0, 0],
          ...[6000, 0, 0, 0],
          ...[-800, -500, 0, 0],
        ]);
      }
    });

    it('writes an anchor like any other fixed body', () => {
      const system = compileSystem(railDoc());
      expect(Array.from(stateAt(system, 123).subarray(0, 4))).toEqual([0, 0, 0, 0]);
      const doc = railDoc();
      Object.assign(doc.bodies[0], { x: -40, y: 65 });
      const moved = compileSystem(parsed(doc));
      expect(Array.from(stateAt(moved, 123).subarray(0, 4))).toEqual([-40, 65, 0, 0]);
    });

    it('starts an orbiting body at its phase, a compass angle from its parent', () => {
      // Compass 300 is up and to the left: 400 u away at 60 degrees left of straight up.
      const state = stateAt(compileSystem(railDoc({ orbitR: 400, phase: 300 })), 0);
      expect(state[4]).toBeCloseTo(400 * compassDir(300).x, 9);
      expect(state[5]).toBeCloseTo(400 * compassDir(300).y, 9);
      expect(state[4]).toBeCloseTo(-346.41016151377545, 9);
      expect(state[5]).toBeCloseTo(-200, 9);

      // The four compass points, on the canvas: +x is right and +y is down.
      const at = (phase: number): number[] => {
        const s = stateAt(compileSystem(railDoc({ orbitR: 100, phase })), 0);
        return [Math.round(s[4] * 1e9) / 1e9 + 0, Math.round(s[5] * 1e9) / 1e9 + 0];
      };
      expect(at(0)).toEqual([0, -100]);
      expect(at(90)).toEqual([100, 0]);
      expect(at(180)).toEqual([0, 100]);
      expect(at(270)).toEqual([-100, 0]);
    });

    it('runs a positive period clockwise on screen and a negative one the other way', () => {
      // 44 s a lap is 5,280 ticks, so a quarter lap is 1,320.
      const forward = stateAt(
        compileSystem(railDoc({ orbitR: 400, period: 44, phase: 300 })),
        1320,
      );
      expect(forward[4]).toBeCloseTo(400 * compassDir(30).x, 9);
      expect(forward[5]).toBeCloseTo(400 * compassDir(30).y, 9);
      const back = stateAt(compileSystem(railDoc({ orbitR: 400, period: -44, phase: 300 })), 1320);
      expect(back[4]).toBeCloseTo(400 * compassDir(210).x, 9);
      expect(back[5]).toBeCloseTo(400 * compassDir(210).y, 9);
    });

    it('gives the velocity of the orbit: along it, at the circumference per period', () => {
      // From straight above its parent, a clockwise body is heading right.
      const speed = (TAU * 400) / 44;
      const forward = stateAt(compileSystem(railDoc({ orbitR: 400, period: 44, phase: 0 })), 0);
      expect(forward[6]).toBeCloseTo(speed, 9);
      expect(forward[7]).toBeCloseTo(0, 9);
      const back = stateAt(compileSystem(railDoc({ orbitR: 400, period: -44, phase: 0 })), 0);
      expect(back[6]).toBeCloseTo(-speed, 9);
      expect(back[7]).toBeCloseTo(0, 9);
      expect(speed).toBeCloseTo(57.12, 2);
    });

    it('places a moon of a moon from its own parent, and adds the velocities up', () => {
      const system = compileSystem(nestedMoonsDoc());
      const s = stateAt(system, 0);
      const hub = { x: 100, y: -50 };
      const moon = { x: hub.x + 400 * compassDir(300).x, y: hub.y + 400 * compassDir(300).y };
      const mini = { x: moon.x + 110 * compassDir(120).x, y: moon.y + 110 * compassDir(120).y };
      const speck = { x: mini.x + 45 * compassDir(200).x, y: mini.y + 45 * compassDir(200).y };
      [hub, moon, mini, speck].forEach((expected, i) => {
        expect(s[4 * i]).toBeCloseTo(expected.x, 9);
        expect(s[4 * i + 1]).toBeCloseTo(expected.y, 9);
      });

      // A body on a circle moves at right angles to its radius: clockwise for a positive
      // period, which on the canvas turns the outward direction (x, y) into (-y, x).
      const along = (deg: number, orbitR: number, period: number): { x: number; y: number } => ({
        x: (-compassDir(deg).y * orbitR * TAU) / period,
        y: (compassDir(deg).x * orbitR * TAU) / period,
      });
      const vMoon = along(300, 400, 44);
      const vMini = along(120, 110, -7.5);
      const vSpeck = along(200, 45, 2.4);
      expect([s[2], s[3]]).toEqual([0, 0]);
      expect(s[6]).toBeCloseTo(vMoon.x, 9);
      expect(s[7]).toBeCloseTo(vMoon.y, 9);
      expect(s[10]).toBeCloseTo(vMoon.x + vMini.x, 9);
      expect(s[11]).toBeCloseTo(vMoon.y + vMini.y, 9);
      expect(s[14]).toBeCloseTo(vMoon.x + vMini.x + vSpeck.x, 9);
      expect(s[15]).toBeCloseTo(vMoon.y + vMini.y + vSpeck.y, 9);
    });

    it('measures time in ticks of the tuning it is given', () => {
      // Half the step, twice the ticks: the same instant, so the same state to the last bit.
      const doc = nestedMoonsDoc();
      const config = deriveConfig(CONFIG, { sim: { h: h / 2 } });
      const fine = resolveTuning(config);
      expect(fine.h).toBe(1 / 240);
      const system = compileSystem(doc);
      const fineLevel = compileSystem(doc, config);
      for (const tick of [0, 1, 77, 5280, 31_337]) {
        expect(stateAt(fineLevel, 2 * tick, fine)).toEqual(stateAt(system, tick));
      }
      // And it does move: one tick of the default step is not one tick of the fine one.
      expect(stateAt(fineLevel, 77, fine)).not.toEqual(stateAt(system, 77));
    });

    it('reads tick 0 as the start of the system', () => {
      // The moon fixture's moon, from the numbers in its file, so the fixture can be retuned.
      const file = 'tests/fixtures/systems/fx-moon.json';
      const authored = readSystemDoc(file).bodies[1];
      if (authored.orbitR === undefined || authored.phase === undefined) {
        throw new Error('fx-moon has changed: its second body no longer orbits from a given phase');
      }
      const s = stateAt(compileFile(file), 0);
      expect(s[4]).toBeCloseTo(authored.orbitR * compassDir(authored.phase).x, 9);
      expect(s[5]).toBeCloseTo(authored.orbitR * compassDir(authored.phase).y, 9);
      expect(Math.hypot(s[4], s[5])).toBeGreaterThan(100);
    });

    it('carries a body round an anchor that is itself in orbit', () => {
      // The moon of the nested system swapped for an anchor on the same orbit: a pair of bodies
      // circling an empty point that circles the hub. What rides on it must not notice.
      const doc = nestedMoonsDoc();
      const moon = doc.bodies[1];
      doc.bodies[1] = {
        id: 'moon',
        kind: 'anchor',
        parent: moon.parent,
        orbitR: moon.orbitR,
        period: moon.period,
        phase: moon.phase,
      };
      // An anchor carries no pad, so the moon's pad moves to the hub.
      doc.pads[1].body = 'hub';
      const system = compileSystem(parsed(doc));
      expect(system.bodies[1]).toMatchObject({ kind: BodyKind.anchor, parent: 0, moves: true });
      const solid = compileSystem(nestedMoonsDoc());
      for (const tick of [0, 1, 4321, 79_199]) {
        expect(stateAt(system, tick)).toEqual(stateAt(solid, tick));
      }
      // And the anchor does move: it is not written as a fixed point.
      expect(stateAt(system, 4321)[4]).not.toBe(stateAt(system, 0)[4]);
    });
  });

  describe('as a function of the tick alone', () => {
    it('gives the same bits for a tick however it is reached', () => {
      for (const [, system] of withMotion) {
        const fresh = stateAt(system, 4321);
        const reused = createBodies(system);
        for (const tick of [0, 9999, 4320, 4322, 4321])
          bodiesAt(system, DEFAULT_TUNING, tick, reused);
        expect(reused).toEqual(fresh);
        // One tick at a time from 4,300 gets there too.
        for (let tick = 4300; tick <= 4321; tick++) bodiesAt(system, DEFAULT_TUNING, tick, reused);
        expect(reused).toEqual(fresh);
      }
    });

    it('overwrites every number of every body, whatever the buffer held', () => {
      for (const [, system] of railLevels) {
        const dirty = createBodies(system).fill(NaN);
        bodiesAt(system, DEFAULT_TUNING, 250, dirty);
        expect(dirty).toEqual(stateAt(system, 250));
        expect(Array.from(dirty).every(Number.isFinite)).toBe(true);
      }
    });

    it('leaves a system with nothing orbiting exactly where it is', () => {
      expect(withoutMotion.length).toBeGreaterThanOrEqual(2);
      for (const [, system] of withoutMotion) {
        const start = stateAt(system, 0);
        system.bodies.forEach((body, i) => {
          expect(Array.from(start.subarray(4 * i, 4 * i + 4))).toEqual([body.x, body.y, 0, 0]);
        });
        for (const tick of [1, 600, 123_456]) expect(stateAt(system, tick)).toEqual(start);
      }
    });

    it('does not write to the system', () => {
      // A compiled system is frozen, so a write would throw. Its typed arrays cannot be frozen,
      // but bodiesAt has no business with a terrain at all.
      const system = compileSystem(nestedMoonsDoc());
      const before = JSON.stringify(system);
      for (let tick = 0; tick < 500; tick++) stateAt(system, tick);
      expect(JSON.stringify(system)).toBe(before);
    });
  });

  describe('the buffer', () => {
    it('throws RangeError when the buffer is too short for the system', () => {
      const system = compileSystem(nestedMoonsDoc());
      for (const length of [0, 4, 15]) {
        const short = new Float64Array(length).fill(9);
        expect(() => bodiesAt(system, DEFAULT_TUNING, 0, short)).toThrow(RangeError);
        expect(() => bodiesAt(system, DEFAULT_TUNING, 0, short)).toThrow(/too short/);
        // Refused before anything is written.
        expect(Array.from(short).every((value) => value === 9)).toBe(true);
      }
    });

    it('fills the front of a longer buffer and leaves the rest alone', () => {
      const system = compileSystem(railDoc());
      const long = new Float64Array(12).fill(9);
      bodiesAt(system, DEFAULT_TUNING, 40, long);
      expect(long.subarray(0, 8)).toEqual(stateAt(system, 40));
      expect(Array.from(long.subarray(8))).toEqual([9, 9, 9, 9]);
    });
  });

  describe.each(withMotion)('rails of %s', (_name, system) => {
    const moving = movingBodies(system);
    const ticks = sampleTicks(system);

    it('gives a velocity that is the central difference of position, to the h^2 term', () => {
      expect(ticks.length).toBeGreaterThan(40);
      for (const tick of ticks) {
        const before = stateAt(system, tick - 1);
        const now = stateAt(system, tick);
        const after = stateAt(system, tick + 1);
        for (const i of moving) {
          const ex = (after[4 * i] - before[4 * i]) / (2 * h) - now[4 * i + 2];
          const ey = (after[4 * i + 1] - before[4 * i + 1]) / (2 * h) - now[4 * i + 3];
          const error = Math.hypot(ex, ey);
          const term = differenceError(system, i);
          expect(error, `body ${i} at tick ${tick}`).toBeLessThanOrEqual(1.05 * term + 1e-9);
          // A body on a single circle is off by that term and no less: the velocity is the
          // true derivative, which a difference over two steps cannot be.
          if (chainOf(system, i).length === 1) {
            expect(Math.abs(error - term), `body ${i} at tick ${tick}`).toBeLessThan(
              1e-9 + 1e-3 * term,
            );
          }
        }
      }
    });

    it('keeps every orbiting body at its orbit radius from its parent', () => {
      for (const tick of [0, ...ticks, 1_000_000, 10_000_019]) {
        const s = stateAt(system, tick);
        for (const i of moving) {
          const body = system.bodies[i];
          const p = body.parent;
          const distance = Math.hypot(s[4 * i] - s[4 * p], s[4 * i + 1] - s[4 * p + 1]);
          expect(Math.abs(distance - body.orbitR), `body ${i} at tick ${tick}`).toBeLessThan(1e-9);
        }
      }
    });

    it('moves every orbiting body at right angles to its radius, at its orbital speed', () => {
      for (const tick of [0, ...ticks]) {
        const s = stateAt(system, tick);
        for (const i of moving) {
          const body = system.bodies[i];
          const p = body.parent;
          const rx = s[4 * i] - s[4 * p];
          const ry = s[4 * i + 1] - s[4 * p + 1];
          const vx = s[4 * i + 2] - s[4 * p + 2];
          const vy = s[4 * i + 3] - s[4 * p + 3];
          const speed = body.orbitR * Math.abs(body.omega);
          expect(Math.abs(Math.hypot(vx, vy) - speed)).toBeLessThan(1e-9);
          expect(Math.abs(rx * vx + ry * vy)).toBeLessThan(1e-9 * body.orbitR * speed);
          // The sign of omega is the sense: positive turns clockwise on screen.
          expect(Math.sign(rx * vy - ry * vx)).toBe(Math.sign(body.omega));
        }
      }
    });

    it('returns every body to its start after a whole number of periods', () => {
      const start = stateAt(system, 0);
      for (const i of moving) {
        const repeat = repeatTicks(system, i);
        for (const laps of [1, 2, 7, 30]) {
          const s = stateAt(system, laps * repeat);
          const moved = Math.hypot(s[4 * i] - start[4 * i], s[4 * i + 1] - start[4 * i + 1]);
          const turned = Math.hypot(
            s[4 * i + 2] - start[4 * i + 2],
            s[4 * i + 3] - start[4 * i + 3],
          );
          expect(moved, `body ${i} after ${laps * repeat} ticks`).toBeLessThan(1e-6);
          expect(turned, `body ${i} after ${laps * repeat} ticks`).toBeLessThan(1e-6);
        }
        // Half way there it is somewhere else, so the return is no accident of a body at rest.
        const half = stateAt(system, Math.round(lapTicks(system, i) / 2));
        const away = Math.hypot(half[4 * i] - start[4 * i], half[4 * i + 1] - start[4 * i + 1]);
        expect(away).toBeGreaterThan(system.bodies[i].orbitR);
      }
    });
  });

  it('checked the rails of every orbiting body of the files, of moons of moons and a fast rail', () => {
    const names = withMotion.map(([name]) => name);
    expect(names).toEqual(['tests/fixtures/systems/fx-moon.json', NESTED, FAST]);
    expect(withoutMotion.map(([name]) => name)).toEqual([
      'src/systems/home.json',
      'tests/fixtures/systems/fx-surfaces.json',
    ]);

    const nested = compileSystem(nestedMoonsDoc());
    expect(movingBodies(nested).map((i) => chainOf(nested, i).length)).toEqual([1, 2, 3]);
    // 15 laps of the moon, 88 of the mini and 275 of the speck: 660 s.
    expect(repeatTicks(nested, 3)).toBe(660 * 120);
  });

  it('is off by about 2.5e-5 u/s on the fast rail, the figure Planet Golf recorded', () => {
    const fast = railLevels.find(([name]) => name === FAST)?.[1];
    if (fast === undefined) throw new Error('no fast rail');
    // 480 u at 38 s a lap: the finite difference of one tick is this far off the derivative.
    expect(differenceError(fast, 1)).toBeCloseTo(2.51e-5, 7);
  });

  it('runs a rail backwards from a negative tick, as the countdown will', () => {
    const system = compileFile('tests/fixtures/systems/fx-moon.json');
    const lap = Math.round(lapTicks(system, 1));
    const before = stateAt(system, -lap);
    const now = stateAt(system, 0);
    for (let k = 0; k < before.length; k++) expect(before[k]).toBeCloseTo(now[k], 6);
    // Half a lap back, the moon is on the far side of its parent.
    const half = stateAt(system, -Math.round(lap / 2));
    expect(half[4]).toBeCloseTo(-now[4], 0);
    expect(half[5]).toBeCloseTo(-now[5], 0);
  });

  it('handles a system with one body, and one with a star', () => {
    const one = compileSystem(onePlanetDoc({ R: 120, g: 250 }));
    expect(Array.from(stateAt(one, 99))).toEqual([0, 0, 0, 0]);
    const star = compileSystem(starDoc({ kind: 'blackhole', R: 36, g: 4600 }));
    expect(Array.from(stateAt(star, 99))).toEqual([0, 0, 0, 0, 6000, 0, 0, 0]);
  });
});
