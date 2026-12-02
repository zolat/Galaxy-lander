import { describe, expect, it } from 'vitest';
import { bodiesAt, createBodies } from '../../src/core/bodies';
import { CONFIG, configHash, DEFAULT_TUNING, deriveConfig } from '../../src/core/config';
import type { Config } from '../../src/core/config';
import { DEG, PI, TAU } from '../../src/core/maths';
import type { BodyDoc, PlanetDoc, SystemDoc } from '../../src/core/schema';
import { serialiseSystem } from '../../src/core/serialise';
import { bodyIndex, compileSystem, padHalfDeg } from '../../src/core/system';
import { buildTerrain, isLiquid, segmentAt, surfaceRadius } from '../../src/core/terrain';
import type { AutoZone } from '../../src/core/terrain';
import { BodyKind, Surface } from '../../src/core/types';
import type { Body, System, Terrain } from '../../src/core/types';
import {
  compileFile,
  FIXTURE_FILES,
  GAME_SYSTEM_FILES,
  hashSystem,
  HELPER_PAD_AT,
  HELPER_PAD2_AT,
  HOME_FILE,
  nestedMoonsDoc,
  onePlanetDoc,
  parsed,
  planetDocs,
  railDoc,
  readSystemDoc,
  STAR_PAD_DISTANCE,
  starDoc,
  SYSTEM_FILES,
  terrainBreaches,
} from './helpers';

/*
 * System compile (lifted from Planet Golf's level compile tests, its M1 core contract D.2), apart
 * from the rails, which are in bodies.test.ts. The pads take the place of the tee, the hole, the
 * green and the cup.
 *
 * Expected values are worked out here from the document with plain Math, not read back from the
 * compiler. Where a check needs a planet's surface it builds one itself with `buildTerrain`,
 * which has its own tests.
 */

const tc = CONFIG.terrain;

/** A unit vector for a compass angle in degrees, by the definition: 0 is up, clockwise. */
const compassDir = (deg: number): { x: number; y: number } => ({
  x: Math.sin((deg * Math.PI) / 180),
  y: -Math.cos((deg * Math.PI) / 180),
});

const planetOf = (system: System, i: number): Body & { terrain: Terrain } => {
  const body = system.bodies[i];
  const terrain = body.terrain;
  if (terrain === null) throw new Error(`body ${body.id} has no terrain`);
  return { ...body, terrain };
};

const idsOf = (system: System): string[] => system.bodies.map((body) => body.id);

const docBody = (doc: SystemDoc, id: string): BodyDoc => {
  const body = doc.bodies.find((candidate) => candidate.id === id);
  if (body === undefined) throw new Error(`no body "${id}" in the document`);
  return body;
};

const docPlanet = (doc: SystemDoc, id: string): PlanetDoc => {
  const body = docBody(doc, id);
  if (body.kind !== 'planet') throw new Error(`"${id}" is not a planet`);
  return body;
};

/** Every object and array reachable from `value`, with its path. Typed arrays are not entered. */
const containersIn = (value: unknown, path: string): [path: string, container: object][] => {
  if (typeof value !== 'object' || value === null || ArrayBuffer.isView(value)) return [];
  return [
    [path, value],
    ...Object.entries(value).flatMap(([key, child]) => containersIn(child, `${path}.${key}`)),
  ];
};

const typedArraysIn = (value: unknown): ArrayBufferView[] => {
  if (typeof value !== 'object' || value === null) return [];
  if (ArrayBuffer.isView(value)) return [value];
  return Object.values(value).flatMap(typedArraysIn);
};

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

/** A small system with one body of each kind, for the checks that are about one field. */
const mixedDoc = (): SystemDoc =>
  parsed({
    schema: 1,
    id: 'mixed',
    name: 'Mixed',
    bodies: [
      {
        id: 'home',
        kind: 'planet',
        name: 'Home',
        R: 100,
        g: 240,
        x: -300,
        y: 40,
        atmo: { h: 80, drag: 1.5 },
        terrain: { seed: 7 },
      },
      { id: 'sol', kind: 'sun', name: 'Sol', R: 60, g: 400, x: 500, y: -100 },
      { id: 'maw', kind: 'blackhole', name: 'The Maw', R: 36, g: 4600, x: 900, y: 600 },
      { id: 'pivot', kind: 'anchor', x: 0, y: 700 },
      {
        id: 'moon',
        kind: 'planet',
        name: 'Moon',
        R: 40,
        g: 150,
        parent: 'pivot',
        orbitR: 200,
        period: -30,
        phase: 135,
        look: 'ice',
        terrain: { seed: 8, amp: 1.5, base: 'rock' },
      },
    ],
    pads: [
      { body: 'home', at: 200 },
      { body: 'moon', at: 45 },
    ],
    wormholes: [
      { a: { x: -700, y: -600 }, b: { x: 1200, y: -500 } },
      { a: { x: -100, y: 1500 }, b: { x: 300, y: -1400 } },
    ],
    radius: 3000,
  });

/** The pad zones a planet of `doc` gets: `pad.halfWidth` of arc either side, in authored order. */
const autoZonesFor = (doc: SystemDoc, planet: PlanetDoc, config: Config): AutoZone[] =>
  doc.pads
    .filter((pad) => pad.body === planet.id)
    .map((pad) => ({
      surface: Surface.pad,
      centre: pad.at,
      halfWidth: (config.pad.halfWidth / planet.R) * (180 / Math.PI),
    }));

/** A planet's surface built straight from its document, with the compiler's defaults. */
const terrainFor = (doc: SystemDoc, planet: PlanetDoc, config: Config = CONFIG): Terrain =>
  buildTerrain(
    planet.R,
    {
      seed: planet.terrain.seed,
      amp: planet.terrain.amp ?? config.terrain.defaultAmpFrac * planet.R,
      base: Surface[planet.terrain.base ?? 'rock'],
      zones: (planet.terrain.zones ?? []).map(({ from, to, type }) => ({
        from,
        to,
        surface: Surface[type],
      })),
      features: planet.terrain.features ?? [],
    },
    autoZonesFor(doc, planet, config),
    config,
  );

describe('system files as the tests see them', () => {
  it('finds the home system and the two fixtures', () => {
    expect(GAME_SYSTEM_FILES).toEqual(['src/systems/home.json']);
    expect(HOME_FILE).toBe('src/systems/home.json');
    expect(FIXTURE_FILES).toEqual([
      'tests/fixtures/systems/fx-moon.json',
      'tests/fixtures/systems/fx-surfaces.json',
    ]);
    expect(SYSTEM_FILES).toEqual([...GAME_SYSTEM_FILES, ...FIXTURE_FILES]);
  });

  it('says which file failed when one does not load', () => {
    expect(() => readSystemDoc('package.json')).toThrow(/package\.json could not be/);
    expect(() => readSystemDoc('src/systems/no-such-system.json')).toThrow(/no-such-system/);
  });
});

describe('compileSystem', () => {
  describe('body order', () => {
    it.each(SYSTEM_FILES)('keeps the authored order of %s, which is parents first', (file) => {
      const doc = readSystemDoc(file);
      expect(idsOf(compileSystem(doc))).toEqual(doc.bodies.map((body) => body.id));
    });

    it('puts every parent ahead of its children and leaves the rest in authored order', () => {
      const doc = nestedMoonsDoc();
      const [hub, moon, mini, speck] = doc.bodies;
      const far: BodyDoc = { id: 'far', kind: 'anchor', x: 900, y: 900 };
      const sun: BodyDoc = { id: 'sun', kind: 'sun', name: 'Sun', R: 60, g: 300, x: -900, y: 0 };
      doc.bodies = [speck, far, mini, moon, sun, hub];

      // Each pass takes the first body whose parent is placed: far, sun and hub have none, then
      // moon, mini and speck each become free in turn.
      const system = compileSystem(parsed(doc));
      expect(idsOf(system)).toEqual(['far', 'sun', 'hub', 'moon', 'mini', 'speck']);
      expect(system.bodies.map((body) => body.parent)).toEqual([-1, -1, -1, 2, 3, 4]);
      expect(system.pads.map((pad) => pad.body)).toEqual([2, 3]);
      expect(system.planets).toEqual([2, 3, 4, 5]);
      expect(system.stars).toEqual([1]);
    });

    it('compiles the same bodies whatever order they were authored in', () => {
      const doc = nestedMoonsDoc();
      const reversed = nestedMoonsDoc();
      reversed.bodies.reverse();
      expect(hashSystem(compileSystem(parsed(reversed)))).toBe(hashSystem(compileSystem(doc)));
    });

    it.each(SYSTEM_FILES)('gives every child in %s a parent with a lower index', (file) => {
      const system = compileFile(file);
      system.bodies.forEach((body, i) => {
        expect(body.parent).toBeGreaterThanOrEqual(-1);
        expect(body.parent).toBeLessThan(i);
      });
    });
  });

  describe('references that do not resolve', () => {
    const broken: [what: string, message: RegExp, breakIt: (doc: SystemDoc) => void][] = [
      [
        'two bodies with one id',
        /two bodies share the id "sol"/,
        (doc) => {
          docBody(doc, 'maw').id = 'sol';
        },
      ],
      [
        'a parent that is not in the system',
        /"moon" orbits "nowhere", which is not a body/,
        (doc) => {
          docBody(doc, 'moon').parent = 'nowhere';
        },
      ],
      [
        'a body that orbits itself',
        /the parents of "moon" form a cycle/,
        (doc) => {
          docBody(doc, 'moon').parent = 'moon';
        },
      ],
      [
        'two bodies that orbit each other',
        /the parents of "pivot", "moon" form a cycle/,
        (doc) => {
          const pivot = docBody(doc, 'pivot');
          delete pivot.x;
          delete pivot.y;
          Object.assign(pivot, { parent: 'moon', orbitR: 300, period: 20 });
        },
      ],
      [
        'a pad on a body that is not in the system',
        /pad 0 is on "nowhere", which is not a body/,
        (doc) => {
          doc.pads[0].body = 'nowhere';
        },
      ],
      [
        'a pad on a sun',
        /pad 1 is on "sol", which is not a planet/,
        (doc) => {
          doc.pads[1].body = 'sol';
        },
      ],
      [
        'a pad on a black hole',
        /pad 0 is on "maw", which is not a planet/,
        (doc) => {
          doc.pads[0].body = 'maw';
        },
      ],
      [
        'a pad on an anchor',
        /pad 1 is on "pivot", which is not a planet/,
        (doc) => {
          doc.pads[1].body = 'pivot';
        },
      ],
    ];

    it('compiles the document these cases start from', () => {
      expect(idsOf(compileSystem(mixedDoc()))).toEqual(['home', 'sol', 'maw', 'pivot', 'moon']);
    });

    it.each(broken)('throws RangeError on %s', (_what, message, breakIt) => {
      const doc = mixedDoc();
      breakIt(doc);
      // Each of these still parses: the schema checks one value at a time, not how they join up.
      const checked = parsed(doc);
      expect(() => compileSystem(checked)).toThrow(RangeError);
      expect(() => compileSystem(checked)).toThrow(message);
    });

    it('names every body of a cycle, and those that hang off it', () => {
      const doc = nestedMoonsDoc();
      // hub now orbits mini, which orbits moon, which orbits hub. speck orbits mini.
      const hub = docBody(doc, 'hub');
      delete hub.x;
      delete hub.y;
      Object.assign(hub, { parent: 'mini', orbitR: 500, period: 90 });
      expect(() => compileSystem(parsed(doc))).toThrow(
        /the parents of "hub", "moon", "mini", "speck" form a cycle/,
      );
    });

    const misplaced: [what: string, change: (body: BodyDoc) => void][] = [
      [
        'no placement at all',
        (body) => {
          delete body.x;
          delete body.y;
        },
      ],
      [
        'only half a position',
        (body) => {
          delete body.y;
        },
      ],
      [
        'a position and an orbit',
        (body) => {
          Object.assign(body, { parent: 'home', orbitR: 300, period: 20 });
        },
      ],
      [
        'a position and a stray phase',
        (body) => {
          body.phase = 90;
        },
      ],
    ];

    // The schema refuses these, so they can only come from a document that was never parsed.
    it.each(misplaced)('throws RangeError on a body with %s', (_what, change) => {
      const doc = mixedDoc();
      change(docBody(doc, 'sol'));
      expect(() => compileSystem(doc)).toThrow(RangeError);
      expect(() => compileSystem(doc)).toThrow(
        /body "sol" must be placed either by x and y, or by/,
      );
    });

    it('throws RangeError on an orbit with no radius or no period', () => {
      for (const key of ['orbitR', 'period'] as const) {
        const doc = mixedDoc();
        delete docBody(doc, 'moon')[key];
        expect(() => compileSystem(doc)).toThrow(/body "moon" must be placed either/);
      }
    });

    it('throws RangeError on more bodies than the step can hold in one set', () => {
      const doc = mixedDoc();
      const small = deriveConfig(CONFIG, { sim: { maxBodies: 4 }, limits: { bodiesMax: 4 } });
      expect(() => compileSystem(doc, small)).toThrow(RangeError);
      expect(() => compileSystem(doc, small)).toThrow(/at most 4 bodies, and this one has 5/);
      const enough = deriveConfig(CONFIG, { sim: { maxBodies: 5 }, limits: { bodiesMax: 5 } });
      expect(compileSystem(doc, enough).bodies).toHaveLength(5);
    });

    it('holds the most bodies a system file may have', () => {
      const doc = mixedDoc();
      while (doc.bodies.length < CONFIG.limits.bodiesMax) {
        const k = doc.bodies.length;
        doc.bodies.push({ id: `extra-${k}`, kind: 'anchor', x: 100 * k, y: -2000 });
      }
      expect(compileSystem(parsed(doc)).bodies).toHaveLength(CONFIG.limits.bodiesMax);
    });
  });

  describe('defaults', () => {
    it('fills every optional field that the document leaves out', () => {
      const doc = mixedDoc();
      const system = compileSystem(doc);
      expect(system.bodies[0].look).toBe('terra');

      // No amp, base, zones or features on Home: noise of defaultAmpFrac of R on plain rock.
      const home = docPlanet(doc, 'home');
      expect(home.terrain).toEqual({ seed: 7 });
      const expected = buildTerrain(
        100,
        { seed: 7, amp: tc.defaultAmpFrac * 100, base: Surface.rock, zones: [], features: [] },
        autoZonesFor(doc, home, CONFIG),
        CONFIG,
      );
      expect(planetOf(system, 0).terrain).toEqual(expected);
      const painted = planetOf(system, 0).terrain.runs.map((run) => run.surface);
      expect(painted.sort()).toEqual([Surface.pad, Surface.rock]);
    });

    it('keeps what the document does say, even when it says nothing much', () => {
      const doc = mixedDoc();
      const home = docPlanet(doc, 'home');
      home.look = 'ocean';
      home.terrain.amp = 0;
      const system = compileSystem(parsed(doc));
      expect(system.bodies[0].look).toBe('ocean');
      // Noise of 0 is a round planet, not the default noise: only the pad is shaped, and a pad
      // on a circle changes nothing.
      const t = planetOf(system, 0).terrain;
      expect(t.minR).toBe(100);
      expect(t.maxR).toBe(100);
    });

    it('reads an optional key set to undefined as one that is not there', () => {
      // A document built in code can carry such keys, and parsing keeps them (contract E.1).
      const bare = mixedDoc();
      delete bare.wormholes;
      const bareHome = docPlanet(bare, 'home');
      delete bareHome.atmo;
      delete docBody(bare, 'moon').phase;
      delete docPlanet(bare, 'moon').look;
      delete docPlanet(bare, 'moon').terrain.amp;
      delete docPlanet(bare, 'moon').terrain.base;

      const spelt = mixedDoc();
      Object.assign(spelt, { wormholes: undefined });
      Object.assign(docPlanet(spelt, 'home'), { atmo: undefined, look: undefined });
      Object.assign(docPlanet(spelt, 'home').terrain, {
        amp: undefined,
        base: undefined,
        zones: undefined,
        features: undefined,
      });
      Object.assign(docBody(spelt, 'home'), { parent: undefined, orbitR: undefined });
      Object.assign(docBody(spelt, 'home'), { period: undefined, phase: undefined });
      Object.assign(docBody(spelt, 'moon'), { x: undefined, y: undefined, phase: undefined });
      Object.assign(docPlanet(spelt, 'moon'), { look: undefined, atmo: undefined });
      Object.assign(docPlanet(spelt, 'moon').terrain, { amp: undefined, base: undefined });

      const checked = parsed(spelt);
      expect(Object.keys(checked)).toContain('wormholes');
      expect(Object.keys(docBody(checked, 'moon'))).toContain('x');
      expect(hashSystem(compileSystem(checked))).toBe(hashSystem(compileSystem(parsed(bare))));
    });

    it('starts an orbiting body with no phase at compass 0: straight above its parent', () => {
      const doc = mixedDoc();
      delete docBody(doc, 'moon').phase;
      const system = compileSystem(parsed(doc));
      const moon = system.bodies[4];
      // Compass 0 is up, which is the canvas angle -PI / 2. The proof of concept read a missing
      // phase as canvas angle 0, to the right.
      expect(moon.phase).toBe(-PI / 2);

      const state = createBodies(system);
      bodiesAt(system, DEFAULT_TUNING, 0, state);
      expect(state[4 * 4] - state[4 * 3]).toBeCloseTo(0, 9);
      expect(state[4 * 4 + 1] - state[4 * 3 + 1]).toBeCloseTo(-200, 9);
    });

    it('reads a phase of 0 the same as no phase', () => {
      const without = mixedDoc();
      delete docBody(without, 'moon').phase;
      const zero = mixedDoc();
      docBody(zero, 'moon').phase = 0;
      expect(hashSystem(compileSystem(parsed(zero)))).toBe(
        hashSystem(compileSystem(parsed(without))),
      );
    });
  });

  describe('system fields', () => {
    it('copies the id, name and radius', () => {
      const system = compileSystem(mixedDoc());
      expect(system).toMatchObject({ id: 'mixed', name: 'Mixed', radius: 3000 });
    });

    it('lists planets and stars by index, in order', () => {
      const system = compileSystem(mixedDoc());
      expect(system.planets).toEqual([0, 4]);
      expect(system.stars).toEqual([1, 2]);
      expect(system.pads.map((pad) => pad.body)).toEqual([0, 4]);
    });

    it('turns the pad angles from compass degrees into radians', () => {
      const system = compileSystem(mixedDoc());
      expect(system.pads[0].angle).toBe((200 - 90) * DEG);
      expect(system.pads[1].angle).toBe((45 - 90) * DEG);
      // Compass 200 is a little past straight down, on the left: down is +y on the canvas.
      expect(Math.cos(system.pads[0].angle)).toBeCloseTo(compassDir(200).x, 12);
      expect(Math.sin(system.pads[0].angle)).toBeCloseTo(compassDir(200).y, 12);
      expect(compassDir(200).y).toBeGreaterThan(0);
      expect(compassDir(200).x).toBeLessThan(0);
    });

    it('is moving exactly when a body orbits', () => {
      expect(compileSystem(mixedDoc()).moving).toBe(true);
      expect(compileSystem(onePlanetDoc({ R: 100, g: 240 })).moving).toBe(false);
      const moving = SYSTEM_FILES.filter((file) => compileFile(file).moving);
      expect(moving).toEqual(['tests/fixtures/systems/fx-moon.json']);
    });

    it('carries the hash of the config it was compiled with', () => {
      expect(compileSystem(mixedDoc()).configHash).toBe(configHash(CONFIG));
      expect(compileSystem(mixedDoc()).configHash).toBe(DEFAULT_TUNING.configHash);
      const other = deriveConfig(CONFIG, { stranded: { airborne: 20 } });
      expect(compileSystem(mixedDoc(), other).configHash).toBe(configHash(other));
      expect(configHash(other)).not.toBe(configHash(CONFIG));
    });

    it('flattens wormhole pairs into gates that name each other', () => {
      const system = compileSystem(mixedDoc());
      expect(system.gates).toEqual([
        { x: -700, y: -600, partner: 1 },
        { x: 1200, y: -500, partner: 0 },
        { x: -100, y: 1500, partner: 3 },
        { x: 300, y: -1400, partner: 2 },
      ]);
      system.gates.forEach((gate, k) => {
        expect(gate.partner).toBe(k ^ 1);
        expect(system.gates[gate.partner].partner).toBe(k);
      });
      expect(compileSystem(onePlanetDoc({ R: 100, g: 240 })).gates).toEqual([]);
    });
  });

  describe('body fields', () => {
    const system = compileSystem(mixedDoc());
    const [home, sol, maw, pivot, moon] = system.bodies;

    it('gives a planet its mass, its softening and its surface', () => {
      expect(home).toMatchObject({
        id: 'home',
        name: 'Home',
        kind: BodyKind.planet,
        look: 'terra',
        parent: -1,
        x: -300,
        y: 40,
        orbitR: 0,
        omega: 0,
        phase: 0,
        moves: false,
        R: 100,
        mu: 240 * 100 * 100,
        soft2: (CONFIG.gravity.softFrac * 100) ** 2,
        killR: 0,
      });
      expect(home.terrain).not.toBeNull();
      expect(home.maxR).toBe(planetOf(system, 0).terrain.maxR);
      expect(home.maxR).toBeGreaterThan(100);
    });

    it('gives a planet with an atmosphere its top, its inverse height and its drag', () => {
      expect(home.atmoTop).toBe(180);
      expect(home.atmoInvH).toBe(1 / 80);
      expect(home.atmoDrag).toBe(1.5);
    });

    it('gives a body without an atmosphere zeros, so the step skips it', () => {
      for (const body of [sol, maw, pivot, moon]) {
        expect([body.atmoTop, body.atmoInvH, body.atmoDrag]).toEqual([0, 0, 0]);
      }
    });

    it('gives a star a kill radius and no surface', () => {
      expect(sol).toMatchObject({
        id: 'sol',
        name: 'Sol',
        kind: BodyKind.sun,
        look: '',
        x: 500,
        y: -100,
        R: 60,
        mu: 400 * 60 * 60,
        soft2: (CONFIG.gravity.softFrac * 60) ** 2,
        killR: CONFIG.hazard.starKillFrac * 60,
        maxR: 60,
        terrain: null,
        moves: false,
      });
      expect(maw).toMatchObject({
        name: 'The Maw',
        kind: BodyKind.blackhole,
        mu: 4600 * 36 * 36,
        killR: CONFIG.hazard.starKillFrac * 36,
        maxR: 36,
        terrain: null,
      });
      // The kill radius of contract H.1's black hole.
      expect(maw.killR).toBeCloseTo(33.12, 12);
    });

    it('gives an anchor a place and nothing else', () => {
      expect(pivot).toEqual({
        id: 'pivot',
        name: '',
        kind: BodyKind.anchor,
        look: '',
        parent: -1,
        x: 0,
        y: 700,
        orbitR: 0,
        omega: 0,
        phase: 0,
        moves: false,
        R: 0,
        mu: 0,
        soft2: 0,
        killR: 0,
        maxR: 0,
        atmoTop: 0,
        atmoInvH: 0,
        atmoDrag: 0,
        terrain: null,
      });
    });

    it('gives an orbiting body its parent, radius, signed rate and start angle', () => {
      expect(moon).toMatchObject({
        id: 'moon',
        kind: BodyKind.planet,
        look: 'ice',
        parent: 3,
        x: 0,
        y: 0,
        orbitR: 200,
        omega: TAU / -30,
        phase: (135 - 90) * DEG,
        moves: true,
        R: 40,
        mu: 150 * 40 * 40,
      });
      expect(moon.omega).toBeLessThan(0);
    });

    it('gives a massless planet a mu of 0', () => {
      const pad = compileSystem(starDoc({ kind: 'sun', R: 60, g: 300 })).bodies[1];
      expect(pad.mu).toBe(0);
      expect(pad.terrain).not.toBeNull();
    });

    it('marks every body under an orbiting body as moving', () => {
      const nested = compileSystem(nestedMoonsDoc());
      expect(nested.bodies.map((body) => body.moves)).toEqual([false, true, true, true]);
    });

    it('reads the softening and the kill radius from the config it is given', () => {
      const config = deriveConfig(CONFIG, {
        gravity: { softFrac: 0.25 },
        hazard: { starKillFrac: 0.8 },
      });
      const other = compileSystem(mixedDoc(), config);
      expect(other.bodies[0].soft2).toBe(25 * 25);
      expect(other.bodies[1].soft2).toBe(15 * 15);
      expect(other.bodies[1].killR).toBe(0.8 * 60);
      expect(other.bodies[2].killR).toBe(0.8 * 36);
      // The default config gives other numbers, so this is not a pass by coincidence.
      expect(sol.soft2).toBe(30 * 30);
      expect(sol.killR).not.toBe(other.bodies[1].killR);
    });

    it('gives every body the same fields in the same order', () => {
      const keys = Object.keys(pivot);
      for (const body of system.bodies) expect(Object.keys(body)).toEqual(keys);
    });
  });

  describe('terrain', () => {
    describe.each(SYSTEM_FILES)('%s', (file) => {
      const doc = readSystemDoc(file);
      const system = compileFile(file);

      it('builds each planet from its document, the defaults, and its pads', () => {
        expect(system.planets.length).toBe(planetDocs(doc).length);
        for (const i of system.planets) {
          const body = planetOf(system, i);
          const expected = terrainFor(doc, docPlanet(doc, body.id));
          expect(body.terrain, body.id).toEqual(expected);
        }
      });

      it('gives a terrain to planets and to nothing else', () => {
        system.bodies.forEach((body, i) => {
          expect(body.terrain !== null, body.id).toBe(body.kind === BodyKind.planet);
          expect(system.planets.includes(i), body.id).toBe(body.kind === BodyKind.planet);
          const star = body.kind === BodyKind.sun || body.kind === BodyKind.blackhole;
          expect(system.stars.includes(i), body.id).toBe(star);
        });
      });

      it('keeps the terrain guarantees: flats level, banks up, beds down', () => {
        for (const i of system.planets) {
          const body = planetOf(system, i);
          expect(terrainBreaches(body.terrain, body.R), body.id).toEqual([]);
        }
      });

      it('has every pad on pad ground, and pad ground only where there is a pad', () => {
        for (const pad of system.pads) {
          const t = planetOf(system, pad.body).terrain;
          expect(t.surf[segmentAt(t, pad.angle)]).toBe(Surface.pad);
        }
        for (const i of system.planets) {
          const surfaces = new Set(planetOf(system, i).terrain.surf);
          const hasPad = system.pads.some((pad) => pad.body === i);
          expect(surfaces.has(Surface.pad), system.bodies[i].id).toBe(hasPad);
        }
      });

      it('stays inside the kink the contact code is proved for', () => {
        for (const i of system.planets) {
          const t = planetOf(system, i).terrain;
          expect(t.maxConcaveKink / DEG).toBeLessThan(CONFIG.contact.maxConcaveKinkDeg);
          expect(t.minR).toBeGreaterThanOrEqual(CONFIG.validate.minDepthFrac * system.bodies[i].R);
        }
      });
    });

    it('checked something: the files hold flats, banks and beds', () => {
      let flats = 0;
      let pads = 0;
      let rims = 0;
      let beds = 0;
      let planets = 0;
      for (const file of SYSTEM_FILES) {
        const system = compileFile(file);
        pads += system.pads.length;
        for (const i of system.planets) {
          planets += 1;
          for (const run of planetOf(system, i).terrain.runs) {
            if (run.surface === Surface.pad) flats += 1;
            if (isLiquid(run.surface)) {
              rims += 2;
              beds += run.count - 1;
            }
          }
        }
      }
      expect(planets).toBe(4);
      // One flat per pad: no two pads in the files share one.
      expect(pads).toBe(5);
      expect(flats).toBe(pads);
      expect(rims).toBe(4);
      expect(beds).toBeGreaterThanOrEqual(50);
    });

    it('reports a breach when a guarantee is broken', () => {
      // Guards the check above against passing on anything: a pad with one vertex lifted, a
      // bank pushed under and a bed raised must each be reported.
      const system = compileFile('tests/fixtures/systems/fx-surfaces.json');
      const body = planetOf(system, 0);
      const t = body.terrain;
      const water = t.runs.find((run) => run.surface === Surface.water);
      const pad = t.runs.find((run) => run.surface === Surface.pad);
      if (water === undefined || pad === undefined) throw new Error('fixture has changed');
      const withVertex = (v: number, r: number): Terrain => {
        const radii = Float64Array.from(t.r as Float64Array);
        radii[v] = r;
        return { ...t, r: radii };
      };
      expect(terrainBreaches(t, body.R)).toEqual([]);
      expect(terrainBreaches(withVertex(pad.first + 1, t.r[pad.first] + 1e-9), body.R)).toEqual([
        `pad run at ${pad.first}: vertex ${pad.first + 1} is off level`,
      ]);
      expect(terrainBreaches(withVertex(water.first, body.R + 0.5), body.R)).toEqual([
        `water run at ${water.first}: rim ${water.first} is under the bank`,
      ]);
      expect(terrainBreaches(withVertex(water.first + 2, body.R - 0.5), body.R)).toEqual([
        `water run at ${water.first}: bed ${water.first + 2} is too shallow`,
      ]);
    });

    it('reports runs that do not describe the painted surfaces', () => {
      // The other half of the guard: each way the run list can disagree with the surfaces.
      const system = compileFile('tests/fixtures/systems/fx-surfaces.json');
      const body = planetOf(system, 0);
      const t = body.terrain;
      const n = t.n;
      // The longest stretch of plain rock: nothing is shaped by it, so a change to its run
      // breaks no other guarantee and each breach shows up alone.
      const k = t.runs.reduce(
        (best, run, i) =>
          run.surface === Surface.rock && run.count > t.runs[best].count ? i : best,
        t.runs.findIndex((run) => run.surface === Surface.rock),
      );
      const run = t.runs[k];
      expect(run.surface).toBe(Surface.rock);
      expect(run.count).toBeGreaterThan(10);
      const name = `rock run at ${run.first}`;
      const withRuns = (...replacement: Terrain['runs'][number][]): Terrain => ({
        ...t,
        runs: [...t.runs.slice(0, k), ...replacement, ...t.runs.slice(k + 1)],
      });

      const repainted: Terrain = {
        ...t,
        surf: t.surf.map((surface, i) => (i === (run.first + 5) % n ? Surface.ice : surface)),
      };
      expect(terrainBreaches(repainted, body.R)).toEqual([`${name}: segment 5 is another surface`]);

      const short = withRuns({ ...run, count: run.count - 1 });
      expect(terrainBreaches(short, body.R)).toEqual([
        `${name}: a gap follows it`,
        `the runs cover ${n - 1} of ${n} segments`,
      ]);

      const split = withRuns(
        { ...run, count: 4 },
        { ...run, first: (run.first + 4) % n, count: run.count - 4 },
      );
      expect(terrainBreaches(split, body.R)).toEqual([`${name}: it should be one with the next`]);
    });

    it('sizes a pad by arc length, and does not cap it in degrees', () => {
      /** Segments whose middle is within `halfDeg` of compass `at`, counted one by one. */
      const segmentsWithin = (t: Terrain, at: number, halfDeg: number): number => {
        let count = 0;
        for (let i = 0; i < t.n; i++) {
          const compass = (((i + 0.5) / t.n) * 360 + 90) % 360;
          const apart = Math.abs(compass - at);
          if (Math.min(apart, 360 - apart) <= halfDeg) count += 1;
        }
        return count;
      };
      const countOf = (t: Terrain, run: number): number => t.runs[run].count;
      const padRunIndex = (t: Terrain, at: number): number => {
        const seg = segmentAt(t, ((at - 90) * Math.PI) / 180);
        return t.runs.findIndex(
          (run) => run.surface === Surface.pad && (seg - run.first + t.n) % t.n < run.count,
        );
      };

      // On R 100 a pad spans 22 u each side: 12.6 degrees.
      const big = planetOf(compileSystem(onePlanetDoc({ R: 100, g: 72 })), 0).terrain;
      const half = (CONFIG.pad.halfWidth / 100) * (180 / Math.PI);
      expect(half).toBeCloseTo(12.61, 2);
      expect(padHalfDeg(100, CONFIG)).toBe(CONFIG.pad.halfWidth / 100 / DEG);
      for (const at of [HELPER_PAD_AT, HELPER_PAD2_AT]) {
        expect(countOf(big, padRunIndex(big, at))).toBe(segmentsWithin(big, at, half));
        // In arc length that is 44 u, to within a segment.
        const seg = (TAU * 100) / big.n;
        expect(
          Math.abs(countOf(big, padRunIndex(big, at)) * seg - 2 * CONFIG.pad.halfWidth),
        ).toBeLessThan(seg);
      }

      // On R 20 a 22 u half-width is 63 degrees, and it is not capped: the validator's
      // pad-too-wide refuses such a system.
      const small = planetOf(compileSystem(onePlanetDoc({ R: 20, g: 72 })), 0).terrain;
      const smallHalf = (CONFIG.pad.halfWidth / 20) * (180 / Math.PI);
      expect(smallHalf).toBeGreaterThan(60);
      const painted = small.surf.filter((surface) => surface === Surface.pad).length;
      expect(painted).toBe(
        segmentsWithin(small, HELPER_PAD_AT, smallHalf) +
          segmentsWithin(small, HELPER_PAD2_AT, smallHalf),
      );
    });

    it('makes two pads that overlap one flat, which both pads name', () => {
      const doc = onePlanetDoc({ R: 100, g: 72 });
      doc.pads[0].at = 100;
      const system = compileSystem(parsed(doc));
      const t = planetOf(system, 0).terrain;
      // 10 degrees apart, inside a pad's 12.6 either side: one run of pad.
      expect(t.runs.filter((run) => run.surface === Surface.pad)).toHaveLength(1);
      expect(system.pads[0].run).toBe(system.pads[1].run);
    });

    it('reads its numbers from the config it is given', () => {
      const doc = mixedDoc();
      const coarse = deriveConfig(CONFIG, { terrain: { sampleSpacing: 7.2, defaultAmpFrac: 0.1 } });
      const system = compileSystem(doc, coarse);
      const body = planetOf(system, 0);
      expect(body.terrain.n).toBe(96);
      expect(planetOf(compileSystem(doc), 0).terrain.n).toBe(175);
      const expected = terrainFor(doc, docPlanet(doc, 'home'), coarse);
      expect(body.terrain).toEqual(expected);
      // Noise of a tenth of the radius, where the default config gives 4.5 u.
      expect(body.terrain.maxR - body.terrain.minR).toBeGreaterThan(9);
    });

    it('sizes the pads from the config it is given', () => {
      // A 30 u pad on Home (R 100), and on the moon (R 40) 43 degrees each side.
      const doc = mixedDoc();
      const config = deriveConfig(CONFIG, { pad: { halfWidth: 30 } });
      const system = compileSystem(doc, config);
      const segmentsOf = (t: Terrain): number =>
        t.surf.filter((painted) => painted === Surface.pad).length;

      const home = planetOf(system, 0).terrain;
      expect(home).toEqual(terrainFor(doc, docPlanet(doc, 'home'), config));
      const homeArc = (segmentsOf(home) / home.n) * TAU * 100;
      expect(Math.abs(homeArc - 60)).toBeLessThan((TAU * 100) / home.n);

      const moon = planetOf(system, 4).terrain;
      expect(moon).toEqual(terrainFor(doc, docPlanet(doc, 'moon'), config));
      const moonArc = (segmentsOf(moon) / moon.n) * TAU * 40;
      expect(Math.abs(moonArc - 60)).toBeLessThan((TAU * 40) / moon.n);
    });
  });

  describe('pads', () => {
    describe.each(SYSTEM_FILES)('%s', (file) => {
      const doc = readSystemDoc(file);
      const system = compileFile(file);

      it('has one record per authored pad, in order, each with its index', () => {
        expect(system.pads.map((pad) => pad.index)).toEqual(doc.pads.map((_, i) => i));
        system.pads.forEach((pad, i) => {
          expect(system.bodies[pad.body].id).toBe(doc.pads[i].body);
          expect(pad.angle).toBe((doc.pads[i].at - 90) * DEG);
        });
      });

      it.each(doc.pads.map((_, i) => i))('puts pad %i at its angle, on its level flat', (i) => {
        const pad = system.pads[i];
        const t = planetOf(system, pad.body).terrain;
        const out = compassDir(doc.pads[i].at);
        const r = Math.hypot(pad.x, pad.y);
        expect(pad.nx).toBeCloseTo(out.x, 12);
        expect(pad.ny).toBeCloseTo(out.y, 12);
        expect(Math.hypot(pad.nx, pad.ny)).toBeCloseTo(1, 15);
        expect(pad.x / r).toBeCloseTo(out.x, 12);
        expect(pad.y / r).toBeCloseTo(out.y, 12);
        expect(r).toBeCloseTo(surfaceRadius(t, pad.angle), 9);
        // The flat is level, so that height is the radius of every one of its vertices.
        expect(r).toBeCloseTo(t.r[pad.run.first], 9);
        for (let k = 0; k <= pad.run.count; k++) {
          expect(t.r[(pad.run.first + k) % t.n]).toBe(t.r[pad.run.first]);
        }
      });

      it.each(doc.pads.map((_, i) => i))('gives pad %i the run of pad under its angle', (i) => {
        const pad = system.pads[i];
        const t = planetOf(system, pad.body).terrain;
        expect(pad.run.surface).toBe(Surface.pad);
        expect(t.runs).toContain(pad.run);
        const seg = segmentAt(t, pad.angle);
        expect((seg - pad.run.first + t.n) % t.n).toBeLessThan(pad.run.count);
        // The run is the pad's whole zone: about pad.halfWidth of arc either side.
        const seg0 = (TAU * system.bodies[pad.body].R) / t.n;
        expect(Math.abs(pad.run.count * seg0 - 2 * CONFIG.pad.halfWidth)).toBeLessThan(seg0);
      });

      it.each(doc.pads.map((_, i) => i))(
        'puts pad %i on the surface, to within the sag of one segment',
        (i) => {
          const pad = system.pads[i];
          const t = planetOf(system, pad.body).terrain;
          const r = Math.hypot(pad.x, pad.y);
          // Where the ray from the body centre through the pad crosses the segment under it.
          const k = segmentAt(t, pad.angle);
          const ex = t.x[k + 1] - t.x[k];
          const ey = t.y[k + 1] - t.y[k];
          const groundR = (t.x[k] * ey - t.y[k] * ex) / (pad.nx * ey - pad.ny * ex);
          // The vertices of the flat are on a circle and the segment between two of them is a
          // chord, so the ground under the point is lower by at most the chord's sag.
          const sag = r * (1 - Math.cos(Math.PI / t.n));
          expect(r - groundR).toBeGreaterThanOrEqual(-1e-9);
          expect(r - groundR).toBeLessThanOrEqual(sag + 1e-9);
          expect(sag).toBeLessThan(0.1);
        },
      );
    });

    it('places a pad on a round planet exactly at its radius', () => {
      const system = compileSystem(onePlanetDoc({ R: 100, g: 72 }));
      // The second pad is at compass 90: straight to the right.
      expect(system.pads[1]).toMatchObject({ index: 1, body: 0, angle: 0, x: 100, y: 0 });
      expect(system.pads[1].nx).toBe(1);
      expect(system.pads[1].ny).toBe(0);
    });
  });

  describe('view box', () => {
    /** The disc a body must stay inside the box with: its radius plus its padding. */
    const discOf = (doc: SystemDoc, body: Body): number => {
      const authored = docBody(doc, body.id);
      const atmo = authored.kind === 'planet' ? authored.atmo : undefined;
      return body.R + (atmo === undefined ? CONFIG.view.bodyPad : atmo.h + CONFIG.view.atmoPad);
    };

    /** The box that 720 instants of the system's motion fill, with every disc and gate. */
    const sweptBox = (doc: SystemDoc, system: System, ticks: number): System['view'] => {
      const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      const grow = (x: number, y: number, r: number): void => {
        box.x0 = Math.min(box.x0, x - r);
        box.y0 = Math.min(box.y0, y - r);
        box.x1 = Math.max(box.x1, x + r);
        box.y1 = Math.max(box.y1, y + r);
      };
      const state = createBodies(system);
      for (let k = 0; k < 720; k++) {
        bodiesAt(system, DEFAULT_TUNING, Math.round((k * ticks) / 720), state);
        system.bodies.forEach((body, i) => {
          if (body.kind === BodyKind.anchor) return;
          grow(state[4 * i], state[4 * i + 1], discOf(doc, body));
        });
      }
      for (const gate of system.gates) grow(gate.x, gate.y, CONFIG.view.gatePad);
      return box;
    };

    /** Ticks in one lap of the system's slowest body, or 720 if nothing moves. */
    const slowestLap = (system: System): number => {
      const rates = system.bodies.filter((body) => body.moves).map((body) => Math.abs(body.omega));
      return rates.length === 0 ? 720 : Math.round(TAU / Math.min(...rates) / DEFAULT_TUNING.h);
    };

    /**
     * How far short of a body's extreme the nearest of the 720 instants can fall. A body on one
     * circle is at most half a sampling interval of angle from its extreme, plus half a tick
     * for the rounding of the instant to a tick, and a circle of radius r is r * (1 - cos) short
     * of its top that far from it.
     */
    const samplingSlack = (system: System, ticks: number): number =>
      Math.max(
        0,
        ...system.bodies
          .filter((body) => body.moves)
          .map((body) => {
            const halfStep = (Math.abs(body.omega) * DEFAULT_TUNING.h * (ticks / 720 + 1)) / 2;
            return body.orbitR * (1 - Math.cos(Math.min(halfStep, Math.PI)));
          }),
      );

    const expectInside = (inner: System['view'], outer: System['view']): void => {
      expect(inner.x0).toBeGreaterThanOrEqual(outer.x0 - 1e-9);
      expect(inner.y0).toBeGreaterThanOrEqual(outer.y0 - 1e-9);
      expect(inner.x1).toBeLessThanOrEqual(outer.x1 + 1e-9);
      expect(inner.y1).toBeLessThanOrEqual(outer.y1 + 1e-9);
    };

    describe.each(SYSTEM_FILES)('%s', (file) => {
      const doc = readSystemDoc(file);
      const system = compileFile(file);
      const swept = sweptBox(doc, system, slowestLap(system));

      it('contains every body disc and gate at 720 instants of the slowest lap', () => {
        expectInside(swept, system.view);
      });

      it('is no larger than what the bodies sweep', () => {
        // Each moving body in the files circles a fixed parent and goes all the way round, so
        // it reaches its extreme on each side, and the 720 instants land within the sampling
        // slack of it. A moon of a moon would make the box an outer bound only: this test would
        // then need the system left out, as the nested system is below.
        for (const body of system.bodies) {
          if (body.moves) expect(system.bodies[body.parent].moves, body.id).toBe(false);
        }
        const slack = samplingSlack(system, slowestLap(system)) + 1e-9;
        if (!system.moving) expect(slack).toBe(1e-9);
        // Small against any padding, so a wrong pad or a missed radius cannot hide in it.
        expect(slack).toBeLessThan(CONFIG.view.atmoPad / 2);
        expect(system.view.x0).toBeGreaterThan(swept.x0 - slack);
        expect(system.view.y0).toBeGreaterThan(swept.y0 - slack);
        expect(system.view.x1).toBeLessThan(swept.x1 + slack);
        expect(system.view.y1).toBeLessThan(swept.y1 + slack);
      });
    });

    it('is exactly the padded bodies and gates of a system where nothing moves', () => {
      const doc = mixedDoc();
      doc.bodies = doc.bodies.filter((body) => body.id !== 'moon');
      doc.pads[1].body = 'home';
      doc.pads[1].at = 20;
      const system = compileSystem(parsed(doc));
      // Left: gate a0 at -700 less 50. Right: gate b0 at 1200 plus 50. Top: gate b1 at -1400
      // less 50. Bottom: gate a1 at 1500 plus 50. The anchor at (0, 700) counts for nothing.
      expect(system.view).toEqual({ x0: -750, y0: -1450, x1: 1250, y1: 1550 });
    });

    it('pads a body by bodyPad, or by its atmosphere and atmoPad', () => {
      const bare = compileSystem(onePlanetDoc({ R: 100, g: 240 }));
      expect(bare.view).toEqual({ x0: -150, y0: -150, x1: 150, y1: 150 });
      const hazy = compileSystem(onePlanetDoc({ R: 100, g: 240, atmo: { h: 70, drag: 1 } }));
      expect(hazy.view).toEqual({ x0: -190, y0: -190, x1: 190, y1: 190 });

      const config = deriveConfig(CONFIG, { view: { bodyPad: 10, atmoPad: 5, gatePad: 1 } });
      expect(compileSystem(onePlanetDoc({ R: 100, g: 240 }), config).view.x1).toBe(110);
      const hazyDoc = onePlanetDoc({ R: 100, g: 240, atmo: { h: 70, drag: 1 } });
      expect(compileSystem(hazyDoc, config).view.x1).toBe(175);
    });

    it('centres an orbiting body on its fixed root, out to the whole chain of orbits', () => {
      const system = compileSystem(nestedMoonsDoc());
      // speck: hub at (100, -50), orbits of 400, 110 and 45, radius 20, padding 50.
      const reach = 400 + 110 + 45 + 20 + 50;
      expect(system.view).toEqual({
        x0: 100 - reach,
        y0: -50 - reach,
        x1: 100 + reach,
        y1: -50 + reach,
      });
    });

    it('counts the orbit of an anchor in a chain, though the anchor has no disc of its own', () => {
      // The nested system with its moon swapped for an anchor on the same orbit. The speck still
      // reaches as far from the hub, through the anchor's orbit.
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
      expect(system.bodies[1].kind).toBe(BodyKind.anchor);
      const reach = 400 + 110 + 45 + 20 + 50;
      expect(system.view).toEqual({
        x0: 100 - reach,
        y0: -50 - reach,
        x1: 100 + reach,
        y1: -50 + reach,
      });

      // With the mini and the speck gone, only the hub is left to see: the anchor, orbit and
      // all, adds nothing.
      doc.bodies = doc.bodies.slice(0, 2);
      expect(compileSystem(parsed(doc)).view).toEqual({ x0: -70, y0: -220, x1: 270, y1: 120 });
    });

    it('contains nested moons at 720 instants of the time their orbits take to repeat', () => {
      const doc = nestedMoonsDoc();
      const system = compileSystem(doc);
      // 660 s: 15 laps of the moon, 88 of the mini and 275 of the speck.
      const swept = sweptBox(doc, system, 660 * 120);
      expectInside(swept, system.view);
      // Three orbits seldom line up, so the box is an outer bound here. It is not a wild one.
      expect(swept.x1 - swept.x0).toBeGreaterThan(0.9 * (system.view.x1 - system.view.x0));
    });

    it('leaves an anchor out, however far away it is', () => {
      const doc = onePlanetDoc({ R: 100, g: 240 });
      doc.bodies.push({ id: 'far', kind: 'anchor', x: 50_000, y: 50_000 });
      expect(compileSystem(parsed(doc)).view).toEqual({ x0: -150, y0: -150, x1: 150, y1: 150 });
    });
  });

  describe('result', () => {
    it.each(SYSTEM_FILES)('is frozen all the way down for %s', (file) => {
      const system = compileFile(file);
      const containers = containersIn(system, 'system');
      const thawed = containers.filter(([, container]) => !Object.isFrozen(container));
      expect(thawed.map(([path]) => path)).toEqual([]);
      // The system, its bodies, the lists of indices, the view, and each terrain with its runs.
      expect(containers.length).toBeGreaterThan(10 + system.bodies.length);
    });

    it('refuses a write anywhere', () => {
      const system = compileSystem(mixedDoc());
      const writes: (() => void)[] = [
        () => ((system as { radius: number }).radius = 9),
        () => ((system.pads[0] as { x: number }).x = 9),
        () => ((system.pads as unknown[]).length = 0),
        () => ((system.bodies as Body[])[0] = system.bodies[1]),
        () => (system.bodies as Body[]).push(system.bodies[0]),
        () => ((system.bodies[0] as { mu: number }).mu = 0),
        () => ((system.planets as number[])[0] = 3),
        () => ((system.stars as number[]).length = 0),
        () => ((system.gates[0] as { partner: number }).partner = 0),
        () => ((system.view as { x0: number }).x0 = 0),
        () => ((planetOf(system, 0).terrain as { n: number }).n = 3),
        () => ((planetOf(system, 0).terrain.surf as number[])[0] = Surface.lava),
        () => ((planetOf(system, 0).terrain.runs[0] as { count: number }).count = 0),
      ];
      for (const write of writes) expect(write).toThrow(TypeError);
    });

    it('exposes typed arrays only on terrains, four for each planet', () => {
      // Typed arrays cannot be frozen. They are read-only by type (F64), and hashSystem is how a
      // test proves that nothing wrote to one.
      const system = compileSystem(mixedDoc());
      expect(typedArraysIn(system)).toHaveLength(4 * system.planets.length);
      for (const i of system.planets) {
        const t = planetOf(system, i).terrain;
        for (const values of [t.r, t.x, t.y, t.invLen2])
          expect(values).toBeInstanceOf(Float64Array);
      }
    });

    it('shares nothing with the document', () => {
      const doc = mixedDoc();
      const before = serialiseSystem(doc);
      const system = compileSystem(doc);
      const hash = hashSystem(system);
      const ofDoc = new Set(containersIn(doc, 'doc').map(([, container]) => container));
      const shared = containersIn(system, 'system').filter(([, container]) => ofDoc.has(container));
      expect(shared.map(([path]) => path)).toEqual([]);

      // Nothing in the document was frozen along the way, so it can still be edited.
      doc.radius = 9;
      doc.pads[0].at = 1;
      docBody(doc, 'home').x = 12_345;
      docPlanet(doc, 'moon').terrain.seed = 99;
      doc.wormholes?.pop();
      expect(hashSystem(system)).toBe(hash);
      expect(serialiseSystem(doc)).not.toBe(before);
    });

    it('does not write to the document', () => {
      const doc = deepFreeze(mixedDoc());
      const before = serialiseSystem(doc);
      expect(() => compileSystem(doc)).not.toThrow();
      expect(serialiseSystem(doc)).toBe(before);
    });

    it.each(SYSTEM_FILES)('is the same every time for %s', (file) => {
      expect(hashSystem(compileFile(file))).toBe(hashSystem(compileFile(file)));
    });

    it('differs between any two system files', () => {
      const hashes = SYSTEM_FILES.map((file) => hashSystem(compileFile(file)));
      expect(new Set(hashes).size).toBe(SYSTEM_FILES.length);
    });

    it('holds only finite numbers for every system file', () => {
      const numbersIn = (value: unknown): number[] => {
        if (typeof value === 'number') return [value];
        if (ArrayBuffer.isView(value)) return Array.from(value as Float64Array);
        if (typeof value !== 'object' || value === null) return [];
        return Object.values(value).flatMap(numbersIn);
      };
      for (const file of SYSTEM_FILES) {
        const numbers = numbersIn(compileFile(file));
        expect(numbers.length).toBeGreaterThan(400);
        expect(numbers.filter((value) => !Number.isFinite(value))).toEqual([]);
      }
    });
  });
});

describe('bodyIndex', () => {
  it('finds a body by id in the compiled order', () => {
    const doc = nestedMoonsDoc();
    doc.bodies.reverse();
    const system = compileSystem(parsed(doc));
    expect(bodyIndex(system, 'hub')).toBe(0);
    expect(bodyIndex(system, 'moon')).toBe(1);
    expect(bodyIndex(system, 'mini')).toBe(2);
    expect(bodyIndex(system, 'speck')).toBe(3);
    system.bodies.forEach((body, i) => expect(bodyIndex(system, body.id)).toBe(i));
  });

  it('answers -1 for an id the system does not have', () => {
    const system = compileSystem(mixedDoc());
    expect(bodyIndex(system, 'nowhere')).toBe(-1);
    expect(bodyIndex(system, '')).toBe(-1);
    // Ids are matched whole and as written.
    expect(bodyIndex(system, 'Home')).toBe(-1);
    expect(bodyIndex(system, 'hom')).toBe(-1);
  });
});

describe('test documents built in code', () => {
  it('builds a one-planet system with a pad on the left and one on the right', () => {
    const doc = onePlanetDoc({ R: 120, g: 250 });
    expect(doc.bodies).toEqual([
      {
        id: 'ground',
        kind: 'planet',
        name: 'Ground',
        R: 120,
        g: 250,
        x: 0,
        y: 0,
        terrain: { seed: 1, amp: 0 },
      },
    ]);
    expect([HELPER_PAD_AT, HELPER_PAD2_AT]).toEqual([270, 90]);
    const system = compileSystem(doc);
    expect(system.pads[0].angle).toBe(PI);
    expect(system.pads[1].angle).toBe(0);
    expect([system.pads[1].x, system.pads[1].y]).toEqual([120, 0]);
    expect(system.radius).toBe(5000);
    // A round planet: every vertex at the nominal radius.
    const t = planetOf(system, 0).terrain;
    expect([t.minR, t.maxR]).toEqual([120, 120]);
  });

  it('passes every option of a one-planet system through to the document', () => {
    const doc = onePlanetDoc({
      R: 200,
      g: 400,
      seed: 21,
      amp: 5,
      base: 'rock',
      zones: [{ from: 10, to: 40, type: 'ice' }],
      features: [{ at: 180, w: 5, h: 30 }],
      atmo: { h: 60, drag: 2 },
      radius: 900,
    });
    expect(docPlanet(doc, 'ground')).toMatchObject({
      R: 200,
      g: 400,
      atmo: { h: 60, drag: 2 },
      terrain: {
        seed: 21,
        amp: 5,
        base: 'rock',
        zones: [{ from: 10, to: 40, type: 'ice' }],
        features: [{ at: 180, w: 5, h: 30 }],
      },
    });
    expect(doc.radius).toBe(900);
  });

  it('keeps bare ground 40 u of arc from the pads of a one-planet system', () => {
    // What tests are told to rely on: beyond 40 u the ground is as the terrain spec alone
    // makes it, with no pad or blend. Checked against the same planet with neither.
    for (const R of [120, 200, 400]) {
      const doc = onePlanetDoc({ R, g: 250, seed: 21, amp: 5, base: 'rock' });
      const t = planetOf(compileSystem(doc), 0).terrain;
      const bare = buildTerrain(
        R,
        { seed: 21, amp: 5, base: Surface.rock, zones: [], features: [] },
        [],
        CONFIG,
      );
      let compared = 0;
      for (let v = 0; v < t.n; v++) {
        const compass = ((v / t.n) * 360 + 90) % 360;
        const arcTo = (at: number): number =>
          (Math.min(Math.abs(compass - at), 360 - Math.abs(compass - at)) / 360) * TAU * R;
        if (arcTo(HELPER_PAD_AT) < 40 || arcTo(HELPER_PAD2_AT) < 40) continue;
        expect(t.r[v]).toBe(bare.r[v]);
        compared += 1;
      }
      expect(compared).toBeGreaterThan(t.n / 2);
    }
  });

  it('builds a star with a massless planet 6,000 u away for the pad', () => {
    const doc = starDoc({ kind: 'blackhole', R: 36, g: 4600 });
    const system = compileSystem(doc);
    expect(idsOf(system)).toEqual(['star', 'pad']);
    expect(system.bodies[0]).toMatchObject({ kind: BodyKind.blackhole, x: 0, y: 0, R: 36 });
    expect(system.bodies[0].mu).toBe(4600 * 36 * 36);
    expect(system.bodies[1]).toMatchObject({ kind: BodyKind.planet, x: 6000, y: 0, mu: 0 });
    expect(STAR_PAD_DISTANCE).toBe(6000);
    expect(system.pads.map((pad) => pad.body)).toEqual([1]);
    expect(system.stars).toEqual([0]);
    // The system's radius holds the pad and a lander on it.
    expect(system.radius).toBeGreaterThan(6000 + system.bodies[1].maxR + DEFAULT_TUNING.reach);
    expect(compileSystem(starDoc({ kind: 'sun', R: 60, g: 400 })).bodies[0].kind).toBe(
      BodyKind.sun,
    );
    expect(compileSystem(starDoc({ kind: 'sun', R: 60, g: 400, radius: 700 })).radius).toBe(700);
  });

  it('builds a planet on a rail round an anchor, with fixed numbers unless told otherwise', () => {
    // The defaults are written out here and not read from a system file, so tests that lean on
    // them do not move when a file is retuned.
    const doc = railDoc();
    expect(doc.bodies).toEqual([
      { id: 'pivot', kind: 'anchor', x: 0, y: 0 },
      {
        id: 'moon',
        kind: 'planet',
        name: 'Moon',
        R: 52,
        g: 150,
        parent: 'pivot',
        orbitR: 400,
        period: 44,
        phase: 300,
        terrain: { seed: 9, amp: 2.5, base: 'rock' },
      },
    ]);
    expect(doc.pads).toEqual([
      { body: 'moon', at: HELPER_PAD_AT },
      { body: 'moon', at: HELPER_PAD2_AT },
    ]);
    expect(doc.radius).toBe(5000);

    const system = compileSystem(doc);
    expect(idsOf(system)).toEqual(['pivot', 'moon']);
    expect(system.bodies[0].kind).toBe(BodyKind.anchor);
    expect(system.bodies[1]).toMatchObject({
      parent: 0,
      moves: true,
      orbitR: 400,
      omega: TAU / 44,
    });
    expect(system.pads.map((pad) => pad.body)).toEqual([1, 1]);
    // Only the moon has mass.
    expect(system.bodies.filter((body) => body.mu > 0)).toHaveLength(1);
    // The same rail as the moon fixture's, so a rail test and a fixture agree on it.
    const fixture = compileFile('tests/fixtures/systems/fx-moon.json').bodies[1];
    for (const key of ['orbitR', 'omega', 'phase', 'moves'] as const) {
      expect(system.bodies[1][key], key).toBe(fixture[key]);
    }
  });

  it('passes every option of a planet on a rail through to the document', () => {
    const doc = railDoc({
      R: 60,
      g: 100,
      orbitR: 300,
      period: -20,
      phase: 90,
      seed: 4,
      amp: 0,
      base: 'ice',
      zones: [{ from: 10, to: 40, type: 'dust' }],
      features: [{ at: 180, w: 5, h: 3 }],
      atmo: { h: 30, drag: 2 },
      radius: 900,
    });
    expect(docBody(doc, 'moon')).toEqual({
      id: 'moon',
      kind: 'planet',
      name: 'Moon',
      R: 60,
      g: 100,
      parent: 'pivot',
      orbitR: 300,
      period: -20,
      phase: 90,
      atmo: { h: 30, drag: 2 },
      terrain: {
        seed: 4,
        amp: 0,
        base: 'ice',
        zones: [{ from: 10, to: 40, type: 'dust' }],
        features: [{ at: 180, w: 5, h: 3 }],
      },
    });
    expect(doc.radius).toBe(900);
  });

  it('hands out a fresh document on every call', () => {
    const first = onePlanetDoc({ R: 100, g: 240 });
    first.radius = 9;
    docPlanet(first, 'ground').terrain.seed = 77;
    const second = onePlanetDoc({ R: 100, g: 240 });
    expect(second.radius).toBe(5000);
    expect(docPlanet(second, 'ground').terrain.seed).toBe(1);
  });

  it('refuses to hand out a document a system file could not hold', () => {
    expect(() => onePlanetDoc({ R: 5, g: 240 })).toThrow(/not a system document/);
    expect(() => railDoc({ period: 1 })).toThrow(/not a system document/);
    expect(() => starDoc({ kind: 'sun', R: 60, g: -1 })).toThrow(/not a system document/);
    expect(() => parsed({ schema: 1 })).toThrow(/not a system document/);
  });
});

describe('hashSystem', () => {
  const system = compileSystem(mixedDoc());
  const hash = hashSystem(system);

  /** `system` with one change to its first planet's terrain. */
  const withTerrain = (change: (t: Terrain) => Partial<Terrain>): System => {
    const [home, ...rest] = system.bodies;
    const t = planetOf(system, 0).terrain;
    return { ...system, bodies: [{ ...home, terrain: { ...t, ...change(t) } }, ...rest] };
  };

  it('is eight hex digits', () => {
    expect(hash).toMatch(/^[0-9a-f]{8}$/);
  });

  it('is the same for two systems compiled from the same document', () => {
    expect(hashSystem(compileSystem(mixedDoc()))).toBe(hash);
    // A copy with the same values in other objects hashes the same: it reads values only.
    expect(hashSystem(withTerrain(() => ({})))).toBe(hash);
  });

  it('changes with any numeric field', () => {
    const changed: System[] = [
      { ...system, radius: 3000.0000000001 },
      { ...system, pads: [{ ...system.pads[0], y: system.pads[0].y + 1e-9 }, system.pads[1]] },
      { ...system, view: { ...system.view, x1: system.view.x1 + 1 } },
      { ...system, pads: [{ ...system.pads[0], body: 4 }, system.pads[1]] },
      { ...system, gates: system.gates.slice(0, 2) },
      { ...system, bodies: system.bodies.map((body) => ({ ...body, mu: body.mu + 1 })) },
      { ...system, planets: [0] },
      withTerrain((t) => ({ window: t.window + 1 })),
      withTerrain((t) => ({ maxR: t.maxR + 1e-9 })),
    ];
    const hashes = changed.map(hashSystem);
    for (const other of hashes) expect(other).not.toBe(hash);
    expect(new Set(hashes).size).toBe(changed.length);
  });

  it('changes with one bit of one element of a typed array', () => {
    for (const key of ['r', 'x', 'y', 'invLen2'] as const) {
      const changed = withTerrain((t) => {
        const values = Float64Array.from(t[key] as Float64Array);
        // The next double up: the smallest change a number can take.
        const bits = new BigUint64Array(values.buffer);
        bits[17] += 1n;
        return { [key]: values };
      });
      expect(hashSystem(changed), key).not.toBe(hash);
    }
  });

  it('tells 0 from -0, which compare equal', () => {
    const zero = hashSystem({ ...system, radius: 0 });
    const minusZero = hashSystem({ ...system, radius: -0 });
    expect(minusZero).not.toBe(zero);
  });

  it('changes with a string, a flag and a surface', () => {
    expect(hashSystem({ ...system, name: 'Mixed!' })).not.toBe(hash);
    expect(hashSystem({ ...system, moving: false })).not.toBe(hash);
    expect(hashSystem({ ...system, configHash: '00000000' })).not.toBe(hash);
    const repainted = withTerrain((t) => ({
      surf: t.surf.map((surface, i) => (i === 3 ? Surface.ice : surface)),
    }));
    expect(hashSystem(repainted)).not.toBe(hash);
  });

  it('tells one key from another that holds the same value', () => {
    const { radius, ...rest } = system;
    const renamed = { ...rest, reach: radius } as unknown as System;
    expect(hashSystem(renamed)).not.toBe(hashSystem({ ...rest, radius }));
  });

  it('tells a moved value from the same values in other places', () => {
    const view = system.view;
    const swapped = { ...system, view: { ...view, x0: view.y0, y0: view.x0 } };
    expect(view.x0).not.toBe(view.y0);
    expect(hashSystem(swapped)).not.toBe(hash);
  });
});
