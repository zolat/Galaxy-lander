import { describe, expect, it } from 'vitest';
import { hashString } from '../../src/core/rng';
import { parseSystem } from '../../src/core/schema';
import type { SystemDoc } from '../../src/core/schema';
import { serialiseSystem, systemHash } from '../../src/core/serialise';

/** A file's text from its lines: LF between them and one at the end. */
const fileText = (lines: readonly string[]): string => `${lines.join('\n')}\n`;

/**
 * The normative example: the home system as first written. It pins the layout here whatever
 * happens to the system file it was taken from.
 */
const HOME_TEXT = fileText([
  '{',
  '  "schema": 1,',
  '  "id": "home",',
  '  "name": "Home",',
  '  "bodies": [',
  '    {',
  '      "id": "pip",',
  '      "kind": "planet",',
  '      "name": "Pip",',
  '      "R": 115,',
  '      "g": 72,',
  '      "x": 0,',
  '      "y": 0,',
  '      "look": "terra",',
  '      "terrain": {',
  '        "seed": 11,',
  '        "amp": 4,',
  '        "zones": [',
  '          { "from": 8, "to": 22, "type": "dust" }',
  '        ],',
  '        "features": [',
  '          { "at": 350, "w": 8, "h": 10 }',
  '        ]',
  '      }',
  '    }',
  '  ],',
  '  "pads": [',
  '    { "body": "pip", "at": 305 },',
  '    { "body": "pip", "at": 48 }',
  '  ],',
  '  "radius": 600',
  '}',
]);

/** FNV-1a of the text above, worked out apart from this repo's code. */
const HOME_HASH = 'f72bd3d0';

/** The same system as a document, with every object's keys written back to front. */
const home = (): SystemDoc => ({
  radius: 600,
  pads: [
    { at: 305, body: 'pip' },
    { at: 48, body: 'pip' },
  ],
  bodies: [
    {
      terrain: {
        features: [{ h: 10, w: 8, at: 350 }],
        zones: [{ type: 'dust', to: 22, from: 8 }],
        amp: 4,
        seed: 11,
      },
      look: 'terra',
      y: 0,
      x: 0,
      g: 72,
      R: 115,
      name: 'Pip',
      kind: 'planet',
      id: 'pip',
    },
  ],
  name: 'Home',
  id: 'home',
  schema: 1,
});

/** Every key the format has, on every kind of body, in canonical order. */
const everything = (): SystemDoc => ({
  schema: 1,
  id: 'everything',
  name: 'Say "hello"',
  bodies: [
    { id: 'pivot', kind: 'anchor', x: 0, y: 0 },
    {
      id: 'haven',
      kind: 'planet',
      name: 'Haven',
      R: 125,
      g: 250,
      parent: 'pivot',
      orbitR: 210,
      period: -60,
      phase: 270,
      look: 'ocean',
      atmo: { h: 70, drag: 1.6 },
      terrain: {
        seed: 27,
        amp: 2.5,
        base: 'rock',
        zones: [{ from: 300, to: 20, type: 'water' }],
        features: [{ at: 120, w: 12, h: -6 }],
      },
    },
    { id: 'sol', kind: 'sun', name: 'Sol', R: 85, g: 415, x: 700, y: -300 },
    { id: 'maw', kind: 'blackhole', name: 'The Maw', R: 36, g: 4600, x: -800, y: -500 },
    {
      id: 'chip',
      kind: 'planet',
      name: 'Chip',
      R: 60,
      g: 0,
      x: -600,
      y: 60,
      terrain: { seed: 0, amp: 0, base: 'ice' },
    },
  ],
  pads: [
    { body: 'chip', at: 90 },
    { body: 'haven', at: 0 },
  ],
  wormholes: [
    { a: { x: -360, y: -340 }, b: { x: 520, y: -330 } },
    { a: { x: 0.5, y: 900 }, b: { x: -0.25, y: -900 } },
  ],
  radius: 1450,
});

const EVERYTHING_TEXT = fileText([
  '{',
  '  "schema": 1,',
  '  "id": "everything",',
  '  "name": "Say \\"hello\\"",',
  '  "bodies": [',
  '    { "id": "pivot", "kind": "anchor", "x": 0, "y": 0 },',
  '    {',
  '      "id": "haven",',
  '      "kind": "planet",',
  '      "name": "Haven",',
  '      "R": 125,',
  '      "g": 250,',
  '      "parent": "pivot",',
  '      "orbitR": 210,',
  '      "period": -60,',
  '      "phase": 270,',
  '      "look": "ocean",',
  '      "atmo": { "h": 70, "drag": 1.6 },',
  '      "terrain": {',
  '        "seed": 27,',
  '        "amp": 2.5,',
  '        "base": "rock",',
  '        "zones": [',
  '          { "from": 300, "to": 20, "type": "water" }',
  '        ],',
  '        "features": [',
  '          { "at": 120, "w": 12, "h": -6 }',
  '        ]',
  '      }',
  '    },',
  '    { "id": "sol", "kind": "sun", "name": "Sol", "R": 85, "g": 415, "x": 700, "y": -300 },',
  '    { "id": "maw", "kind": "blackhole", "name": "The Maw", "R": 36, "g": 4600, "x": -800, "y": -500 },',
  '    {',
  '      "id": "chip",',
  '      "kind": "planet",',
  '      "name": "Chip",',
  '      "R": 60,',
  '      "g": 0,',
  '      "x": -600,',
  '      "y": 60,',
  '      "terrain": { "seed": 0, "amp": 0, "base": "ice" }',
  '    }',
  '  ],',
  '  "pads": [',
  '    { "body": "chip", "at": 90 },',
  '    { "body": "haven", "at": 0 }',
  '  ],',
  '  "wormholes": [',
  '    {',
  '      "a": { "x": -360, "y": -340 },',
  '      "b": { "x": 520, "y": -330 }',
  '    },',
  '    {',
  '      "a": { "x": 0.5, "y": 900 },',
  '      "b": { "x": -0.25, "y": -900 }',
  '    }',
  '  ],',
  '  "radius": 1450',
  '}',
]);

/** A small valid system, for tests that change one thing. */
const small = (): SystemDoc => ({
  schema: 1,
  id: 'small',
  name: 'Small',
  bodies: [
    { id: 'pip', kind: 'planet', name: 'Pip', R: 115, g: 72, x: 0, y: 0, terrain: { seed: 11 } },
  ],
  pads: [{ body: 'pip', at: 305 }],
  radius: 600,
});

const SMALL_TEXT = fileText([
  '{',
  '  "schema": 1,',
  '  "id": "small",',
  '  "name": "Small",',
  '  "bodies": [',
  '    {',
  '      "id": "pip",',
  '      "kind": "planet",',
  '      "name": "Pip",',
  '      "R": 115,',
  '      "g": 72,',
  '      "x": 0,',
  '      "y": 0,',
  '      "terrain": { "seed": 11 }',
  '    }',
  '  ],',
  '  "pads": [',
  '    { "body": "pip", "at": 305 }',
  '  ],',
  '  "radius": 600',
  '}',
]);

/** A document the types would refuse, for tests of what the writer does with one. */
const broken = (doc: unknown): SystemDoc => doc as SystemDoc;

/** `small()` with its one planet changed. The planet is loosely typed so a test can break it. */
const withPlanet = (changes: Record<string, unknown>): SystemDoc => {
  const doc = small();
  return broken({ ...doc, bodies: [{ ...doc.bodies[0], ...changes }] });
};

const deepFreeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
};

/** The text written for one value, found in the line that holds its key. */
const written = (text: string, key: string): string => {
  const line = text.split('\n').find((candidate) => candidate.trimStart().startsWith(`"${key}": `));
  if (line === undefined) throw new Error(`no line for the key ${key}`);
  return line.trimStart().slice(`"${key}": `.length).replace(/,$/, '');
};

describe('core serialise', () => {
  describe('serialiseSystem', () => {
    it('writes the normative example byte for byte', () => {
      expect(serialiseSystem(home())).toBe(HOME_TEXT);
    });

    it('writes every key the format has, on every kind of body', () => {
      expect(serialiseSystem(everything())).toBe(EVERYTHING_TEXT);
    });

    it('writes the smallest system, with nothing added', () => {
      expect(serialiseSystem(small())).toBe(SMALL_TEXT);
    });

    it('orders keys by the format, not by how the document was built', () => {
      const reversed = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(reversed);
        if (typeof value !== 'object' || value === null) return value;
        return Object.fromEntries(
          Object.entries(value)
            .reverse()
            .map(([key, item]) => [key, reversed(item)]),
        );
      };
      expect(Object.keys(reversed(everything()) as object)[0]).toBe('radius');
      expect(serialiseSystem(broken(reversed(everything())))).toBe(EVERYTHING_TEXT);
    });

    it('keeps the order of lists: bodies, zones, features, wormholes', () => {
      const doc = everything();
      doc.bodies.reverse();
      doc.wormholes?.reverse();
      const text = serialiseSystem(doc);
      expect(text).not.toBe(EVERYTHING_TEXT);
      expect(text.indexOf('"chip"')).toBeLessThan(text.indexOf('"pivot"'));
      expect(text.indexOf('"x": 0.5')).toBeLessThan(text.indexOf('"x": -360'));
      const back = parseSystem(JSON.parse(text));
      expect(back).toStrictEqual({ ok: true, doc });
    });

    it('reads back as the same document', () => {
      for (const doc of [home(), everything(), small()]) {
        const text = serialiseSystem(doc);
        expect(JSON.parse(text)).toEqual(doc);
        const parsed = parseSystem(JSON.parse(text));
        if (!parsed.ok) throw new Error('refused');
        expect(serialiseSystem(parsed.doc)).toBe(text);
      }
    });

    it('does not touch the document it is given', () => {
      expect(serialiseSystem(deepFreeze(everything()))).toBe(EVERYTHING_TEXT);
    });

    describe('present keys', () => {
      it('writes an authored value that equals the default, and adds none that is absent', () => {
        // The compiler would default each of these to the value given, so they change nothing
        // about the system. They are in the document, so they are in the file.
        const doc = small();
        doc.wormholes = [];
        const [body] = doc.bodies;
        if (body?.kind !== 'planet') throw new Error('not a planet');
        body.look = 'terra';
        body.terrain.base = 'rock';
        body.terrain.zones = [];
        body.terrain.features = [];
        const text = serialiseSystem(doc);
        expect(written(text, 'wormholes')).toBe('[]');
        expect(written(text, 'look')).toBe('"terra"');
        expect(written(text, 'base')).toBe('"rock"');
        expect(written(text, 'zones')).toBe('[]');
        expect(written(text, 'features')).toBe('[]');

        for (const key of ['wormholes', 'look', 'base', 'zones', 'features']) {
          expect(SMALL_TEXT).not.toContain(`"${key}"`);
        }
      });

      it('skips a key whose value is undefined, as if it were absent', () => {
        const doc = small();
        doc.wormholes = undefined;
        expect(serialiseSystem(doc)).toBe(SMALL_TEXT);
        expect(serialiseSystem(withPlanet({ look: undefined, atmo: undefined }))).toBe(SMALL_TEXT);
      });

      it('writes only keys the document itself has, not ones it inherits', () => {
        const gates = [{ a: { x: 0, y: 500 }, b: { x: 0, y: -500 } }];
        const inheriting: unknown = Object.assign(Object.create({ wormholes: gates }), small());
        expect((inheriting as SystemDoc).wormholes).toBe(gates);
        expect(serialiseSystem(broken(inheriting))).toBe(SMALL_TEXT);
      });
    });

    describe('unknown keys', () => {
      const doc = small();
      const [body] = doc.bodies;
      const terrain = { seed: 11 };
      const zone = { from: 10, to: 40, type: 'dust' };
      const feature = { at: 10, w: 8, h: 10 };
      const gates = { a: { x: 0, y: 500 }, b: { x: 0, y: -500 } };

      it.each<[string, unknown]>([
        ['the system', { ...doc, author: 'me' }],
        ['a pad', { ...doc, pads: [{ ...doc.pads[0], author: 'me' }] }],
        ['a body', { ...doc, bodies: [{ ...body, author: 'me' }] }],
        [
          'an atmosphere',
          { ...doc, bodies: [{ ...body, atmo: { h: 70, drag: 1, author: 'me' } }] },
        ],
        ['terrain', { ...doc, bodies: [{ ...body, terrain: { ...terrain, author: 'me' } }] }],
        [
          'a zone',
          {
            ...doc,
            bodies: [{ ...body, terrain: { ...terrain, zones: [{ ...zone, author: 'me' }] } }],
          },
        ],
        [
          'a feature',
          {
            ...doc,
            bodies: [
              { ...body, terrain: { ...terrain, features: [{ ...feature, author: 'me' }] } },
            ],
          },
        ],
        ['a wormhole', { ...doc, wormholes: [{ ...gates, author: 'me' }] }],
        ['a gate', { ...doc, wormholes: [{ ...gates, a: { x: 0, y: 500, author: 'me' } }] }],
      ])('throws on a key that %s does not have', (_what, bad) => {
        expect(() => serialiseSystem(broken(bad))).toThrow(RangeError);
        expect(() => serialiseSystem(broken(bad))).toThrow(/"author"/);
      });

      it('throws on an unknown key even when its value is undefined', () => {
        expect(() => serialiseSystem(broken({ ...doc, author: undefined }))).toThrow(RangeError);
      });

      it('throws on a key that belongs to another object type', () => {
        // `seed` is a terrain key and `r` is no key of the format. Neither is a key of a body or
        // a point.
        expect(() => serialiseSystem(withPlanet({ seed: 11 }))).toThrow(RangeError);
        // Each gate on its own, so that both ends of a wormhole are held to a point's keys.
        const point = { x: 0, y: -500 };
        const disc = { x: 0, y: 500, r: 26 };
        const withGates = (a: object, b: object): SystemDoc =>
          broken({ ...doc, wormholes: [{ a, b }] });
        expect(() => serialiseSystem(withGates(disc, point))).toThrow(RangeError);
        expect(() => serialiseSystem(withGates(disc, point))).toThrow('system.wormholes[0].a');
        expect(() => serialiseSystem(withGates(point, disc))).toThrow(RangeError);
        expect(() => serialiseSystem(withGates(point, disc))).toThrow('system.wormholes[0].b');
        expect(() => serialiseSystem(withGates(point, point))).not.toThrow();
      });

      it('says where the key is', () => {
        const bad = broken({ ...doc, bodies: [body, { ...body, author: 'me' }] });
        expect(() => serialiseSystem(bad)).toThrow('system.bodies[1]');
      });
    });

    describe('numbers', () => {
      it.each<[number, string]>([
        [0, '0'],
        [-0, '0'],
        [7, '7'],
        [-340, '-340'],
        [2.5, '2.5'],
        [0.001, '0.001'],
        [-0.25, '-0.25'],
        [0.1 + 0.2, '0.30000000000000004'],
        [1 / 3, '0.3333333333333333'],
        [4294967295, '4294967295'],
        [100000, '100000'],
        [1e21, '1e+21'],
        [1e-7, '1e-7'],
        [123456789.125, '123456789.125'],
      ])('writes %d as %s, which reads back as the same number', (value, text) => {
        const fileOf = serialiseSystem(withPlanet({ x: value }));
        expect(written(fileOf, 'x')).toBe(text);
        expect(JSON.parse(text)).toBe(value === 0 ? 0 : value);
      });

      it('writes -0 as 0 inside a one-line object too', () => {
        const doc = small();
        doc.pads[0].at = -0;
        doc.radius = -0;
        const text = serialiseSystem(doc);
        expect(text).toContain('{ "body": "pip", "at": 0 }');
        expect(text).toContain('"radius": 0');
        expect(text).not.toContain('-0');
      });

      it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
        'throws on %d wherever it is',
        (value) => {
          const doc = small();
          const gate = { x: 0, y: 500 };
          const bad: unknown[] = [
            { ...doc, radius: value },
            { ...doc, pads: [{ body: 'pip', at: value }] },
            { ...doc, wormholes: [{ a: gate, b: { x: value, y: 0 } }] },
            withPlanet({ g: value }),
            withPlanet({ atmo: { h: value, drag: 1 } }),
            withPlanet({ terrain: { seed: value } }),
            withPlanet({ terrain: { seed: 1, zones: [{ from: value, to: 40, type: 'dust' }] } }),
            withPlanet({ terrain: { seed: 1, features: [{ at: 10, w: 8, h: value }] } }),
          ];
          for (const each of bad) expect(() => serialiseSystem(broken(each))).toThrow(RangeError);
        },
      );

      it('says which number is not finite', () => {
        const bad = withPlanet({
          terrain: { seed: 1, zones: [{ from: 0, to: Number.NaN, type: 'ice' }] },
        });
        expect(() => serialiseSystem(bad)).toThrow('system.bodies[0].terrain.zones[0].to');
      });
    });

    describe('strings', () => {
      it.each([
        ['plain text', 'Home'],
        ['a double quote', 'Say "hello".'],
        ['a backslash', 'left\\right'],
        ['a line break', 'one\ntwo'],
        ['a tab and a carriage return', 'a\tb\rc'],
        ['a control character', 'bell\u0007'],
        ['accents and symbols', 'Café → °'],
        ['an emoji', 'Pad \u{1f680}'],
        ['half of a surrogate pair', 'broken \ud83d'],
        ['text that looks like JSON', '{ "radius": 1 }, [2]'],
        ['nothing', ''],
      ])('writes %s as JSON.stringify does', (_what, value) => {
        const doc = small();
        doc.name = value;
        const text = serialiseSystem(doc);
        expect(written(text, 'name')).toBe(JSON.stringify(value));
        expect((JSON.parse(text) as SystemDoc).name).toBe(value);
        // Whatever the string holds, the file stays one value per line.
        expect(text.split('\n')).toHaveLength(SMALL_TEXT.split('\n').length);
      });
    });

    describe('layout', () => {
      it('puts an object of plain values on one line and anything else on several', () => {
        const text = serialiseSystem(everything());
        expect(text).toContain('\n    { "id": "pivot", "kind": "anchor", "x": 0, "y": 0 },\n');
        expect(text).toContain('\n      "atmo": { "h": 70, "drag": 1.6 },\n');
        expect(text).toContain('\n      "terrain": { "seed": 0, "amp": 0, "base": "ice" }\n');
        // A wormhole holds two points, which are not plain values, so it is spread out.
        expect(text).toContain('\n    {\n      "a": { "x": -360, "y": -340 },\n');
      });

      it('spreads a list out even when it holds one member', () => {
        expect(EVERYTHING_TEXT).toContain(
          '"zones": [\n          { "from": 300, "to": 20, "type": "water" }\n        ],',
        );
      });

      it('writes an empty list as [] and an object with no keys as {}', () => {
        const emptyLists = withPlanet({ terrain: { seed: 1, zones: [], features: [] } });
        // The empty lists are not plain values, so the terrain itself is spread out.
        expect(serialiseSystem(emptyLists)).toContain(
          '"terrain": {\n        "seed": 1,\n        "zones": [],\n        "features": []\n      }\n',
        );
        expect(written(serialiseSystem(withPlanet({ terrain: {} })), 'terrain')).toBe('{}');
        expect(
          written(serialiseSystem(withPlanet({ terrain: { seed: undefined } })), 'terrain'),
        ).toBe('{}');
      });

      it.each([
        ['the normative example', HOME_TEXT],
        ['every key', EVERYTHING_TEXT],
      ])('is clean text: %s', (_what, text) => {
        expect(text.endsWith('}\n')).toBe(true);
        expect(text.endsWith('\n\n')).toBe(false);
        expect(text).not.toContain('\r');
        expect(text).not.toContain('\t');
        for (const line of text.slice(0, -1).split('\n')) {
          expect(line).not.toMatch(/\s$/);
          expect(line.length - line.trimStart().length).toSatisfy(
            (indent: number) => indent % 2 === 0,
          );
        }
      });
    });

    describe('values of the wrong kind', () => {
      const doc = small();

      it.each<[string, unknown]>([
        ['null for the system', null],
        ['a list for the system', [doc]],
        ['a string for the system', 'system'],
        ['null for a number', { ...doc, radius: null }],
        ['a boolean for a number', { ...doc, radius: true }],
        ['an object for a string', { ...doc, name: { text: 'Small' } }],
        ['a list for a string', { ...doc, name: ['Small'] }],
        ['a number for an object', { ...doc, wormholes: [{ a: 600, b: { x: 0, y: 0 } }] }],
        ['a list for an object', { ...doc, wormholes: [{ a: [0, 600], b: { x: 0, y: 0 } }] }],
        ['null for an object', { ...doc, wormholes: [{ a: null, b: { x: 0, y: 0 } }] }],
        ['an object for a list', { ...doc, bodies: { 0: doc.bodies[0] } }],
        ['a string for a list', { ...doc, bodies: 'pip' }],
        ['a number in a list of objects', { ...doc, bodies: [1] }],
        ['null in a list of objects', { ...doc, bodies: [null] }],
        ['a hole in a list', { ...doc, bodies: new Array(2) }],
      ])('throws a TypeError on %s', (_what, bad) => {
        expect(() => serialiseSystem(broken(bad))).toThrow(TypeError);
      });

      it('says where the value is', () => {
        expect(() => serialiseSystem(broken({ ...doc, bodies: [doc.bodies[0], null] }))).toThrow(
          'system.bodies[1]',
        );
      });
    });
  });

  describe('systemHash', () => {
    it('is eight lowercase hex digits of the hash of the canonical text', () => {
      for (const doc of [home(), everything(), small()]) {
        const hash = systemHash(doc);
        expect(hash).toMatch(/^[0-9a-f]{8}$/);
        expect(Number.parseInt(hash, 16)).toBe(hashString(serialiseSystem(doc)));
      }
    });

    it('is the same however the document was built', () => {
      // One is built back to front in code, the other read from text in canonical order.
      const backToFront = home();
      const inOrder = JSON.parse(HOME_TEXT) as SystemDoc;
      expect(Object.keys(backToFront)[0]).toBe('radius');
      expect(Object.keys(inOrder)[0]).toBe('schema');
      expect(systemHash(backToFront)).toBe(systemHash(inOrder));

      const withUndefined = small();
      withUndefined.wormholes = undefined;
      expect(systemHash(withUndefined)).toBe(systemHash(small()));
    });

    it('changes with any value', () => {
      const hashAfter = (change: (doc: SystemDoc) => void): string => {
        const doc = small();
        change(doc);
        return systemHash(doc);
      };
      const hashes = [
        systemHash(small()),
        hashAfter((doc) => (doc.radius = 601)),
        hashAfter((doc) => (doc.pads[0].at = 305.5)),
        // An authored default is part of the content, though it plays the same.
        hashAfter((doc) => (doc.wormholes = [])),
        hashAfter((doc) => (doc.name = 'small')),
        hashAfter((doc) => doc.bodies.push({ id: 'pivot', kind: 'anchor', x: 500, y: 0 })),
      ];
      expect(new Set(hashes).size).toBe(hashes.length);
    });

    it('pads a small hash to eight digits', () => {
      // Found by search: with this radius and pad the canonical text hashes to 13688632,
      // which is six hex digits.
      const doc = small();
      doc.radius = 100;
      doc.pads[0].at = 4;
      expect(hashString(serialiseSystem(doc))).toBe(13688632);
      expect(systemHash(doc)).toBe('00d0df38');
    });

    it('is pinned for the normative example, so a change to the canonical form shows up', () => {
      expect(systemHash(home())).toBe(HOME_HASH);
    });
  });
});
