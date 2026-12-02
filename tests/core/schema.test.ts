import { runInNewContext } from 'node:vm';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { z } from 'zod';
import { CONFIG } from '../../src/core/config';
import * as schemaModule from '../../src/core/schema';
import {
  AnchorSchema,
  AtmoSchema,
  BlackHoleSchema,
  FeatureSchema,
  KEY_ORDER,
  PadSchema,
  PlanetSchema,
  PointSchema,
  SunSchema,
  SYSTEM_SCHEMA_VERSION,
  SystemSchema,
  TerrainSchema,
  WormholeSchema,
  ZoneSchema,
  parseSystem,
  systemJsonSchema,
} from '../../src/core/schema';
import type {
  BodyDoc,
  FeatureDoc,
  KeyOrderName,
  PadDoc,
  PlanetDoc,
  SystemDoc,
  TerrainDoc,
  ZoneDoc,
} from '../../src/core/schema';
import { SURFACE_KEYS } from '../../src/core/types';
import type { Issue, IssueCode, LookKey, SurfaceKey } from '../../src/core/types';

/*
 * Documents are built loosely here, as JSON.parse would hand them over, so a test can break one
 * in any way it likes. Every builder returns fresh objects.
 */
type Raw = Record<string, unknown>;
type Path = (string | number)[];

const LIMITS = CONFIG.limits;

const planet = (changes: Raw = {}): Raw => ({
  id: 'pip',
  kind: 'planet',
  name: 'Pip',
  R: 115,
  g: 240,
  x: 0,
  y: 0,
  terrain: { seed: 11 },
  ...changes,
});

/** An orbiting planet. It names `pip` as its parent, so it goes after `planet()`. */
const moon = (changes: Raw = {}): Raw => ({
  id: 'moon',
  kind: 'planet',
  name: 'Moon',
  R: 50,
  g: 150,
  parent: 'pip',
  orbitR: 400,
  period: 44,
  terrain: { seed: 9 },
  ...changes,
});

/** The smallest system that parses: every required key and no optional one. */
const system = (changes: Raw = {}): Raw => ({
  schema: 1,
  id: 'test-system',
  name: 'Test System',
  bodies: [planet()],
  pads: [{ body: 'pip', at: 305 }],
  radius: 900,
  ...changes,
});

/** A system whose body 0 is `planet()` and whose body 1 is the one given. */
const withBody = (body: Raw): Raw => system({ bodies: [planet(), body] });
const withTerrain = (terrain: Raw): Raw => system({ bodies: [planet({ terrain })] });
const withZone = (zone: Raw): Raw => withTerrain({ seed: 11, zones: [zone] });
const withFeature = (feature: Raw): Raw => withTerrain({ seed: 11, features: [feature] });
const withGate = (gate: Raw): Raw => system({ wormholes: [gate] });

const without = (record: Raw, key: string): Raw => {
  const copy = { ...record };
  delete copy[key];
  return copy;
};

const many = <T>(count: number, make: (index: number) => T): T[] =>
  Array.from({ length: count }, (_unused, index) => make(index));

/** A system using every key the format has, on every kind of body. */
const fullSystem = (): Raw =>
  system({
    pads: [
      { body: 'pip', at: 305 },
      { body: 'moon', at: 48 },
    ],
    bodies: [
      { id: 'pivot', kind: 'anchor', x: 0, y: 0 },
      {
        id: 'sol',
        kind: 'sun',
        name: 'Sol',
        R: 85,
        g: 415,
        parent: 'pivot',
        orbitR: 900,
        period: -60,
        phase: 90,
      },
      { id: 'maw', kind: 'blackhole', name: 'The Maw', R: 36, g: 4600, x: 500, y: -500 },
      planet({
        look: 'ocean',
        atmo: { h: 95, drag: 2.2 },
        terrain: {
          seed: 17,
          amp: 5,
          base: 'rock',
          zones: [{ from: 330, to: 55, type: 'water' }],
          features: [{ at: 215, w: 9, h: -6 }],
        },
      }),
      moon({ phase: 300, look: 'moon' }),
    ],
    wormholes: [{ a: { x: -360, y: -340 }, b: { x: 520, y: -330 } }],
  });

/** The issues of a document that must be refused. Every issue is checked for its fixed parts. */
const issuesOf = (result: ReturnType<typeof parseSystem>): readonly Issue[] => {
  if (result.ok) throw new Error('the document was accepted');
  expect(result.issues.length).toBeGreaterThan(0);
  for (const issue of result.issues) {
    expect(issue.severity).toBe('error');
    expect(issue.message).not.toBe('');
    expect(issue.time).toBeUndefined();
  }
  return result.issues;
};

/** Code and path of each issue, which is what a rejection is known by. */
const refusal = (raw: unknown): { code: IssueCode; path: Path }[] =>
  issuesOf(parseSystem(raw)).map(({ code, path }) => ({ code, path: [...path] }));

const accepted = (raw: unknown): boolean => parseSystem(raw).ok;

describe('core schema', () => {
  it('is format version 1', () => {
    expect(SYSTEM_SCHEMA_VERSION).toBe(1);
  });

  describe('parseSystem on a good document', () => {
    it('accepts the smallest system and hands back the same values', () => {
      const result = parseSystem(system());
      expect(result).toStrictEqual({ ok: true, doc: system() });
    });

    it('accepts a system that uses every key, on every kind of body', () => {
      const result = parseSystem(fullSystem());
      expect(result).toStrictEqual({ ok: true, doc: fullSystem() });
    });

    it('never fills a default: the document has the keys it was given and no others', () => {
      const result = parseSystem(system());
      if (!result.ok) throw new Error('refused');
      const [body] = result.doc.bodies;
      expect(Object.keys(result.doc).sort()).toEqual(Object.keys(system()).sort());
      expect(Object.keys(body ?? {}).sort()).toEqual(Object.keys(planet()).sort());
      expect(body?.kind === 'planet' ? body.terrain : null).toStrictEqual({ seed: 11 });
    });

    it('returns a copy that shares nothing with what it was given', () => {
      const raw = system();
      const result = parseSystem(raw);
      if (!result.ok) throw new Error('refused');
      expect(result.doc).not.toBe(raw);
      expect(result.doc.bodies).not.toBe(raw.bodies);
      expect(result.doc.bodies[0]).not.toBe((raw.bodies as Raw[])[0]);
      expect(result.doc.pads[0]).not.toBe((raw.pads as Raw[])[0]);

      result.doc.radius = 1;
      result.doc.bodies.length = 0;
      expect(raw).toStrictEqual(system());
    });

    it('does not change what it was given, even when it refuses it', () => {
      const deepFreeze = (value: unknown): unknown => {
        if (typeof value === 'object' && value !== null) {
          Object.values(value).forEach(deepFreeze);
          Object.freeze(value);
        }
        return value;
      };
      expect(accepted(deepFreeze(fullSystem()))).toBe(true);
      expect(accepted(deepFreeze(system({ radius: 0, extra: 1 })))).toBe(false);
    });

    it('takes values that look like "nothing" at their word', () => {
      // Seed 0 is a seed, g 0 is a massless body, amp 0 is a circle.
      const raw = system({
        bodies: [planet({ g: 0, terrain: { seed: 0, amp: 0, zones: [], features: [] } })],
        wormholes: [],
      });
      expect(parseSystem(raw)).toStrictEqual({ ok: true, doc: raw });
    });

    it('accepts an orbit in either direction', () => {
      expect(accepted(withBody(moon({ period: -44 })))).toBe(true);
    });

    it('treats a key set to undefined as absent', () => {
      expect(accepted(system({ wormholes: undefined }))).toBe(true);
      // An undefined x and y are no placement at all, so the orbit keys stand alone.
      expect(accepted(withBody(moon({ x: undefined, y: undefined })))).toBe(true);
    });

    it('accepts an object with no prototype, as some JSON readers make', () => {
      expect(accepted(Object.assign(Object.create(null), system()))).toBe(true);
    });

    it('accepts a document parsed in another realm, whose objects have their own prototype', () => {
      const foreign: unknown = runInNewContext('JSON.parse(text)', {
        text: JSON.stringify(fullSystem()),
      });
      expect(Object.getPrototypeOf(foreign)).not.toBe(Object.prototype);
      expect(parseSystem(foreign)).toStrictEqual({ ok: true, doc: fullSystem() });
      // The copy that comes back is made of this realm's objects.
      const result = parseSystem(foreign);
      expect(result.ok && Object.getPrototypeOf(result.doc)).toBe(Object.prototype);
    });
  });

  describe('parseSystem reads the version first', () => {
    it.each([
      ['null', null],
      ['undefined', undefined],
      ['a string', '{"schema":1}'],
      ['a number', 1],
      ['a list', [system()]],
      ['an instance of a class', new (class System {})()],
      ['a Map', new Map(Object.entries(system()))],
    ])('refuses %s with one schema issue at the top', (_what, raw) => {
      expect(refusal(raw)).toEqual([{ code: 'schema', path: [] }]);
    });

    it.each([
      ['missing', without(system(), 'schema')],
      ['a string', system({ schema: '1' })],
      ['zero', system({ schema: 0 })],
      ['negative', system({ schema: -1 })],
      ['a fraction', system({ schema: 1.5 })],
      ['NaN', system({ schema: Number.NaN })],
      ['infinite', system({ schema: Number.POSITIVE_INFINITY })],
      ['null', system({ schema: null })],
    ])('refuses a version that is %s with one schema issue', (_what, raw) => {
      expect(refusal(raw)).toEqual([{ code: 'schema', path: ['schema'] }]);
    });

    it('refuses schema 2 as too new, and says nothing else about the file', () => {
      expect(refusal(system({ schema: 2 }))).toEqual([
        { code: 'schema-too-new', path: ['schema'] },
      ]);
      // A newer format may have keys this build has never heard of. They are not reported.
      const fromTheFuture = { schema: 2, title: 'Later', worlds: [] };
      expect(refusal(fromTheFuture)).toEqual([{ code: 'schema-too-new', path: ['schema'] }]);
      const [issue] = issuesOf(parseSystem(fromTheFuture));
      expect(issue?.message).toContain('version 2');
    });

    it('reports a missing version before anything else that is wrong', () => {
      expect(refusal({ radius: 99 })).toEqual([{ code: 'schema', path: ['schema'] }]);
    });
  });

  describe('parseSystem rejections', () => {
    it('refuses terrain with no seed', () => {
      expect(refusal(withTerrain({}))).toEqual([
        { code: 'schema', path: ['bodies', 0, 'terrain', 'seed'] },
      ]);
    });

    it('refuses a planet with no terrain', () => {
      expect(refusal(system({ bodies: [without(planet(), 'terrain')] }))).toEqual([
        { code: 'schema', path: ['bodies', 0, 'terrain'] },
      ]);
    });

    it('refuses a body with no kind: nothing is assumed to be a planet', () => {
      expect(refusal(system({ bodies: [without(planet(), 'kind')] }))).toEqual([
        { code: 'schema', path: ['bodies', 0, 'kind'] },
      ]);
    });

    it('refuses a kind it does not know', () => {
      expect(refusal(system({ bodies: [planet({ kind: 'comet' })] }))).toEqual([
        { code: 'schema', path: ['bodies', 0, 'kind'] },
      ]);
    });

    it.each<[string, Raw, Path]>([
      ['the system', system({ author: 'me' }), []],
      ['a pad', system({ pads: [{ body: 'pip', at: 305, author: 'me' }] }), ['pads', 0]],
      ['a planet', system({ bodies: [planet({ author: 'me' })] }), ['bodies', 0]],
      ['terrain', withTerrain({ seed: 11, author: 'me' }), ['bodies', 0, 'terrain']],
      [
        'a zone',
        withZone({ from: 10, to: 20, type: 'dust', author: 'me' }),
        ['bodies', 0, 'terrain', 'zones', 0],
      ],
      [
        'a feature',
        withFeature({ at: 10, w: 8, h: 10, author: 'me' }),
        ['bodies', 0, 'terrain', 'features', 0],
      ],
      [
        'an atmosphere',
        system({ bodies: [planet({ atmo: { h: 95, drag: 2.2, author: 'me' } })] }),
        ['bodies', 0, 'atmo'],
      ],
      [
        'a wormhole',
        withGate({ a: { x: 0, y: 500 }, b: { x: 0, y: -500 }, author: 'me' }),
        ['wormholes', 0],
      ],
      [
        'a gate',
        withGate({ a: { x: 0, y: 500, author: 'me' }, b: { x: 0, y: -500 } }),
        ['wormholes', 0, 'a'],
      ],
    ])('refuses an unknown key on %s', (_what, raw, path) => {
      expect(refusal(raw)).toEqual([{ code: 'schema', path }]);
      expect(issuesOf(parseSystem(raw))[0]?.message).toContain('author');
    });

    it.each<[string, Raw]>([
      [
        'a sun with terrain',
        { id: 'sol', kind: 'sun', name: 'Sol', R: 85, g: 415, x: 500, y: 0, terrain: { seed: 1 } },
      ],
      [
        'a sun with a look',
        { id: 'sol', kind: 'sun', name: 'Sol', R: 85, g: 415, x: 500, y: 0, look: 'magma' },
      ],
      [
        'a black hole with an atmosphere',
        {
          id: 'maw',
          kind: 'blackhole',
          name: 'Maw',
          R: 36,
          g: 4600,
          x: 500,
          y: 0,
          atmo: { h: 50, drag: 1 },
        },
      ],
      ['an anchor with a name', { id: 'pivot', kind: 'anchor', name: 'Pivot', x: 500, y: 0 }],
      ['an anchor with a radius', { id: 'pivot', kind: 'anchor', R: 50, x: 500, y: 0 }],
    ])('refuses a key that belongs to another kind of body: %s', (_what, body) => {
      expect(refusal(withBody(body))).toEqual([{ code: 'schema', path: ['bodies', 1] }]);
    });

    it('refuses an unknown key even when its value is undefined, as the serialiser does', () => {
      expect(refusal(system({ author: undefined }))).toEqual([{ code: 'schema', path: [] }]);
      expect(refusal(system({ pads: [{ body: 'pip', at: 305, author: undefined }] }))).toEqual([
        { code: 'schema', path: ['pads', 0] },
      ]);
    });

    it('refuses the key "__proto__" in a file, where it is an ordinary unknown key', () => {
      const text = JSON.stringify(system()).replace('{', '{"__proto__":{"radius":1},');
      expect(refusal(JSON.parse(text))).toEqual([{ code: 'schema', path: [] }]);
    });

    it.each(['pad', 'tee', 'green', 'sand'])('refuses an authored %s zone', (type) => {
      expect(refusal(withZone({ from: 10, to: 40, type }))).toEqual([
        { code: 'schema', path: ['bodies', 0, 'terrain', 'zones', 0, 'type'] },
      ]);
    });

    it.each(['pad', 'tee', 'green', 'sand'])('refuses %s as the base surface', (base) => {
      expect(refusal(withTerrain({ seed: 11, base }))).toEqual([
        { code: 'schema', path: ['bodies', 0, 'terrain', 'base'] },
      ]);
    });

    it('refuses a zone whose from equals its to as zone-empty', () => {
      expect(refusal(withZone({ from: 40, to: 40, type: 'dust' }))).toEqual([
        { code: 'zone-empty', path: ['bodies', 0, 'terrain', 'zones', 0] },
      ]);
      // The path names the zone at fault, not the first one.
      const raw = withTerrain({
        seed: 11,
        zones: [
          { from: 10, to: 20, type: 'dust' },
          { from: 0, to: 0, type: 'water' },
        ],
      });
      expect(refusal(raw)).toEqual([
        { code: 'zone-empty', path: ['bodies', 0, 'terrain', 'zones', 1] },
      ]);
    });

    it('accepts a zone that wraps past north', () => {
      expect(accepted(withZone({ from: 330, to: 55, type: 'water' }))).toBe(true);
    });

    it('refuses a body with both placements', () => {
      expect(refusal(withBody(moon({ x: 500, y: 0 })))).toEqual([
        { code: 'placement', path: ['bodies', 1] },
      ]);
    });

    it('refuses a body with neither placement', () => {
      const adrift = without(without(planet({ id: 'adrift' }), 'x'), 'y');
      expect(refusal(withBody(adrift))).toEqual([{ code: 'placement', path: ['bodies', 1] }]);
      const [issue] = issuesOf(parseSystem(withBody(adrift)));
      expect(issue?.message).toContain('none of them');
    });

    it.each<[string, Raw]>([
      ['x without y', without(planet({ id: 'b' }), 'y')],
      ['y without x', without(planet({ id: 'b' }), 'x')],
      ['a parent but no orbitR', without(moon(), 'orbitR')],
      ['a parent but no period', without(moon(), 'period')],
      ['an orbit but no parent', without(moon(), 'parent')],
      ['a fixed position and a phase', planet({ id: 'b', phase: 90 })],
      ['a fixed position and a parent', planet({ id: 'b', parent: 'pip' })],
      ['an orbit and an x', moon({ x: 500 })],
      ['a phase alone', without(without(planet({ id: 'b', phase: 90 }), 'x'), 'y')],
    ])('refuses a body with half a placement: %s', (_what, body) => {
      expect(refusal(withBody(body))).toEqual([{ code: 'placement', path: ['bodies', 1] }]);
    });

    it.each(['sun', 'blackhole', 'anchor'])(
      'checks the placement of a body of kind %s too',
      (kind) => {
        const massive = kind === 'anchor' ? {} : { name: 'Star', R: 60, g: 400 };
        const fixed = { id: 'other', kind, ...massive, x: 500, y: 0 };
        const orbiting = { id: 'other', kind, ...massive, parent: 'pip', orbitR: 600, period: 60 };
        expect(accepted(withBody(fixed))).toBe(true);
        expect(accepted(withBody(orbiting))).toBe(true);
        expect(refusal(withBody({ ...fixed, ...orbiting }))).toEqual([
          { code: 'placement', path: ['bodies', 1] },
        ]);
        expect(refusal(withBody({ id: 'other', kind, ...massive }))).toEqual([
          { code: 'placement', path: ['bodies', 1] },
        ]);
      },
    );

    it('refuses a feature of width 0', () => {
      expect(refusal(withFeature({ at: 90, w: 0, h: 5 }))).toEqual([
        { code: 'schema', path: ['bodies', 0, 'terrain', 'features', 0, 'w'] },
      ]);
    });

    it.each([1.5, 44.0005])('refuses a period of %d', (period) => {
      expect(refusal(withBody(moon({ period })))).toEqual([
        { code: 'schema', path: ['bodies', 1, 'period'] },
      ]);
    });

    it('refuses a seed of 1.5', () => {
      expect(refusal(withTerrain({ seed: 1.5 }))).toEqual([
        { code: 'schema', path: ['bodies', 0, 'terrain', 'seed'] },
      ]);
    });

    it('refuses a 9th body and accepts 8', () => {
      const bodies = (count: number): Raw[] =>
        many(count, (index) => planet({ id: `p${index}`, x: index * 400 }));
      expect(LIMITS.bodiesMax).toBe(8);
      expect(accepted(system({ bodies: bodies(8) }))).toBe(true);
      expect(refusal(system({ bodies: bodies(9) }))).toEqual([
        { code: 'schema', path: ['bodies'] },
      ]);
    });

    it('reports every problem in a document, not only the first', () => {
      const raw = system({
        radius: 0,
        bodies: [
          planet({ R: 5, terrain: { seed: 11, zones: [{ from: 5, to: 5, type: 'dust' }] } }),
        ],
      });
      expect(refusal(raw)).toEqual([
        { code: 'schema', path: ['bodies', 0, 'R'] },
        { code: 'zone-empty', path: ['bodies', 0, 'terrain', 'zones', 0] },
        { code: 'schema', path: ['radius'] },
      ]);
    });

    it('refuses a system with no pads', () => {
      expect(refusal(system({ pads: [] }))).toEqual([{ code: 'schema', path: ['pads'] }]);
      expect(refusal(without(system(), 'pads'))).toEqual([{ code: 'schema', path: ['pads'] }]);
    });

    it('refuses a system with no radius', () => {
      expect(refusal(without(system(), 'radius'))).toEqual([{ code: 'schema', path: ['radius'] }]);
    });

    it.each(['par', 'tee', 'hole', 'hint', 'flyHint', 'fuel', 'bounds'])(
      "refuses Planet Golf's %s key, which a system does not have",
      (key) => {
        expect(refusal(system({ [key]: 1 }))).toEqual([{ code: 'schema', path: [] }]);
      },
    );
  });

  describe('limits, which come from CONFIG.limits', () => {
    interface LimitCase {
      readonly what: string;
      /** The keys of CONFIG.limits that the good and bad values below are worked out from. */
      readonly limits?: readonly (keyof typeof LIMITS)[];
      /** A system with the value under test in place. */
      readonly put: (value: unknown) => Raw;
      readonly path: Path;
      readonly good: readonly unknown[];
      readonly bad: readonly unknown[];
    }

    const text = (length: number): string => 'x'.repeat(length);
    const beyond = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '1', null];
    const angles: Pick<LimitCase, 'good' | 'bad'> = {
      good: [0, 0.5, 359.999],
      bad: [360, -0.001, 720, ...beyond],
    };
    const coords: Pick<LimitCase, 'good' | 'bad'> = {
      good: [-LIMITS.coordMax, 0, LIMITS.coordMax],
      bad: [-LIMITS.coordMax - 1, LIMITS.coordMax + 1, ...beyond],
    };
    const slugs: Pick<LimitCase, 'good' | 'bad'> = {
      good: ['a', 'pip', 'far-side', 'hole-19', text(32)],
      bad: ['', 'Pip', '9lives', '-pip', 'far side', 'far_side', 'café', text(33), 5],
    };
    const zoneTypes = ['rock', 'dust', 'ice', 'rubber', 'water', 'lava'];
    const gate = { x: 0, y: 500 };

    const CASES: readonly LimitCase[] = [
      { what: 'id', put: (id) => system({ id }), path: ['id'], ...slugs },
      {
        what: 'name',
        limits: ['nameMax'],
        put: (name) => system({ name }),
        path: ['name'],
        good: ['A', text(LIMITS.nameMax)],
        bad: ['', text(LIMITS.nameMax + 1), 5],
      },
      {
        what: 'radius',
        limits: ['systemRMax'],
        put: (radius) => system({ radius }),
        path: ['radius'],
        good: [0.001, LIMITS.systemRMax],
        bad: [0, -1, LIMITS.systemRMax + 1, ...beyond],
      },
      {
        what: 'pad body',
        put: (body) => system({ pads: [{ body, at: 305 }] }),
        path: ['pads', 0, 'body'],
        ...slugs,
      },
      {
        what: 'pad at',
        put: (at) => system({ pads: [{ body: 'pip', at }] }),
        path: ['pads', 0, 'at'],
        ...angles,
      },
      {
        what: 'the number of pads',
        limits: ['padsMax'],
        put: (count) => system({ pads: many(Number(count), (i) => ({ body: 'pip', at: i })) }),
        path: ['pads'],
        good: [1, LIMITS.padsMax],
        bad: [0, LIMITS.padsMax + 1],
      },
      {
        what: 'body id',
        put: (id) => system({ bodies: [planet({ id })] }),
        path: ['bodies', 0, 'id'],
        ...slugs,
      },
      {
        what: 'body name',
        limits: ['nameMax'],
        put: (name) => system({ bodies: [planet({ name })] }),
        path: ['bodies', 0, 'name'],
        good: ['P', text(LIMITS.nameMax)],
        bad: ['', text(LIMITS.nameMax + 1)],
      },
      {
        what: 'R',
        limits: ['radiusMin', 'radiusMax'],
        put: (R) => system({ bodies: [planet({ R })] }),
        path: ['bodies', 0, 'R'],
        good: [LIMITS.radiusMin, LIMITS.radiusMax],
        bad: [LIMITS.radiusMin - 0.001, LIMITS.radiusMax + 0.001, 0, -100, ...beyond],
      },
      {
        what: 'g',
        limits: ['gMax'],
        put: (g) => system({ bodies: [planet({ g })] }),
        path: ['bodies', 0, 'g'],
        good: [0, 0.001, LIMITS.gMax],
        bad: [-0.001, LIMITS.gMax + 1, ...beyond],
      },
      {
        what: 'body x',
        limits: ['coordMax'],
        put: (x) => system({ bodies: [planet({ x })] }),
        path: ['bodies', 0, 'x'],
        good: coords.good,
        // Without the null: that is covered by the placement rule, tested above.
        bad: coords.bad.filter((value) => value !== null),
      },
      {
        what: 'body y',
        limits: ['coordMax'],
        put: (y) => system({ bodies: [planet({ y })] }),
        path: ['bodies', 0, 'y'],
        good: coords.good,
        bad: coords.bad.filter((value) => value !== null),
      },
      {
        what: 'parent',
        put: (parent) => withBody(moon({ parent })),
        path: ['bodies', 1, 'parent'],
        ...slugs,
      },
      {
        what: 'orbitR',
        limits: ['orbitRMax'],
        put: (orbitR) => withBody(moon({ orbitR })),
        path: ['bodies', 1, 'orbitR'],
        good: [0.001, LIMITS.orbitRMax],
        bad: [0, -400, LIMITS.orbitRMax + 1, ...beyond],
      },
      {
        what: 'period',
        limits: ['periodMin', 'periodMax', 'periodStep'],
        put: (period) => withBody(moon({ period })),
        path: ['bodies', 1, 'period'],
        good: [
          LIMITS.periodMin,
          -LIMITS.periodMin,
          LIMITS.periodMax,
          -LIMITS.periodMax,
          44,
          44.001,
          -44.001,
          37.5,
          599.999,
          // Every one of these is a whole number of thousandths that binary cannot hold exactly.
          0.001 * 2001,
          2.3,
          4.35,
          8.7,
          1.1 * 3,
          // Rounding at its worst. Of the 598,001 periods the limits allow, none has a count of
          // steps further from whole than 524.305 does: 1.2e-10 off. 512.001 is 5.8e-11 off.
          524.305,
          512.001,
          // Half a millionth of a step off: inside the allowance of one millionth.
          44.0000000005,
          -44.0000000005,
        ],
        bad: [
          0,
          1.5,
          -1.5,
          LIMITS.periodMin - LIMITS.periodStep,
          LIMITS.periodMax + LIMITS.periodStep,
          -LIMITS.periodMax - LIMITS.periodStep,
          44.0005,
          -44.0005,
          44.00001,
          44.000002,
          // Two millionths of a step off: outside the allowance.
          44.000000002,
          -44.000000002,
          ...beyond,
        ],
      },
      {
        what: 'phase',
        put: (phase) => withBody(moon({ phase })),
        path: ['bodies', 1, 'phase'],
        ...angles,
      },
      {
        what: 'look',
        put: (look) => system({ bodies: [planet({ look })] }),
        path: ['bodies', 0, 'look'],
        good: ['terra', 'ocean', 'dust', 'ice', 'moon', 'magma', 'heavy', 'rubber'],
        bad: ['lava', 'Terra', '', 5],
      },
      {
        what: 'atmo.h',
        limits: ['atmoHMin', 'atmoHMax'],
        put: (h) => system({ bodies: [planet({ atmo: { h, drag: 2.2 } })] }),
        path: ['bodies', 0, 'atmo', 'h'],
        good: [LIMITS.atmoHMin, LIMITS.atmoHMax],
        bad: [LIMITS.atmoHMin - 0.001, LIMITS.atmoHMax + 0.001, 0, ...beyond],
      },
      {
        what: 'atmo.drag',
        limits: ['atmoDragMax'],
        put: (drag) => system({ bodies: [planet({ atmo: { h: 95, drag } })] }),
        path: ['bodies', 0, 'atmo', 'drag'],
        good: [0.001, LIMITS.atmoDragMax],
        bad: [0, -1, LIMITS.atmoDragMax + 0.001, ...beyond],
      },
      {
        what: 'seed',
        put: (seed) => withTerrain({ seed }),
        path: ['bodies', 0, 'terrain', 'seed'],
        good: [0, 7, 4294967295],
        bad: [-1, 1.5, 4294967296, ...beyond],
      },
      {
        what: 'amp',
        limits: ['ampMax'],
        put: (amp) => withTerrain({ seed: 11, amp }),
        path: ['bodies', 0, 'terrain', 'amp'],
        good: [0, 2.5, LIMITS.ampMax],
        bad: [-0.001, LIMITS.ampMax + 0.001, ...beyond],
      },
      {
        what: 'base',
        put: (base) => withTerrain({ seed: 11, base }),
        path: ['bodies', 0, 'terrain', 'base'],
        good: zoneTypes,
        bad: ['pad', 'tee', 'green', 'sand', 'grass', '', 3],
      },
      {
        what: 'zone from',
        put: (from) => withZone({ from, to: 200, type: 'dust' }),
        path: ['bodies', 0, 'terrain', 'zones', 0, 'from'],
        ...angles,
      },
      {
        what: 'zone to',
        put: (to) => withZone({ from: 200, to, type: 'dust' }),
        path: ['bodies', 0, 'terrain', 'zones', 0, 'to'],
        ...angles,
      },
      {
        what: 'zone type',
        put: (type) => withZone({ from: 10, to: 40, type }),
        path: ['bodies', 0, 'terrain', 'zones', 0, 'type'],
        good: zoneTypes,
        bad: ['pad', 'tee', 'green', 'sand', 'grass', '', 3],
      },
      {
        what: 'feature at',
        put: (at) => withFeature({ at, w: 8, h: 10 }),
        path: ['bodies', 0, 'terrain', 'features', 0, 'at'],
        ...angles,
      },
      {
        what: 'feature w',
        limits: ['featureWMin', 'featureWMax'],
        put: (w) => withFeature({ at: 90, w, h: 10 }),
        path: ['bodies', 0, 'terrain', 'features', 0, 'w'],
        good: [LIMITS.featureWMin, LIMITS.featureWMax],
        bad: [0, -8, LIMITS.featureWMin - 0.001, LIMITS.featureWMax + 0.001, ...beyond],
      },
      {
        what: 'feature h',
        limits: ['featureHMax'],
        put: (h) => withFeature({ at: 90, w: 8, h }),
        path: ['bodies', 0, 'terrain', 'features', 0, 'h'],
        good: [-LIMITS.featureHMax, 0, LIMITS.featureHMax],
        bad: [-LIMITS.featureHMax - 0.001, LIMITS.featureHMax + 0.001, ...beyond],
      },
      {
        what: 'gate x',
        limits: ['coordMax'],
        put: (x) => withGate({ a: { x, y: 500 }, b: gate }),
        path: ['wormholes', 0, 'a', 'x'],
        ...coords,
      },
      {
        what: 'gate y',
        limits: ['coordMax'],
        put: (y) => withGate({ a: gate, b: { x: 0, y } }),
        path: ['wormholes', 0, 'b', 'y'],
        ...coords,
      },
      {
        what: 'the number of bodies',
        limits: ['bodiesMax'],
        put: (count) => system({ bodies: many(Number(count), (i) => planet({ id: `p${i}` })) }),
        path: ['bodies'],
        good: [1, LIMITS.bodiesMax],
        bad: [0, LIMITS.bodiesMax + 1],
      },
      {
        what: 'the number of zones',
        limits: ['zonesMax'],
        put: (count) =>
          withTerrain({
            seed: 11,
            zones: many(Number(count), (i) => ({ from: i, to: i + 1, type: 'dust' })),
          }),
        path: ['bodies', 0, 'terrain', 'zones'],
        good: [0, LIMITS.zonesMax],
        bad: [LIMITS.zonesMax + 1],
      },
      {
        what: 'the number of features',
        limits: ['featuresMax'],
        put: (count) =>
          withTerrain({ seed: 11, features: many(Number(count), (i) => ({ at: i, w: 8, h: 1 })) }),
        path: ['bodies', 0, 'terrain', 'features'],
        good: [0, LIMITS.featuresMax],
        bad: [LIMITS.featuresMax + 1],
      },
      {
        what: 'the number of wormholes',
        limits: ['wormholesMax'],
        put: (count) =>
          system({
            wormholes: many(Number(count), (i) => ({ a: { x: i, y: 500 }, b: { x: i, y: -500 } })),
          }),
        path: ['wormholes'],
        good: [0, LIMITS.wormholesMax],
        bad: [LIMITS.wormholesMax + 1],
      },
    ];

    it.each(CASES)('$what: accepts what is inside the limits', ({ put, good }) => {
      expect(good.length).toBeGreaterThan(0);
      for (const value of good) {
        expect(parseSystem(put(value)), `value ${String(value)}`).toMatchObject({ ok: true });
      }
    });

    it.each(CASES)('$what: refuses what is outside them, at its own path', ({ put, path, bad }) => {
      expect(bad.length).toBeGreaterThan(0);
      for (const value of bad) {
        expect(refusal(put(value)), `value ${String(value)}`).toEqual([{ code: 'schema', path }]);
      }
    });

    it('has a case for every limit in CONFIG.limits except the dev multiplier cap', () => {
      // devMax bounds the Tuning panel's multipliers, which resolveTuning checks. No system file
      // carries one.
      const covered = new Set(CASES.flatMap((each) => each.limits ?? []));
      const expected = Object.keys(LIMITS).filter((key) => key !== 'devMax');
      expect([...covered].sort()).toEqual(expected.sort());
    });
  });

  describe('issues', () => {
    it('carry the zod message for a zod finding', () => {
      const [issue] = issuesOf(parseSystem(system({ radius: LIMITS.systemRMax + 1 })));
      expect(issue).toEqual({
        severity: 'error',
        code: 'schema',
        message: expect.stringContaining(String(LIMITS.systemRMax)) as string,
        path: ['radius'],
      });
    });

    it('say what is wrong with a period', () => {
      const tooShort = issuesOf(parseSystem(withBody(moon({ period: 1.5 }))))[0]?.message;
      expect(tooShort).toContain(`between ${LIMITS.periodMin} and ${LIMITS.periodMax} seconds`);
      const offStep = issuesOf(parseSystem(withBody(moon({ period: 44.0005 }))))[0]?.message;
      expect(offStep).toContain(`multiple of ${LIMITS.periodStep} seconds`);
    });

    it('name the placement keys a body has', () => {
      const [issue] = issuesOf(parseSystem(withBody(moon({ x: 500 }))));
      expect(issue?.message).toContain('x, parent, orbitR, period');
    });

    it('have paths made of strings and whole numbers only', () => {
      const raw = withZone({ from: 40, to: 40, type: 'dust' });
      for (const issue of issuesOf(parseSystem(raw))) {
        for (const key of issue.path) expect(['string', 'number']).toContain(typeof key);
      }
    });
  });

  describe('KEY_ORDER', () => {
    /** True when `keys` appear in `order`, in that order, with nothing extra. */
    const inOrder = (keys: readonly string[], order: readonly string[]): boolean => {
      let from = 0;
      for (const key of keys) {
        const at = order.indexOf(key, from);
        if (at < 0) return false;
        from = at + 1;
      }
      return true;
    };

    /** Every exported object schema with the key list that orders it. */
    const MEMBERS: readonly [string, KeyOrderName, { readonly shape: object }][] = [
      ['PointSchema', 'point', PointSchema],
      ['PadSchema', 'pad', PadSchema],
      ['AtmoSchema', 'atmo', AtmoSchema],
      ['ZoneSchema', 'zone', ZoneSchema],
      ['FeatureSchema', 'feature', FeatureSchema],
      ['TerrainSchema', 'terrain', TerrainSchema],
      ['PlanetSchema', 'body', PlanetSchema],
      ['SunSchema', 'body', SunSchema],
      ['BlackHoleSchema', 'body', BlackHoleSchema],
      ['AnchorSchema', 'body', AnchorSchema],
      ['WormholeSchema', 'wormhole', WormholeSchema],
      ['SystemSchema', 'system', SystemSchema],
    ];
    const BODY_MEMBERS = MEMBERS.filter(([, name]) => name === 'body');

    it('is the order docs/04 gives', () => {
      expect(KEY_ORDER).toEqual({
        system: ['schema', 'id', 'name', 'bodies', 'pads', 'wormholes', 'radius'],
        body: [
          ...['id', 'kind', 'name', 'R', 'g', 'x', 'y', 'parent', 'orbitR', 'period', 'phase'],
          ...['look', 'atmo', 'terrain'],
        ],
        terrain: ['seed', 'amp', 'base', 'zones', 'features'],
        zone: ['from', 'to', 'type'],
        feature: ['at', 'w', 'h'],
        atmo: ['h', 'drag'],
        pad: ['body', 'at'],
        wormhole: ['a', 'b'],
        point: ['x', 'y'],
      });
    });

    it('is frozen, lists and all', () => {
      expect(Object.isFrozen(KEY_ORDER)).toBe(true);
      for (const list of Object.values(KEY_ORDER)) expect(Object.isFrozen(list)).toBe(true);
    });

    it('names no key twice in one list', () => {
      for (const list of Object.values(KEY_ORDER)) expect(new Set(list).size).toBe(list.length);
    });

    it('the order check itself tells a wrong order from a right one', () => {
      expect(inOrder(['a', 'c'], ['a', 'b', 'c'])).toBe(true);
      expect(inOrder(['c', 'a'], ['a', 'b', 'c'])).toBe(false);
      expect(inOrder(['a', 'd'], ['a', 'b', 'c'])).toBe(false);
      expect(inOrder(['a', 'a'], ['a', 'b', 'c'])).toBe(false);
    });

    it.each(MEMBERS)('%s declares its keys in the order of KEY_ORDER.%s', (_name, list, schema) => {
      expect(inOrder(Object.keys(schema.shape), KEY_ORDER[list])).toBe(true);
    });

    it.each(MEMBERS.filter(([, name]) => name !== 'body'))(
      '%s has exactly the keys of KEY_ORDER.%s',
      (_name, list, schema) => {
        expect(Object.keys(schema.shape)).toEqual(KEY_ORDER[list]);
      },
    );

    it('the four kinds of body have, between them, exactly the keys of KEY_ORDER.body', () => {
      expect(BODY_MEMBERS).toHaveLength(4);
      const union = new Set(BODY_MEMBERS.flatMap(([, , schema]) => Object.keys(schema.shape)));
      expect([...union].sort()).toEqual([...KEY_ORDER.body].sort());
    });

    it('covers every object schema the module exports', () => {
      // A zod schema is an object that can parse. Found by that, not by name, so a schema
      // exported under any name is seen.
      const withShape: string[] = [];
      const withoutShape: string[] = [];
      for (const [name, value] of Object.entries(schemaModule)) {
        if (typeof value !== 'object' || !('safeParse' in value)) continue;
        ('shape' in value ? withShape : withoutShape).push(name);
      }
      expect(withShape.sort()).toEqual(MEMBERS.map(([name]) => name).sort());
      // The one export that is not an object schema: the union of the four kinds of body.
      expect(withoutShape).toEqual(['BodySchema']);
    });
  });

  describe('the authorable surfaces and looks', () => {
    it('zone types are every surface except pad, in surface order', () => {
      const authorable = SURFACE_KEYS.filter((key) => key !== 'pad');
      expect(ZoneSchema.shape.type.options).toEqual(authorable);
      expect(TerrainSchema.shape.base.unwrap().options).toEqual(authorable);
    });

    it('looks are the eight LookKeys', () => {
      const looks: Record<LookKey, true> = {
        terra: true,
        ocean: true,
        dust: true,
        ice: true,
        moon: true,
        magma: true,
        heavy: true,
        rubber: true,
      };
      expect([...PlanetSchema.shape.look.unwrap().options].sort()).toEqual(
        Object.keys(looks).sort(),
      );
    });
  });

  describe('document types', () => {
    it('are inferred from the schemas, with the literal types later steps index by', () => {
      expectTypeOf<SystemDoc['schema']>().toEqualTypeOf<1>();
      expectTypeOf<SystemDoc['bodies']>().toEqualTypeOf<BodyDoc[]>();
      expectTypeOf<SystemDoc['pads']>().toEqualTypeOf<PadDoc[]>();
      expectTypeOf<SystemDoc['radius']>().toEqualTypeOf<number>();
      expectTypeOf<PadDoc>().toEqualTypeOf<{ body: string; at: number }>();
      expectTypeOf<BodyDoc['kind']>().toEqualTypeOf<'planet' | 'sun' | 'blackhole' | 'anchor'>();
      expectTypeOf<Extract<BodyDoc, { kind: 'planet' }>>().toEqualTypeOf<PlanetDoc>();
      expectTypeOf<PlanetDoc['terrain']>().toEqualTypeOf<TerrainDoc>();
      expectTypeOf<PlanetDoc['look']>().toEqualTypeOf<LookKey | undefined>();
      expectTypeOf<TerrainDoc['zones']>().toEqualTypeOf<ZoneDoc[] | undefined>();
      expectTypeOf<TerrainDoc['features']>().toEqualTypeOf<FeatureDoc[] | undefined>();
      expectTypeOf<ZoneDoc['type']>().toEqualTypeOf<Exclude<SurfaceKey, 'pad'>>();
    });

    it('fit what the parsers return', () => {
      expectTypeOf(parseSystem).returns.toEqualTypeOf<schemaModule.ParseResult<SystemDoc>>();
    });
  });

  describe('code from text', () => {
    it('is never built: schemas made and documents parsed without the Function constructor', async () => {
      // zod would otherwise probe for the Function constructor when an object schema is made, and
      // compile each object parser from a string the first time it is used. The module is loaded
      // afresh so its schemas are new and nothing is already compiled.
      const realFunction = globalThis.Function;
      let built = 0;
      // zod keeps the setting in one record for the whole process, and loading the module at the
      // top of this file has already switched it. It goes back to zod's default here, so the fresh
      // load starts where a first load does and has to make the switch itself, ahead of its first
      // schema. A schema reads the setting once, when it is made.
      z.config({ jitless: false });
      globalThis.Function = new Proxy(realFunction, {
        construct(target, args: unknown[]): object {
          built += 1;
          return Reflect.construct(target, args) as object;
        },
        apply(target, self, args: unknown[]): unknown {
          built += 1;
          return Reflect.apply(target, self, args);
        },
      });
      try {
        vi.resetModules();
        const fresh = await import('../../src/core/schema');
        expect(fresh.SystemSchema).not.toBe(SystemSchema);
        expect(z.config().jitless).toBe(true);
        expect(fresh.parseSystem(fullSystem())).toStrictEqual({ ok: true, doc: fullSystem() });
        expect(fresh.parseSystem(system({ radius: 0, extra: 1 })).ok).toBe(false);
        expect(fresh.systemJsonSchema()).toEqual(systemJsonSchema());
        // The counter works: building a function from text is seen.
        expect(built).toBe(0);
        expect(new Function('return 1')).toBeTypeOf('function');
        expect(built).toBe(1);
      } finally {
        globalThis.Function = realFunction;
        z.config({ jitless: true });
      }
    });
  });

  describe('systemJsonSchema', () => {
    interface JsonSchema {
      readonly $schema?: string;
      readonly type?: string;
      readonly const?: unknown;
      readonly required?: readonly string[];
      readonly additionalProperties?: boolean;
      readonly maxItems?: number;
      readonly properties?: Readonly<Record<string, JsonSchema>>;
      readonly items?: JsonSchema;
      readonly oneOf?: readonly JsonSchema[];
    }
    const jsonSchema = systemJsonSchema() as JsonSchema;

    it('describes a strict system object', () => {
      expect(jsonSchema.$schema).toContain('json-schema.org');
      expect(jsonSchema.type).toBe('object');
      expect(jsonSchema.additionalProperties).toBe(false);
      expect(Object.keys(jsonSchema.properties ?? {})).toEqual(KEY_ORDER.system);
      expect(jsonSchema.required).toEqual(['schema', 'id', 'name', 'bodies', 'pads', 'radius']);
      expect(jsonSchema.properties?.schema?.const).toBe(SYSTEM_SCHEMA_VERSION);
    });

    it('lists the four kinds of body, each strict', () => {
      const bodies = jsonSchema.properties?.bodies;
      expect(bodies?.maxItems).toBe(LIMITS.bodiesMax);
      const kinds = bodies?.items?.oneOf ?? [];
      expect(kinds.map((kind) => kind.properties?.kind?.const)).toEqual([
        'planet',
        'sun',
        'blackhole',
        'anchor',
      ]);
      for (const kind of kinds) expect(kind.additionalProperties).toBe(false);
    });

    it('is plain JSON, and a fresh object on every call', () => {
      expect(JSON.parse(JSON.stringify(jsonSchema))).toEqual(jsonSchema);
      expect(systemJsonSchema()).not.toBe(jsonSchema);
      expect(systemJsonSchema()).toEqual(jsonSchema);
    });
  });
});
