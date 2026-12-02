import { describe, expect, it } from 'vitest';
import { bodiesAt, createBodies } from '../../src/core/bodies';
import { CONFIG, configHash, DEFAULT_TUNING, deriveConfig } from '../../src/core/config';
import type { BodyDoc, PlanetDoc, SystemDoc } from '../../src/core/schema';
import { serialiseSystem } from '../../src/core/serialise';
import { compileSystem } from '../../src/core/system';
import { surfaceRadius } from '../../src/core/terrain';
import { Surface } from '../../src/core/types';
import type { Issue, IssueCode, System } from '../../src/core/types';
import { hasErrors, loadSystem, speedBound, validateSystem } from '../../src/core/validate';
import { HOME_FILE, nestedMoonsDoc, onePlanetDoc, parsed, readSystemDoc, starDoc } from './helpers';

/*
 * The system validator (docs/04, "Validation"), lifted from Planet Golf's validator tests with its
 * world rules kept and its golf rules replaced by the pad rules: every issue code fires at the
 * path the rule gives, with its severity, on a valid document changed in one way, and not on that
 * document unchanged.
 *
 * Where a rule reports a time, the test checks it against the bodies' own positions at that
 * time, worked out with bodiesAt, not against the validator's arithmetic.
 */

const v = CONFIG.validate;
const h = CONFIG.sim.h;
const T = DEFAULT_TUNING;

const HOME = readSystemDoc(HOME_FILE);
const MOON = readSystemDoc('tests/fixtures/systems/fx-moon.json');
const SURFACES = readSystemDoc('tests/fixtures/systems/fx-surfaces.json');
/** A round planet with its pads at compass 270 and 90. */
const ROUND = onePlanetDoc({ R: 120, g: 72 });

/**
 * Something of everything: a planet and its moon with a pad each, a sun, a black hole, an anchor
 * and a wormhole, all valid together.
 */
const BUSY: SystemDoc = parsed({
  schema: 1,
  id: 'busy',
  name: 'Busy',
  bodies: [
    {
      id: 'home',
      kind: 'planet',
      name: 'Home',
      R: 120,
      g: 72,
      x: 0,
      y: 0,
      terrain: { seed: 21, amp: 3 },
    },
    {
      id: 'moon',
      kind: 'planet',
      name: 'Moon',
      R: 50,
      g: 30,
      parent: 'home',
      orbitR: 400,
      period: 60,
      phase: 0,
      terrain: { seed: 9, amp: 1, base: 'rock' },
    },
    { id: 'sol', kind: 'sun', name: 'Sol', R: 60, g: 400, x: 1600, y: 0 },
    { id: 'maw', kind: 'blackhole', name: 'The Maw', R: 30, g: 2000, x: -1600, y: 400 },
    { id: 'pivot', kind: 'anchor', x: 0, y: -1200 },
  ],
  pads: [
    { body: 'home', at: 0 },
    { body: 'moon', at: 180 },
  ],
  wormholes: [{ a: { x: -700, y: -700 }, b: { x: 700, y: -700 } }],
  radius: 2000,
});

const BASES: Readonly<Record<string, SystemDoc>> = {
  home: HOME,
  'the moon fixture': MOON,
  'the surfaces fixture': SURFACES,
  'the round planet': ROUND,
  'the busy system': BUSY,
};

const copy = (doc: SystemDoc): SystemDoc => structuredClone(doc);

function bodyOf(doc: SystemDoc, id: string): BodyDoc {
  const body = doc.bodies.find((candidate) => candidate.id === id);
  if (body === undefined) throw new Error(`no body ${id}`);
  return body;
}

function planetOf(doc: SystemDoc, id: string): PlanetDoc {
  const body = bodyOf(doc, id);
  if (body.kind !== 'planet') throw new Error(`${id} is not a planet`);
  return body;
}

/** A body moved onto a rail round `parent`, or fixed at a point: the other placement removed. */
function orbit(body: BodyDoc, parent: string, orbitR: number, period: number, phase = 0): void {
  delete body.x;
  delete body.y;
  Object.assign(body, { parent, orbitR, period, phase });
}

function fix(body: BodyDoc, x: number, y: number): void {
  delete body.parent;
  delete body.orbitR;
  delete body.period;
  delete body.phase;
  Object.assign(body, { x, y });
}

const issuesOf = (doc: SystemDoc): readonly Issue[] => validateSystem(doc).issues;
const withCode = (issues: readonly Issue[], code: IssueCode): Issue[] =>
  issues.filter((item) => item.code === code);

/** The world position of each body at a time, from the rails themselves. */
function positionsAt(system: System, time: number): Float64Array {
  const out = createBodies(system);
  bodiesAt(system, T, time / h, out);
  return out;
}

function distanceAt(system: System, a: number, b: number, time: number): number {
  const at = positionsAt(system, time);
  return Math.hypot(at[4 * a] - at[4 * b], at[4 * a + 1] - at[4 * b + 1]);
}

/** Index of a body in the compiled order. */
const compiled = (system: System, id: string): number =>
  system.bodies.findIndex((body) => body.id === id);

describe('the base documents', () => {
  it.each(Object.keys(BASES))('%s raises no issue at all', (name) => {
    const result = validateSystem(BASES[name]);
    expect(result.issues).toEqual([]);
    expect(result.system).not.toBeNull();
  });
});

interface Case {
  readonly code: IssueCode;
  readonly severity: Issue['severity'];
  /** What the case does to its base. */
  readonly what: string;
  readonly base: SystemDoc;
  readonly change: (doc: SystemDoc) => void;
  /** Every path the code fires at, in order. */
  readonly paths: readonly (readonly (string | number)[])[];
  /** Whether the issues carry a time. */
  readonly timed: boolean;
}

const CASES: readonly Case[] = [
  {
    code: 'duplicate-id',
    severity: 'error',
    what: 'the sun takes the id of the moon',
    base: BUSY,
    change: (doc) => {
      doc.bodies[2].id = 'moon';
    },
    paths: [['bodies', 2, 'id']],
    timed: false,
  },
  {
    code: 'unknown-parent',
    severity: 'error',
    what: 'the moon orbits a body that is not there',
    base: BUSY,
    change: (doc) => {
      bodyOf(doc, 'moon').parent = 'nowhere';
    },
    paths: [['bodies', 1, 'parent']],
    timed: false,
  },
  {
    code: 'parent-cycle',
    severity: 'error',
    what: 'the planet orbits its own moon',
    base: BUSY,
    change: (doc) => {
      orbit(bodyOf(doc, 'home'), 'moon', 300, 40);
    },
    paths: [
      ['bodies', 0, 'parent'],
      ['bodies', 1, 'parent'],
    ],
    timed: false,
  },
  {
    code: 'unknown-body',
    severity: 'error',
    what: 'both pads are on bodies that are not there',
    base: BUSY,
    change: (doc) => {
      doc.pads[0].body = 'nowhere';
      doc.pads[1].body = 'elsewhere';
    },
    paths: [
      ['pads', 0, 'body'],
      ['pads', 1, 'body'],
    ],
    timed: false,
  },
  {
    code: 'pad-not-planet',
    severity: 'error',
    what: 'one pad is on the black hole and one on the anchor',
    base: BUSY,
    change: (doc) => {
      doc.pads[0].body = 'maw';
      doc.pads[1].body = 'pivot';
    },
    paths: [
      ['pads', 0, 'body'],
      ['pads', 1, 'body'],
    ],
    timed: false,
  },
  {
    code: 'bodies-overlap',
    severity: 'error',
    what: 'the sun sits beside the planet',
    base: BUSY,
    change: (doc) => {
      fix(bodyOf(doc, 'sol'), 150, 0);
    },
    paths: [['bodies', 2]],
    timed: true,
  },
  {
    code: 'radius-exceeded',
    severity: 'error',
    what: 'the radius shrinks inside the black hole and a gate',
    base: BUSY,
    change: (doc) => {
      doc.radius = 1500;
      doc.wormholes = [{ a: { x: -700, y: -700 }, b: { x: 1000, y: -1200 } }];
    },
    paths: [
      ['bodies', 2],
      ['bodies', 3],
      ['wormholes', 0, 'b'],
    ],
    timed: false,
  },
  {
    code: 'gate-in-body',
    severity: 'error',
    what: 'a gate sits on the planet',
    base: BUSY,
    change: (doc) => {
      const pair = doc.wormholes?.[0];
      if (pair === undefined) throw new Error('the busy system has a wormhole');
      pair.a = { x: -150, y: 0 };
    },
    paths: [['wormholes', 0, 'a']],
    timed: true,
  },
  {
    code: 'gates-overlap',
    severity: 'error',
    what: 'a second wormhole opens beside the first, and its partner beside it',
    base: BUSY,
    change: (doc) => {
      doc.wormholes = [
        ...(doc.wormholes ?? []),
        { a: { x: -700, y: -640 }, b: { x: -640, y: -640 } },
      ];
    },
    paths: [
      ['wormholes', 1, 'a'],
      ['wormholes', 1, 'b'],
    ],
    timed: false,
  },
  {
    code: 'pads-overlap',
    severity: 'error',
    what: 'a second pad on the round planet 20 degrees from the first',
    base: ROUND,
    change: (doc) => {
      doc.pads.push({ body: 'ground', at: 290 });
    },
    paths: [['pads', 2]],
    timed: false,
  },
  {
    code: 'pad-too-wide',
    severity: 'error',
    what: 'the round planet shrinks to R 20',
    base: ROUND,
    change: (doc) => {
      planetOf(doc, 'ground').R = 20;
    },
    paths: [
      ['pads', 0],
      ['pads', 1],
    ],
    timed: false,
  },
  {
    code: 'pad-on-liquid',
    severity: 'error',
    what: 'water under the first pad',
    base: ROUND,
    change: (doc) => {
      planetOf(doc, 'ground').terrain.zones = [{ from: 260, to: 300, type: 'water' }];
    },
    paths: [['pads', 0]],
    timed: false,
  },
  {
    code: 'terrain-too-deep',
    severity: 'error',
    what: 'a crater 50 u deep',
    base: ROUND,
    change: (doc) => {
      planetOf(doc, 'ground').terrain.features = [{ at: 0, w: 20, h: -50 }];
    },
    paths: [['bodies', 0, 'terrain']],
    timed: false,
  },
  {
    code: 'terrain-kink',
    severity: 'error',
    what: 'a spike 20 u tall and 1 degree wide',
    base: ROUND,
    change: (doc) => {
      planetOf(doc, 'ground').terrain.features = [{ at: 0, w: 1, h: 20 }];
    },
    paths: [['bodies', 0, 'terrain']],
    timed: false,
  },
  {
    code: 'strong-surface-gravity',
    severity: 'error',
    // The ceiling for R 120 is 1,452 u/s^2 (the edge test below derives it).
    what: 'the round planet’s gravity rises to 1,500',
    base: ROUND,
    change: (doc) => {
      planetOf(doc, 'ground').g = 1500;
    },
    paths: [['bodies', 0, 'g']],
    timed: false,
  },
  {
    code: 'gravity-outward',
    severity: 'error',
    what: 'the moon loses its gravity, so the planet pulls a lander off its pad',
    base: BUSY,
    change: (doc) => {
      planetOf(doc, 'moon').g = 0;
    },
    paths: [['pads', 1]],
    timed: true,
  },
  {
    code: 'weak-thrust',
    severity: 'error',
    what: 'the round planet’s gravity rises to 150',
    base: ROUND,
    change: (doc) => {
      planetOf(doc, 'ground').g = 150;
    },
    paths: [
      ['pads', 0],
      ['pads', 1],
    ],
    timed: false,
  },
  {
    code: 'speed-bound',
    severity: 'error',
    what: 'the black hole shrinks to R 20 and grows to g 9,000',
    base: BUSY,
    change: (doc) => {
      const maw = bodyOf(doc, 'maw');
      if (maw.kind !== 'blackhole') throw new Error('the maw is a black hole');
      maw.R = 20;
      maw.g = 9000;
    },
    paths: [[]],
    timed: false,
  },
  {
    code: 'rail-speed',
    severity: 'error',
    what: 'the moon laps its planet in 12 s',
    base: BUSY,
    change: (doc) => {
      bodyOf(doc, 'moon').period = 12;
    },
    paths: [['bodies', 1]],
    timed: false,
  },
  {
    code: 'zone-narrow',
    severity: 'warning',
    what: 'a dust strip one segment wide and a pond three wide',
    base: ROUND,
    change: (doc) => {
      // R 120 has 209 segments of 1.72 degrees, centred on odd multiples of 0.86.
      planetOf(doc, 'ground').terrain.zones = [
        { from: 0.5, to: 1.5, type: 'dust' },
        { from: 175, to: 180, type: 'water' },
      ];
    },
    paths: [
      ['bodies', 0, 'terrain'],
      ['bodies', 0, 'terrain'],
    ],
    timed: false,
  },
  {
    code: 'steep-terrain',
    severity: 'warning',
    what: 'a hill 60 u tall and 3 degrees wide',
    base: ROUND,
    change: (doc) => {
      planetOf(doc, 'ground').terrain.features = [{ at: 0, w: 3, h: 60 }];
    },
    paths: [['bodies', 0, 'terrain']],
    timed: false,
  },
  {
    code: 'rail-accel',
    severity: 'warning',
    what: 'the moon laps its planet in 25 s',
    base: BUSY,
    change: (doc) => {
      bodyOf(doc, 'moon').period = 25;
    },
    paths: [['pads', 1]],
    timed: false,
  },
];

describe('each rule', () => {
  describe.each(CASES)('$code ($what)', (testCase) => {
    const doc = copy(testCase.base);
    testCase.change(doc);
    const issues = issuesOf(parsed(doc));
    const fired = withCode(issues, testCase.code);

    it('fires at the stated path', () => {
      expect(fired.map((item) => item.path)).toEqual(testCase.paths);
    });

    it('has the stated severity and a message', () => {
      for (const item of fired) {
        expect(item.severity).toBe(testCase.severity);
        expect(item.message.length).toBeGreaterThan(10);
        expect(item.message).not.toMatch(/[—–]/);
      }
    });

    it(testCase.timed ? 'gives a time in seconds' : 'gives no time', () => {
      for (const item of fired) {
        if (testCase.timed) {
          expect(item.time).toBeTypeOf('number');
          expect(item.time).toBeGreaterThanOrEqual(0);
        } else {
          expect(item).not.toHaveProperty('time');
        }
      }
    });

    it('does not fire on the base', () => {
      expect(withCode(issuesOf(testCase.base), testCase.code)).toEqual([]);
    });
  });

  it('covers every code docs/04 lists', () => {
    const PARSE_CODES = ['schema', 'schema-too-new', 'placement', 'zone-empty'] as const;
    const covered = [...CASES.map((testCase) => testCase.code), ...PARSE_CODES];
    const ALL: Record<IssueCode, true> = {
      schema: true,
      'schema-too-new': true,
      placement: true,
      'zone-empty': true,
      'duplicate-id': true,
      'unknown-parent': true,
      'parent-cycle': true,
      'unknown-body': true,
      'pad-not-planet': true,
      'bodies-overlap': true,
      'gate-in-body': true,
      'gates-overlap': true,
      'radius-exceeded': true,
      'pads-overlap': true,
      'pad-too-wide': true,
      'pad-on-liquid': true,
      'terrain-too-deep': true,
      'terrain-kink': true,
      'strong-surface-gravity': true,
      'gravity-outward': true,
      'weak-thrust': true,
      'speed-bound': true,
      'rail-speed': true,
      'zone-narrow': true,
      'steep-terrain': true,
      'rail-accel': true,
    };
    expect([...new Set(covered)].sort()).toEqual(Object.keys(ALL).sort());
  });
});

describe('stage 1', () => {
  it('stops before compiling when a reference is broken', () => {
    const doc = copy(BUSY);
    doc.pads[0].body = 'nowhere';
    const result = validateSystem(doc);
    expect(result.system).toBeNull();
    expect(result.issues.map((item) => item.code)).toEqual(['unknown-body']);
  });

  it('reports every reference problem it finds, not only the first', () => {
    const doc = copy(BUSY);
    doc.bodies[2].id = 'moon';
    doc.pads[1].body = 'pivot';
    bodyOf(doc, 'home').id = 'home';
    expect(validateSystem(doc).issues.map((item) => item.code)).toEqual([
      'duplicate-id',
      'pad-not-planet',
    ]);
  });

  it('reports the bodies on a loop of parents and not those that hang off it', () => {
    const doc = nestedMoonsDoc();
    // hub now orbits mini, which orbits moon, which orbits hub. speck only hangs off the loop.
    orbit(bodyOf(doc, 'hub'), 'mini', 500, 90);
    const issues = validateSystem(parsed(doc)).issues;
    expect(issues.map((item) => [item.code, item.path])).toEqual([
      ['parent-cycle', ['bodies', 0, 'parent']],
      ['parent-cycle', ['bodies', 1, 'parent']],
      ['parent-cycle', ['bodies', 2, 'parent']],
    ]);
  });

  it('reports a body that orbits itself', () => {
    const doc = copy(BUSY);
    bodyOf(doc, 'moon').parent = 'moon';
    expect(validateSystem(doc).issues.map((item) => [item.code, item.path])).toEqual([
      ['parent-cycle', ['bodies', 1, 'parent']],
    ]);
  });

  it('reports a body built in code with no clear placement, which compileSystem would throw on', () => {
    const doc = copy(BUSY);
    delete bodyOf(doc, 'sol').y;
    const result = validateSystem(doc);
    expect(result.system).toBeNull();
    expect(result.issues.map((item) => [item.code, item.path])).toEqual([
      ['placement', ['bodies', 2]],
    ]);
  });

  it('reports more bodies than the config can step, which compileSystem would throw on', () => {
    const config = deriveConfig(CONFIG, { sim: { maxBodies: 4 }, limits: { bodiesMax: 4 } });
    const result = validateSystem(BUSY, config);
    expect(result.system).toBeNull();
    expect(result.issues.map((item) => [item.code, item.path])).toEqual([['schema', ['bodies']]]);
  });
});

describe('overlap for all time', () => {
  it('gives the static pair time 0 and the true distance', () => {
    const doc = copy(BUSY);
    fix(bodyOf(doc, 'sol'), 150, 0);
    const [found] = withCode(issuesOf(parsed(doc)), 'bodies-overlap');
    expect(found.time).toBe(0);
    expect(found.message).toContain('150.0 u');
  });

  it('times one orbit by when it swings closest, exactly', () => {
    // The moon round its planet, with the sun moved to 480 u from the planet.
    const doc = copy(BUSY);
    fix(bodyOf(doc, 'sol'), 480, 0);
    const system = compileSystem(parsed(doc));
    const [found] = withCode(issuesOf(parsed(doc)), 'bodies-overlap');
    expect(found.path).toEqual(['bodies', 2]);
    const time = found.time ?? NaN;
    expect(time).toBeGreaterThanOrEqual(0);
    expect(time).toBeLessThan(60);
    const moon = compiled(system, 'moon');
    const sol = compiled(system, 'sol');
    // Closest is 480 - 400 = 80 u, when the moon is on the sun's side of its planet: at the
    // instant the validator names, and nowhere closer.
    expect(distanceAt(system, moon, sol, time)).toBeCloseTo(80, 6);
    for (let t = 0; t < 60; t += 0.05) {
      expect(distanceAt(system, moon, sol, t)).toBeGreaterThanOrEqual(80 - 1e-9);
    }
  });

  /**
   * Two moons of one planet on periods of 40 s and 60 s, 70 u apart in orbit radius. They need
   * 72 u, so they clash only when the slower one is within 3.68 degrees of lining up with the
   * faster. The lead closes at 3 degrees a second from 79 degrees, so the first clash is at
   * (360 - 79 - 3.68) / 3 = 92.44 s. The joint period is 120 s and the triangle bound (70 u)
   * cannot settle it, so only the march can.
   */
  function twoPeriodDoc(): SystemDoc {
    const doc = onePlanetDoc({ R: 60, g: 72 });
    const moon = (id: string, orbitR: number, period: number, phase: number): PlanetDoc => ({
      id,
      kind: 'planet',
      name: id,
      R: 30,
      g: 20,
      parent: 'ground',
      orbitR,
      period,
      phase,
      terrain: { seed: 1, amp: 0 },
    });
    doc.bodies.push(moon('fast', 300, 40, 79), moon('slow', 230, 60, 0));
    return parsed(doc);
  }

  it('finds the two-period clash at 92.4 s by marching', () => {
    const doc = twoPeriodDoc();
    const fired = withCode(issuesOf(doc), 'bodies-overlap');
    expect(fired.map((item) => item.path)).toEqual([['bodies', 2]]);
    const time = fired[0].time ?? NaN;
    expect(Math.abs(time - 92.4)).toBeLessThanOrEqual(0.5);

    const system = compileSystem(doc);
    const fast = compiled(system, 'fast');
    const slow = compiled(system, 'slow');
    const need = 30 + 30 + v.bodyGap;
    // The first crossing, found by brute force at a tenth of the march's smallest step.
    let first = NaN;
    for (let t = 0; t < 120; t += v.marchMinStep / 10) {
      if (distanceAt(system, fast, slow, t) < need) {
        first = t;
        break;
      }
    }
    expect(first).toBeCloseTo(92.44, 1);
    expect(distanceAt(system, fast, slow, time)).toBeLessThan(need);
    expect(time).toBeGreaterThanOrEqual(first - 1e-9);
    expect(time - first).toBeLessThanOrEqual(v.marchMinStep);
  });

  it('finds the nested-moon clash, with the time it first happens', () => {
    const doc = nestedMoonsDoc();
    const system = compileSystem(doc);
    const fired = withCode(issuesOf(doc), 'bodies-overlap');
    // speck against moon (two periods, by marching) and against mini (one orbit, never clear).
    expect(fired.map((item) => item.path)).toEqual([
      ['bodies', 3],
      ['bodies', 3],
    ]);
    const speck = compiled(system, 'speck');
    const moon = compiled(system, 'moon');
    const mini = compiled(system, 'mini');
    expect(fired[1].message).toContain('Mini');
    expect(fired[1].time).toBe(0);
    expect(distanceAt(system, speck, mini, 0)).toBeCloseTo(45, 9);

    expect(fired[0].message).toContain('Moon');
    const time = fired[0].time ?? NaN;
    const need = system.bodies[speck].maxR + system.bodies[moon].maxR + v.bodyGap;
    let first = NaN;
    for (let t = 0; t < 60; t += v.marchMinStep / 10) {
      if (distanceAt(system, speck, moon, t) < need) {
        first = t;
        break;
      }
    }
    expect(first).toBeGreaterThan(0);
    expect(distanceAt(system, speck, moon, time)).toBeLessThan(need);
    expect(time).toBeGreaterThanOrEqual(first - 1e-9);
    expect(time - first).toBeLessThanOrEqual(v.marchMinStep);
  });

  it('fails on the bound, with no time, when the orbits take too long to repeat', () => {
    const doc = twoPeriodDoc();
    // 40 s and 61 s repeat together only after 2,440 s; a cap of 1,000 s is shorter.
    Object.assign(bodyOf(doc, 'slow'), { period: 61 });
    const config = deriveConfig(CONFIG, { validate: { maxJointPeriod: 1000 } });
    const fired = withCode(validateSystem(doc, config).issues, 'bodies-overlap');
    expect(fired.map((item) => item.path)).toEqual([['bodies', 2]]);
    expect(fired[0]).not.toHaveProperty('time');
    // With the default cap of 3,600 s the march runs and finds a time.
    expect(withCode(issuesOf(doc), 'bodies-overlap')[0].time).toBeTypeOf('number');
  });

  it('passes on the bound alone when the orbits take too long to repeat', () => {
    const doc = twoPeriodDoc();
    // The slow moon on 110 u: the two can never be closer than 300 - 110 = 190 u.
    Object.assign(bodyOf(doc, 'slow'), { period: 61, orbitR: 110 });
    const config = deriveConfig(CONFIG, { validate: { maxJointPeriod: 1000 } });
    expect(withCode(validateSystem(doc, config).issues, 'bodies-overlap')).toEqual([]);
  });

  it('keeps two moons that run opposite ways on one period apart as two vectors', () => {
    // Both on 300 u in 40 s, one each way, starting half a lap apart: they meet head on a
    // quarter of a lap later. They are first within 72 u at (90 - asin(0.12)) / 9 = 9.234 s.
    const doc = twoPeriodDoc();
    Object.assign(bodyOf(doc, 'fast'), { orbitR: 300, period: 40, phase: 0 });
    Object.assign(bodyOf(doc, 'slow'), { orbitR: 300, period: -40, phase: 180 });
    const fired = withCode(issuesOf(parsed(doc)), 'bodies-overlap');
    expect(fired.map((item) => item.path)).toEqual([['bodies', 2]]);
    const first = (90 - Math.asin(0.12) / (Math.PI / 180)) / 9;
    expect(first).toBeCloseTo(9.234, 3);
    const time = fired[0].time ?? NaN;
    expect(time).toBeGreaterThanOrEqual(first - 1e-9);
    expect(time - first).toBeLessThanOrEqual(v.marchMinStep);
  });

  it('measures from the highest ground of each body, and asks for bodyGap beyond it', () => {
    const hill = { at: 180, w: 10, h: 25 };
    const beside = (x: number): SystemDoc => {
      const doc = copy(ROUND);
      doc.bodies.push({
        ...{ id: 'near', kind: 'planet', name: 'Near', R: 40, g: 20, x, y: 0 },
        terrain: { seed: 1, amp: 0, features: [hill] },
      });
      return parsed(doc);
    };
    const system = compileSystem(beside(1000));
    const top = system.bodies[1].maxR;
    // The hill, not the nominal radius, sets how close the two may come.
    expect(top).toBeGreaterThan(40 + 20);
    expect(system.bodies[0].maxR).toBe(120);
    const need = 120 + top + v.bodyGap;
    expect(withCode(issuesOf(beside(need + 0.01)), 'bodies-overlap')).toEqual([]);
    const fired = withCode(issuesOf(beside(need - 0.01)), 'bodies-overlap');
    expect(fired.map((item) => [item.path, item.time])).toEqual([[['bodies', 1], 0]]);
  });

  it('never counts an anchor as a body that can be hit or reach past the radius', () => {
    const doc = copy(ROUND);
    // One at the planet's own centre, one far outside the system's radius.
    doc.bodies.push({ id: 'pivot', kind: 'anchor', x: 0, y: 0 });
    doc.bodies.push({ id: 'beacon', kind: 'anchor', x: 9000, y: 0 });
    expect(issuesOf(parsed(doc))).toEqual([]);
  });

  it('reports a gate on a moon’s path with the time the moon reaches it', () => {
    const doc = copy(BUSY);
    const pair = doc.wormholes?.[0];
    if (pair === undefined) throw new Error('the busy system has a wormhole');
    // On the moon's orbit, a quarter of a lap clockwise of its start at compass 0.
    pair.b = { x: 400, y: 0 };
    const system = compileSystem(parsed(doc));
    const [found] = withCode(issuesOf(parsed(doc)), 'gate-in-body');
    expect(found.path).toEqual(['wormholes', 0, 'b']);
    expect(found.time).toBeCloseTo(15, 9);
    const at = positionsAt(system, found.time ?? NaN);
    const moon = compiled(system, 'moon');
    expect(Math.hypot(at[4 * moon] - 400, at[4 * moon + 1])).toBeLessThan(1e-9);
  });
});

describe('gravity at the pads', () => {
  /** Net gravity towards the body under a pad, at a lander standing on it, by Newton. */
  function inwardAt(system: System, p: number, time: number): number {
    const at = positionsAt(system, time);
    const pad = system.pads[p];
    const body = system.bodies[pad.body];
    const terrain = body.terrain;
    if (terrain === null) throw new Error('pads are on planets');
    const lift = surfaceRadius(terrain, pad.angle) + CONFIG.lander.footY + CONFIG.lander.footRadius;
    const px = at[4 * pad.body] + Math.cos(pad.angle) * lift;
    const py = at[4 * pad.body + 1] + Math.sin(pad.angle) * lift;
    let inward = 0;
    system.bodies.forEach((other, j) => {
      if (other.mu === 0) return;
      const dx = at[4 * j] - px;
      const dy = at[4 * j + 1] - py;
      const d2 = dx * dx + dy * dy;
      const a = other.mu / Math.max(d2, (CONFIG.gravity.softFrac * other.R) ** 2);
      inward -= (a * (dx * Math.cos(pad.angle) + dy * Math.sin(pad.angle))) / Math.sqrt(d2);
    });
    return inward;
  }

  /** The instants the rule samples over a span: 360 for each lap of the fastest orbit. */
  const samples = (span: number, fastest = span): number[] => {
    const count = Math.min(Math.ceil((v.gravitySamples * span) / fastest), v.gravityMaxSamples);
    return Array.from({ length: count }, (_, k) => Math.round((k * span) / count / h) * h);
  };

  it('reports the first sampled instant at which a pad pulls outward', () => {
    const doc = copy(BUSY);
    planetOf(doc, 'moon').g = 2;
    const system = compileSystem(parsed(doc));
    const [found] = withCode(issuesOf(parsed(doc)), 'gravity-outward');
    expect(found.path).toEqual(['pads', 1]);
    // The moon laps in 60 s, the only period in the system.
    const instants = samples(60);
    const first = instants.find((time) => inwardAt(system, 1, time) <= 0);
    expect(first).toBeTypeOf('number');
    expect(found.time).toBeCloseTo(first ?? NaN, 9);
    expect(inwardAt(system, 1, found.time ?? NaN)).toBeLessThanOrEqual(0);
    // And not at every instant: the moon is pulled off its pad only part of the lap.
    expect(instants.some((time) => inwardAt(system, 1, time) > 0)).toBe(true);
  });

  it('holds full thrust to minThrustToWeight times the strongest pull at a pad', () => {
    // On a round planet a lander standing on a pad has its centre footY + footR (12 u) above the
    // ground, so the pull there is g (R / (R + 12))^2, and full thrust must be at least 1.25
    // times it.
    const weak = (g: number): Issue[] =>
      withCode(issuesOf(onePlanetDoc({ R: 120, g })), 'weak-thrust');
    const stand = T.footY + T.footR;
    expect(stand).toBe(12);
    const ceiling = (CONFIG.lander.thrust / v.minThrustToWeight) * ((120 + stand) / 120) ** 2;
    expect(ceiling).toBeCloseTo(145.2, 9);
    expect(weak(ceiling - 0.01)).toEqual([]);
    const over = weak(ceiling + 0.01);
    expect(over.map((item) => item.path)).toEqual([
      ['pads', 0],
      ['pads', 1],
    ]);
    expect(over[0].message).toContain('120.0 u/s^2');
  });

  it('judges the worst sampled instant of a moving system for thrust', () => {
    // The moon's pad faces its planet at the start of the lap, when the planet pulls the lander
    // off the pad, and away from it half a lap later, when the planet adds to the moon's pull.
    const doc = copy(BUSY);
    const moon = planetOf(doc, 'moon');
    moon.g = 100;
    const system = compileSystem(parsed(doc));
    const pulls = samples(60).map((time) => inwardAt(system, 1, time));
    const strongest = Math.max(...pulls);
    expect(strongest - Math.min(...pulls)).toBeGreaterThan(5);
    const config = deriveConfig(CONFIG, { validate: { minThrustToWeight: 150 / strongest } });
    // Just inside at that ratio, and outside a hair above it.
    expect(withCode(validateSystem(parsed(doc), config).issues, 'weak-thrust')).toEqual([]);
    const above = deriveConfig(CONFIG, {
      validate: { minThrustToWeight: (150 / strongest) * 1.0001 },
    });
    const fired = withCode(validateSystem(parsed(doc), above).issues, 'weak-thrust');
    expect(fired.map((item) => item.path)).toEqual([['pads', 1]]);
  });

  it('samples a system with nothing moving once, at time 0', () => {
    const doc = copy(ROUND);
    planetOf(doc, 'ground').g = 0;
    const fired = withCode(issuesOf(parsed(doc)), 'gravity-outward');
    expect(fired.map((item) => [item.path, item.time])).toEqual([
      [['pads', 0], 0],
      [['pads', 1], 0],
    ]);
  });
});

describe('the edges of the rules', () => {
  it('holds a body, its highest ground and a lander on it inside the radius', () => {
    // The round planet is 500 u from the system's centre, so a lander on it reaches
    // 500 + 120 u and its reach: a foot's centre is hypot(8, 9) u from the lander's centre, and
    // its edge 3 u beyond, 15.04 u in all.
    const within = (radius: number): Issue[] => {
      const doc = copy(ROUND);
      fix(bodyOf(doc, 'ground'), 300, -400);
      doc.radius = radius;
      return withCode(issuesOf(parsed(doc)), 'radius-exceeded');
    };
    expect(T.reach).toBe(Math.hypot(T.footX, T.footY) + T.footR);
    expect(T.reach).toBeCloseTo(15.0416, 4);
    expect(within(620 + T.reach + 0.01)).toEqual([]);
    expect(within(620 + T.reach - 0.01).map((item) => item.path)).toEqual([['bodies', 0]]);
  });

  it('keeps a gate a gate radius, the lander’s reach and the contact skin clear of the ground', () => {
    const gateAt = (x: number): Issue[] => {
      const doc = copy(ROUND);
      doc.wormholes = [{ a: { x, y: 0 }, b: { x: 2000, y: 2000 } }];
      return withCode(issuesOf(parsed(doc)), 'gate-in-body');
    };
    const need = 120 + CONFIG.wormhole.radius + T.reach + CONFIG.contact.skin;
    expect(gateAt(need + 0.01)).toEqual([]);
    expect(gateAt(need - 0.01).map((item) => [item.path, item.time])).toEqual([
      [['wormholes', 0, 'a'], 0],
    ]);
  });

  it('measures a gate from the centre of the system', () => {
    const gateAt = (x: number): Issue[] => {
      const doc = copy(ROUND);
      doc.radius = 1000;
      doc.wormholes = [{ a: { x: 300, y: 200 }, b: { x, y: 0 } }];
      return withCode(issuesOf(parsed(doc)), 'radius-exceeded');
    };
    const edge = 1000 - CONFIG.wormhole.radius;
    expect(gateAt(edge - 0.01)).toEqual([]);
    expect(gateAt(edge + 0.01).map((item) => item.path)).toEqual([['wormholes', 0, 'b']]);
  });

  it('warns of a strip one segment short of its least width, and not at that width', () => {
    // The round planet's segments are 1.72 degrees wide; a zone takes each one whose middle it
    // covers. The run the build made is what counts, so the test reads it back.
    const strip = (type: 'dust' | 'water', to: number): { count: number; fired: number } => {
      const doc = copy(ROUND);
      planetOf(doc, 'ground').terrain.zones = [{ from: 0.5, to, type }];
      const good = parsed(doc);
      const terrain = compileSystem(good).bodies[0].terrain;
      const run = terrain?.runs.find((candidate) => candidate.surface === Surface[type]);
      return { count: run?.count ?? 0, fired: withCode(issuesOf(good), 'zone-narrow').length };
    };
    expect(strip('dust', 3.5)).toEqual({ count: v.dustMinSegments - 1, fired: 1 });
    expect(strip('dust', 5)).toEqual({ count: v.dustMinSegments, fired: 0 });
    expect(strip('water', 5)).toEqual({ count: v.liquidMinSegments - 1, fired: 1 });
    expect(strip('water', 6.6)).toEqual({ count: v.liquidMinSegments, fired: 0 });
  });

  it('counts a liquid base as liquid under every pad', () => {
    const fired = withCode(
      issuesOf(onePlanetDoc({ R: 120, g: 72, base: 'lava' })),
      'pad-on-liquid',
    );
    expect(fired.map((item) => item.path)).toEqual([
      ['pads', 0],
      ['pads', 1],
    ]);
  });

  it('counts authored liquid under a pad even where the pad paints over all of it', () => {
    const doc = copy(ROUND);
    planetOf(doc, 'ground').terrain.zones = [{ from: 268, to: 272, type: 'water' }];
    const good = parsed(doc);
    // The pad has painted over every segment of the water.
    const terrain = compileSystem(good).bodies[0].terrain;
    expect(terrain?.surf.includes(Surface.water)).toBe(false);
    expect(withCode(issuesOf(good), 'pad-on-liquid').map((item) => item.path)).toEqual([
      ['pads', 0],
    ]);
  });

  it('holds two pads on one body a pad’s width and padGap of arc apart, middle to middle', () => {
    // On R 120, 2 * 22 + 10 = 54 u of arc is 25.78 degrees.
    const second = (at: number): Issue[] => {
      const doc = copy(ROUND);
      doc.pads = [
        { body: 'ground', at: 0 },
        { body: 'ground', at },
      ];
      return withCode(issuesOf(parsed(doc)), 'pads-overlap');
    };
    const apart = ((2 * CONFIG.pad.halfWidth + v.padGap) / 120) * (180 / Math.PI);
    expect(apart).toBeCloseTo(25.783, 3);
    expect(second(25.8)).toEqual([]);
    expect(second(360 - 25.8)).toEqual([]);
    expect(second(25.7).map((item) => item.path)).toEqual([['pads', 1]]);
    expect(second(360 - 25.7).map((item) => item.path)).toEqual([['pads', 1]]);
  });

  it('lets two pads sit close on different bodies', () => {
    const doc = copy(MOON);
    doc.pads = [
      { body: 'home', at: 90 },
      { body: 'moon', at: 90 },
    ];
    expect(withCode(issuesOf(parsed(doc)), 'pads-overlap')).toEqual([]);
  });

  it('refuses a pad whose flat spans more than padMaxDeg of its body', () => {
    // 44 u of arc spans 60 degrees on R = 44 / (60 degrees) = 42.02.
    const wide = (R: number): Issue[] => {
      const doc = onePlanetDoc({ R, g: 30 });
      doc.pads = [{ body: 'ground', at: 0 }];
      return withCode(issuesOf(parsed(doc)), 'pad-too-wide');
    };
    const edge = (2 * CONFIG.pad.halfWidth) / ((v.padMaxDeg * Math.PI) / 180);
    expect(edge).toBeCloseTo(42.017, 3);
    expect(wide(42.02)).toEqual([]);
    expect(wide(42.01).map((item) => item.path)).toEqual([['pads', 0]]);
  });

  it('adds the rail speeds of two planets that close on each other', () => {
    // Two moons of one fixed planet, each moving 0.8 u a step: under the 1.5 allowed alone,
    // over it together, as two rails can close on each other at the sum of their speeds.
    const doc = onePlanetDoc({ R: 60, g: 30 });
    const speed = 1.6 / h / 2;
    const period = (2 * Math.PI * 300) / speed;
    const step = (value: number): number => Math.round(value * 1000) / 1000;
    const moon = (id: string, sense: number, phase: number): PlanetDoc => ({
      id,
      kind: 'planet',
      name: id,
      R: 20,
      g: 5,
      parent: 'ground',
      orbitR: 300,
      period: sense * step(period),
      phase,
      terrain: { seed: 1, amp: 0 },
    });
    doc.radius = 1000;
    doc.bodies.push(moon('one', 1, 0));
    expect(withCode(issuesOf(parsed(doc)), 'rail-speed')).toEqual([]);
    doc.bodies.push(moon('two', -1, 180));
    const fired = withCode(issuesOf(parsed(doc)), 'rail-speed');
    expect(fired.map((item) => item.path)).toEqual([['bodies', 1]]);
  });

  it('refuses a planet whose pull at its lowest standing place is a gravityStepMax a step', () => {
    // On a round planet the lowest place a lander's centre stands is R + footY + footR (R + 12)
    // from the centre, so the pull there is g * (R / (R + 12))^2, and one step of it must stay
    // under gravityStepMax. For R 120 that puts the ceiling at 10 * 120 * (132 / 120)^2 = 1,452.
    const strong = (doc: SystemDoc, config = CONFIG): Issue[] =>
      withCode(validateSystem(doc, config).issues, 'strong-surface-gravity');
    const stand = T.footY + T.footR;
    const ceiling = (v.gravityStepMax / h) * ((120 + stand) / 120) ** 2;
    expect(ceiling).toBeCloseTo(1452, 9);
    expect(strong(onePlanetDoc({ R: 120, g: ceiling - 0.01 }))).toEqual([]);
    const over = strong(onePlanetDoc({ R: 120, g: ceiling + 0.01 }));
    expect(over.map((item) => [item.severity, item.path])).toEqual([['error', ['bodies', 0, 'g']]]);
    expect(over[0].message).toContain('1200.0 u/s^2');

    // A crater brings the ground nearer the centre, where the pull is stronger.
    const crater = [{ at: 0, w: 20, h: -20 }];
    expect(strong(onePlanetDoc({ R: 120, g: 1300 }))).toEqual([]);
    expect(strong(onePlanetDoc({ R: 120, g: 1300, features: crater }))).toHaveLength(1);

    // The ceiling is the config's: 12 u/s a step puts it at 1,742.4. A pull over the default
    // ceiling passes under the wider one.
    const wider = deriveConfig(CONFIG, { validate: { gravityStepMax: 12 } });
    const wideCeiling = (12 / h) * ((120 + stand) / 120) ** 2;
    expect(wideCeiling).toBeCloseTo(1742.4, 9);
    expect(strong(onePlanetDoc({ R: 120, g: 1500 }))).toHaveLength(1);
    expect(strong(onePlanetDoc({ R: 120, g: 1500 }), wider)).toEqual([]);
    expect(strong(onePlanetDoc({ R: 120, g: wideCeiling + 0.01 }), wider)).toHaveLength(1);

    // Stars have no ground.
    expect(strong(starDoc({ kind: 'blackhole', R: 36, g: 4600 }))).toEqual([]);
  });

  it('holds one step’s travel to each limit that applies, and to no other', () => {
    const margin = (doc: SystemDoc, speedMargin: number): Issue[] =>
      withCode(
        validateSystem(doc, deriveConfig(CONFIG, { validate: { speedMargin } })).issues,
        'speed-bound',
      );
    const home = speedBound(compileSystem(HOME), CONFIG);
    const busy = speedBound(compileSystem(BUSY), CONFIG);
    // Home has no gate and no star. Only the 38.4 u a step can be split into counts.
    const split = CONFIG.sim.maxSubMoves * T.maxTravel;
    expect(split).toBeCloseTo(38.4, 9);
    const homeEdge = split / (home * h);
    expect(margin(HOME, Math.floor(homeEdge * 100) / 100)).toEqual([]);
    const over = margin(HOME, Math.ceil(homeEdge * 100) / 100);
    expect(over.map((item) => item.path)).toEqual([[]]);
    expect(over[0].message).toContain('38.4 u');
    // The busy system has a gate and two stars: the gate's 26 u is the least of its limits.
    const busyEdge = CONFIG.wormhole.radius / (busy * h);
    expect(margin(BUSY, Math.floor(busyEdge * 100) / 100)).toEqual([]);
    expect(margin(BUSY, Math.ceil(busyEdge * 100) / 100)[0].message).toContain(
      'the gate radius (26.0 u)',
    );
  });
});

describe('paths in a document whose bodies are not in compile order', () => {
  it('name each body by its place as written', () => {
    // The moon is written before the planet it orbits, so it compiles second. The planet is small
    // enough that the gate on the moon's path, 100 u out, keeps a gate radius, the lander's reach
    // and the skin clear of it (56 + 26 + 15.04 + 0.25 u), so only the moon's swing fires.
    const doc = onePlanetDoc({ R: 56, g: 30, radius: 100 });
    doc.bodies.unshift({
      ...{ id: 'moon', kind: 'planet', name: 'Moon', R: 30, g: 5, parent: 'ground' },
      ...{ orbitR: 100, period: 3 },
      terrain: { seed: 1, amp: 0, features: [{ at: 0, w: 1, h: 20 }] },
    });
    doc.pads.push({ body: 'moon', at: 180 });
    // A gate on the moon's path, a quarter of a lap on from its start above the planet.
    doc.wormholes = [{ a: { x: 100, y: 0 }, b: { x: 2000, y: 2000 } }];
    const good = parsed(doc);
    const system = compileSystem(good);
    expect(system.bodies.map((body) => body.id)).toEqual(['ground', 'moon']);
    const issues = issuesOf(good);
    const at = (code: IssueCode): (readonly (string | number)[])[] =>
      withCode(issues, code).map((item) => item.path);
    // The later body as written is the planet, though it compiles first.
    expect(at('bodies-overlap')).toEqual([['bodies', 1]]);
    expect(withCode(issues, 'bodies-overlap')[0].message).toMatch(/^Ground .* Moon\./);
    expect(at('radius-exceeded')).toContainEqual(['bodies', 0]);
    expect(at('terrain-kink')).toEqual([['bodies', 0, 'terrain']]);
    expect(at('rail-speed')).toEqual([['bodies', 0]]);
    expect(at('rail-accel')).toEqual([['pads', 2]]);
    // The moon's own period times its swing past the gate, not the planet's lack of one.
    const gate = withCode(issues, 'gate-in-body');
    expect(gate.map((item) => item.path)).toEqual([['wormholes', 0, 'a']]);
    expect(gate[0].message).toMatch(/^Moon /);
    expect(gate[0].time).toBeCloseTo(0.75, 9);
  });
});

describe('speedBound', () => {
  it('is a fall into every well, a full tank and twice the fastest rail, on home', () => {
    const system = compileSystem(HOME);
    const pip = system.bodies[0];
    const terrain = pip.terrain;
    if (terrain === null) throw new Error('Pip is a planet');
    const well = (2 * 72 * 115 * 115) / (terrain.minR + CONFIG.lander.hullRadius);
    // A full tank adds thrust times its seconds: 750 u/s.
    expect(CONFIG.lander.thrust * CONFIG.lander.fuel).toBe(750);
    expect(speedBound(system, CONFIG)).toBeCloseTo(Math.sqrt(well) + 750, 9);
  });

  it('takes a rail speed up the whole chain, as a size, and leaves anchors out', () => {
    const system = compileSystem(nestedMoonsDoc());
    // Speck rides three rails: its own, Mini's (which runs backwards) and Moon's.
    const rail = (45 * 2 * Math.PI) / 2.4 + (110 * 2 * Math.PI) / 7.5 + (400 * 2 * Math.PI) / 44;
    let well = 0;
    for (const body of system.bodies) {
      if (body.terrain === null) throw new Error('every body here is a planet');
      well += (2 * body.mu) / (body.terrain.minR + CONFIG.lander.hullRadius);
    }
    expect(speedBound(system, CONFIG)).toBeCloseTo(Math.sqrt(well) + 750 + 2 * rail, 9);

    // An anchor flung round the planet is no body a lander can be thrown by.
    const still = copy(ROUND);
    still.bodies.push({ id: 'pivot', kind: 'anchor', x: 600, y: 0 });
    const flung = copy(ROUND);
    flung.bodies.push({ id: 'pivot', kind: 'anchor', parent: 'ground', orbitR: 600, period: 4 });
    expect(speedBound(compileSystem(parsed(flung)), CONFIG)).toBe(
      speedBound(compileSystem(parsed(still)), CONFIG),
    );
  });

  it('falls into a star down to its kill radius', () => {
    const system = compileSystem(starDoc({ kind: 'sun', R: 60, g: 400 }));
    const killR = CONFIG.hazard.starKillFrac * 60;
    expect(speedBound(system, CONFIG)).toBeCloseTo(Math.sqrt((2 * 400 * 60 * 60) / killR) + 750, 9);
  });
});

describe('the config', () => {
  it('compiles with the config it is given and judges by its thresholds', () => {
    const config = deriveConfig(CONFIG, { validate: { bodyGap: 400 } });
    const result = validateSystem(BUSY, config);
    expect(result.system?.configHash).toBe(configHash(config));
    expect(withCode(result.issues, 'bodies-overlap').length).toBeGreaterThan(0);
  });

  it('leaves the document as it was', () => {
    const doc = copy(BUSY);
    const before = serialiseSystem(doc);
    validateSystem(doc);
    expect(serialiseSystem(doc)).toBe(before);
  });
});

describe('loadSystem', () => {
  const raw = (doc: SystemDoc): unknown => JSON.parse(serialiseSystem(doc));

  it('gives the document, the compiled system and any lesser issues', () => {
    const result = loadSystem(raw(HOME));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc).toEqual(HOME);
    expect(result.system.id).toBe('home');
    expect(result.issues).toEqual([]);
  });

  it('is ok with warnings', () => {
    const doc = copy(BUSY);
    bodyOf(doc, 'moon').period = 25;
    const result = loadSystem(raw(doc));
    expect(result.ok).toBe(true);
    expect(result.issues.map((item) => item.code)).toEqual(['rail-accel']);
  });

  it.each([
    ['schema', { ...(raw(HOME) as object), radius: 0 }, ['radius']],
    ['schema-too-new', { ...(raw(HOME) as object), schema: 2 }, ['schema']],
  ] as const)('refuses a document that does not parse (%s)', (code, document, path) => {
    const result = loadSystem(document);
    expect(result.ok).toBe(false);
    expect(result.issues.map((item) => [item.code, item.path])).toEqual([[code, path]]);
  });

  it('reports placement and an empty zone from the parser, at their paths', () => {
    const document = raw(BUSY) as { bodies: Record<string, unknown>[] };
    document.bodies[2].parent = 'home';
    const terrain = { seed: 1, zones: [{ from: 10, to: 10, type: 'dust' }] };
    document.bodies[0].terrain = terrain;
    const result = loadSystem(document);
    expect(result.ok).toBe(false);
    expect(result.issues.map((item) => [item.code, item.path])).toEqual([
      ['zone-empty', ['bodies', 0, 'terrain', 'zones', 0]],
      ['placement', ['bodies', 2]],
    ]);
  });

  it('refuses a system with a reference error, and one with an error in stage 2', () => {
    const broken = copy(BUSY);
    broken.pads[0].body = 'nowhere';
    expect(loadSystem(raw(broken)).ok).toBe(false);
    const overlapping = copy(BUSY);
    fix(bodyOf(overlapping, 'sol'), 150, 0);
    const result = loadSystem(raw(overlapping));
    expect(result.ok).toBe(false);
    expect(result.issues.map((item) => item.code)).toContain('bodies-overlap');
  });
});

describe('hasErrors', () => {
  const make = (severity: Issue['severity']): Issue => ({
    severity,
    code: 'schema',
    message: 'm',
    path: [],
  });

  it('is true exactly when an issue is an error', () => {
    expect(hasErrors([])).toBe(false);
    expect(hasErrors([make('warning'), make('info')])).toBe(false);
    expect(hasErrors([make('info'), make('error')])).toBe(true);
  });
});
