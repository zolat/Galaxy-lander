import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STRINGS, t, type StringKey } from '../../src/ui/strings';
import { AMERICAN, DASH } from '../helpers/copy';

/*
 * Hard rule 11 for the words the HUD shows (lifted from Planet Golf's strings test): Australian
 * English, no em or en dash, placeholders written {word}, every key read somewhere and every key
 * read in the table.
 */

const ENTRIES = Object.entries(STRINGS) as [StringKey, string][];

const SRC = resolve(import.meta.dirname, '../../src');

/** Every .ts and .tsx file under src but the table itself, by its path under src, and its text. */
function sources(): [file: string, text: string][] {
  return readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => /\.tsx?$/.test(file) && file !== 'ui/strings.ts')
    .map((file) => [file, readFileSync(resolve(SRC, file), 'utf8')]);
}

const SOURCES = sources();

describe('STRINGS', () => {
  it('holds the table', () => {
    // Guard against a silent pass over an empty table.
    expect(ENTRIES.length).toBeGreaterThan(30);
  });

  it.each(ENTRIES)('%s has no em dash or en dash', (_key, value) => {
    expect(value).not.toMatch(DASH);
  });

  it.each(ENTRIES)('%s has no leading or trailing space', (_key, value) => {
    expect(value).toBe(value.trim());
    expect(value).not.toBe('');
  });

  it.each(ENTRIES)('%s writes every placeholder as {word}', (_key, value) => {
    const stripped = value.replace(/\{\w+\}/g, '');
    expect(stripped).not.toMatch(/[{}]/);
  });

  it.each(ENTRIES)('%s is in Australian English', (_key, value) => {
    for (const word of AMERICAN) {
      expect(value).not.toMatch(new RegExp(`\\b${word}\\b`, 'i'));
    }
  });

  it('is frozen', () => {
    expect(Object.isFrozen(STRINGS)).toBe(true);
    expect(() => {
      (STRINGS as Record<string, string>)['toast.landed'] = 'changed';
    }).toThrow(TypeError);
    expect(STRINGS['toast.landed']).toBe('LANDED');
  });
});

describe('the table and the code that reads it', () => {
  it('finds the source', () => {
    expect(SOURCES.map(([file]) => file)).toContain('ui/hud.tsx');
  });

  it.each(ENTRIES)('%s is read somewhere under src', (key) => {
    // Every key is written whole where it is read, in t() or in a table typed StringKey.
    const quoted = [`'${key}'`, `"${key}"`];
    const readers = SOURCES.filter(([, text]) => quoted.some((q) => text.includes(q)));
    expect(
      readers.map(([file]) => file),
      key,
    ).not.toEqual([]);
  });

  it('has every key the source reads', () => {
    const families = [...new Set(ENTRIES.map(([key]) => key.split('.')[0]))];
    const pattern = new RegExp(`['"\`]((?:${families.join('|')})\\.\\w+)['"\`]`, 'g');
    const readers = SOURCES.filter(([, text]) => /from '(\.\.?\/)+(ui\/)?strings'/.test(text));
    expect(readers.length).toBeGreaterThan(5);
    const missing = readers.flatMap(([file, text]) =>
      [...text.matchAll(pattern)]
        .map((m) => m[1] ?? '')
        .filter((key) => !Object.hasOwn(STRINGS, key))
        .map((key) => `${file}: ${key}`),
    );
    expect(missing).toEqual([]);
  });

  it('fills the placeholders the HUD passes', () => {
    expect(t('toast.tooFast', { v: 41, limit: 28 })).toBe('TOO FAST: 41 INTO THE GROUND, LIMIT 28');
    expect(t('status.landed', { surface: 'PAD' })).toBe('LANDED, PAD');
    expect(t('status.orbit', { body: 'Pip' })).toBe('IN ORBIT, Pip');
    expect(t('descent.limit', { n: '28.0' })).toBe('MAX 28.0');
  });
});

describe('t', () => {
  it('returns a string with no placeholder as it is', () => {
    expect(t('toast.perfect')).toBe('PERFECT LANDING');
    expect(t('toast.perfect', { n: 3 })).toBe('PERFECT LANDING');
  });

  it('fills a placeholder whose value is 0 or empty', () => {
    expect(t('status.escaping', { body: '' })).toBe('ESCAPING ');
    expect(t('toast.hull', { v: 0 })).toBe('HULL STRUCK THE GROUND AT 0');
  });

  it('does not read a placeholder value through the prototype', () => {
    expect(() => t('toast.hull', Object.create({ v: 4 }) as Record<string, number>)).toThrow(
      RangeError,
    );
  });

  it('throws RangeError on a placeholder with no param', () => {
    expect(() => t('toast.hull')).toThrow(RangeError);
    expect(() => t('toast.tooFast', { v: 3 })).toThrow('{limit}');
  });
});
