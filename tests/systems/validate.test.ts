import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { systemJsonSchema } from '../../src/core/schema';
import { validateSystem } from '../../src/core/validate';
import { readSystemDoc, SYSTEM_FILES } from '../core/helpers';

/*
 * The system files against the validator: the game's are clean, warnings included, so CI can run
 * it strictly, and the fixtures raise no error. Then `npm run systems` itself, and on copies of
 * the system folders broken in each way it is meant to catch (lifted from Planet Golf's tests of
 * `npm run levels`).
 */

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const TSX = path.join(ROOT, 'node_modules/.bin/tsx');

const systems = (args: readonly string[]): { status: number | null; out: string; err: string } => {
  const run = spawnSync(TSX, ['tools/validate-systems.ts', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return { status: run.status, out: run.stdout, err: run.stderr };
};

describe('the system files', () => {
  it.each(SYSTEM_FILES)('%s raises no issue at all', (file) => {
    expect(validateSystem(readSystemDoc(file)).issues).toEqual([]);
  });
});

describe('npm run systems', () => {
  it('passes the system files under --strict', () => {
    const run = systems(['--strict']);
    expect(run.err).toBe('');
    expect(run.status).toBe(0);
    for (const file of SYSTEM_FILES) expect(run.out).toContain(`ok   ${file}`);
    expect(run.out).not.toContain('FAIL');
    const summary = run.out.trimEnd().split('\n').at(-1) ?? '';
    expect(summary).toBe('3 system files, strict: 0 errors, 0 warnings, 0 info. All pass.');
  });

  it('prints the system format as JSON Schema with --schema', () => {
    const run = systems(['--schema']);
    expect(run.status).toBe(0);
    expect(JSON.parse(run.out)).toEqual(systemJsonSchema());
  });

  it('refuses an argument it does not know, and --root without a folder', () => {
    const unknown = systems(['--stirct']);
    expect(unknown.status).toBe(2);
    expect(unknown.err).toContain('unknown argument');
    const bare = systems(['--root']);
    expect(bare.status).toBe(2);
    expect(bare.err).toContain('needs a folder');
  });
});

describe('npm run systems on files it should fail', () => {
  const roots: string[] = [];
  afterAll(() => {
    for (const root of roots) rmSync(root, { recursive: true, force: true });
  });

  /** A copy of the two system folders under a temporary root, for a test to break. */
  function scratchRoot(): string {
    const root = mkdtempSync(path.join(os.tmpdir(), 'galaxy-lander-systems-'));
    roots.push(root);
    for (const folder of ['src/systems', 'tests/fixtures/systems']) {
      cpSync(path.join(ROOT, folder), path.join(root, folder), { recursive: true });
    }
    return root;
  }

  /** Rewrites one JSON file under `root`. The tool does not ask for the canonical layout. */
  function edit(
    root: string,
    file: string,
    change: (value: Record<string, unknown>) => void,
  ): void {
    const full = path.join(root, file);
    const value = JSON.parse(readFileSync(full, 'utf8')) as Record<string, unknown>;
    change(value);
    writeFileSync(full, JSON.stringify(value));
  }

  /** Puts a second pad 20 degrees from the first, which draws pads-overlap, an error. */
  const crowd = (value: Record<string, unknown>): void => {
    const pads = value.pads as { body: string; at: number }[];
    pads.push({ body: pads[0].body, at: (pads[0].at + 20) % 360 });
  };

  /** Puts a dust strip a segment or two wide on the first body, which draws zone-narrow, a warning. */
  const narrow = (value: Record<string, unknown>): void => {
    const body = (value.bodies as { terrain: { zones?: unknown[] } }[])[0];
    body.terrain.zones = [{ from: 200, to: 202.5, type: 'dust' }];
  };

  const failed = (out: string): string[] =>
    out
      .split('\n')
      .filter((line) => line.startsWith('FAIL '))
      .map((line) => line.split(' ')[1]);

  it('fails a warning on a game system only under --strict, and never one on a fixture', () => {
    const root = scratchRoot();
    edit(root, 'src/systems/home.json', narrow);
    edit(root, 'tests/fixtures/systems/fx-surfaces.json', narrow);
    const lax = systems(['--root', root]);
    expect(lax.status).toBe(0);
    expect(lax.out).toContain('zone-narrow');
    const strict = systems(['--root', root, '--strict']);
    expect(strict.status).toBe(1);
    expect(failed(strict.out)).toEqual(['src/systems/home.json']);
  });

  it('fails an error, a misnamed file, a repeated id and a file that is not JSON', () => {
    const root = scratchRoot();
    edit(root, 'tests/fixtures/systems/fx-moon.json', crowd);
    renameSync(
      path.join(root, 'tests/fixtures/systems/fx-surfaces.json'),
      path.join(root, 'tests/fixtures/systems/fx-ground.json'),
    );
    edit(root, 'src/systems/home.json', (value) => {
      value.id = 'fx-moon';
    });
    writeFileSync(path.join(root, 'src/systems/broken.json'), '{ "schema": 1, ');
    const run = systems(['--root', root]);
    expect(run.status).toBe(1);
    expect(failed(run.out).sort()).toEqual([
      'src/systems/broken.json',
      'src/systems/home.json',
      'tests/fixtures/systems/fx-ground.json',
      'tests/fixtures/systems/fx-moon.json',
    ]);
    expect(run.out).toContain('pads-overlap');
    expect(run.out).toContain('cannot be read as JSON');
    expect(run.out).toContain('name it fx-surfaces.json');
    expect(run.out).toContain('holds system "fx-moon", as src/systems/home.json does');
  });

  it('fails a systems folder with no system file', () => {
    const root = scratchRoot();
    rmSync(path.join(root, 'src/systems/home.json'));
    const run = systems(['--root', root]);
    expect(run.status).toBe(1);
    expect(run.out).toContain('holds no system file');
  });
});
