import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseSystem } from '../../src/core/schema';
import type { BodyDoc, SystemDoc } from '../../src/core/schema';
import { serialiseSystem } from '../../src/core/serialise';
import { americanWords, DASH } from '../helpers/copy';

/*
 * The system files as data (lifted from Planet Golf's level file tests): every one parses, is in
 * canonical form and is named for its id, and the words in it a player reads are Australian
 * English with no dash. Whether a system plays (overlaps, gravity, pads) is the validator's, and
 * tests/systems/validate.test.ts runs it on them. This file reads the JSON from disk, because
 * canonical form is about bytes.
 */

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SYSTEMS_DIR = 'src/systems';
const FIXTURES_DIR = 'tests/fixtures/systems';

const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');

const jsonFilesIn = (folder: string): string[] =>
  readdirSync(path.join(ROOT, folder))
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => `${folder}/${name}`);

const GAME_SYSTEM_FILES = jsonFilesIn(SYSTEMS_DIR);
const FIXTURE_FILES = jsonFilesIn(FIXTURES_DIR);
const ALL_SYSTEM_FILES = [...GAME_SYSTEM_FILES, ...FIXTURE_FILES];

const loadSystem = (file: string): SystemDoc => {
  const result = parseSystem(JSON.parse(read(file)));
  if (!result.ok) throw new Error(`${file} does not parse: ${JSON.stringify(result.issues)}`);
  return result.doc;
};

const stem = (file: string): string => path.basename(file, '.json');
const bodyOf = (doc: SystemDoc, id: string): BodyDoc => {
  const body = doc.bodies.find((candidate) => candidate.id === id);
  if (!body) throw new Error(`${doc.id} has no body "${id}"`);
  return body;
};
const zoneTypes = (body: BodyDoc): string[] =>
  body.kind === 'planet' ? (body.terrain.zones ?? []).map((zone) => zone.type) : [];

describe('system files', () => {
  it('src/systems holds the home system', () => {
    expect(GAME_SYSTEM_FILES).toEqual(['src/systems/home.json']);
  });

  it('tests/fixtures/systems holds the two fixture systems, and nothing else', () => {
    expect(readdirSync(path.join(ROOT, FIXTURES_DIR)).sort()).toEqual([
      'fx-moon.json',
      'fx-surfaces.json',
    ]);
  });

  it('writes the text a player reads in Australian English, with no em or en dash (rule 11)', () => {
    // The system's name and each body's name are data, outside the strings table.
    const problems: string[] = [];
    let texts = 0;
    for (const file of ALL_SYSTEM_FILES) {
      const doc = loadSystem(file);
      const named: [where: string, text: string | undefined][] = [
        ['name', doc.name],
        ...doc.bodies.map((body): [string, string | undefined] => [
          `body ${body.id}`,
          'name' in body ? body.name : undefined,
        ]),
      ];
      for (const [where, text] of named) {
        if (text === undefined) continue;
        texts += 1;
        if (DASH.test(text)) problems.push(`${file} ${where}: a dash`);
        for (const word of americanWords(text)) problems.push(`${file} ${where}: "${word}"`);
      }
    }
    // Guard against a silent pass over nothing.
    expect(texts).toBeGreaterThanOrEqual(6);
    expect(problems).toEqual([]);
  });

  it('the words check itself finds a dash and an American spelling', () => {
    expect(DASH.test('Pip — home')).toBe(true);
    expect(americanWords('The Gray Moon')).toEqual(['gray']);
    expect(americanWords('The Grey Moon')).toEqual([]);
  });

  describe.each(ALL_SYSTEM_FILES)('%s', (file) => {
    it('parses with parseSystem', () => {
      const result = parseSystem(JSON.parse(read(file)));
      expect(result.ok ? [] : result.issues).toEqual([]);
    });

    it('is in canonical form: parsing and writing it gives the same bytes', () => {
      const text = read(file);
      expect(serialiseSystem(loadSystem(file))).toBe(text);
    });

    it('is named for its id', () => {
      expect(stem(file)).toBe(loadSystem(file).id);
    });

    it('puts every pad on a planet of its own', () => {
      const doc = loadSystem(file);
      for (const pad of doc.pads) expect(bodyOf(doc, pad.body).kind).toBe('planet');
    });

    it('gives every body its own id, and every orbiting body a parent that exists', () => {
      const doc = loadSystem(file);
      const ids = doc.bodies.map((body) => body.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const body of doc.bodies) {
        if (body.parent !== undefined) expect(ids).toContain(body.parent);
      }
    });
  });

  describe('home.json', () => {
    const home = loadSystem('src/systems/home.json');

    it("is Pip from Planet Golf's first hole, with its gravity turned down to 0.3 times", () => {
      const pip = bodyOf(home, 'pip');
      if (pip.kind !== 'planet') throw new Error('Pip is a planet');
      expect(home.bodies).toHaveLength(1);
      expect(pip).toMatchObject({ R: 115, g: 72, x: 0, y: 0, look: 'terra' });
      expect(pip.g).toBe(0.3 * 240);
      expect(pip.terrain.seed).toBe(11);
      expect(pip.terrain.amp).toBe(4);
      expect(pip.terrain.features).toEqual([{ at: 350, w: 8, h: 10 }]);
      // Planet Golf's sand is dust. Its rough zone was rock on rock, so it is gone.
      expect(zoneTypes(pip)).toEqual(['dust']);
    });

    it('has the home pad where the tee was and a second pad where the hole was', () => {
      expect(home.pads).toEqual([
        { body: 'pip', at: 305 },
        { body: 'pip', at: 48 },
      ]);
    });
  });

  describe('the fixture systems', () => {
    it('fx-surfaces is one round planet with a zone of every surface a system can paint, and a pad', () => {
      const doc = loadSystem('tests/fixtures/systems/fx-surfaces.json');
      expect(doc.bodies).toHaveLength(1);
      const ground = doc.bodies[0];
      if (ground.kind !== 'planet') throw new Error('the ground is a planet');
      expect(ground.terrain.amp).toBe(0);
      // Rock is the base; the zones paint every other surface.
      expect(ground.terrain.base ?? 'rock').toBe('rock');
      expect(zoneTypes(ground).sort()).toEqual(['dust', 'ice', 'lava', 'rubber', 'water']);
      expect(doc.pads).toHaveLength(1);
    });

    it('fx-moon is a planet and a moon on a rail, a pad on each', () => {
      const doc = loadSystem('tests/fixtures/systems/fx-moon.json');
      expect(doc.bodies.map((body) => [body.id, body.parent])).toEqual([
        ['home', undefined],
        ['moon', 'home'],
      ]);
      expect(doc.pads.map((pad) => pad.body)).toEqual(['home', 'moon']);
    });
  });
});
