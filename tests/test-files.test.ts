import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Each runner finds its tests by folder and name:
 *
 *   Vitest      tests, outside tests/e2e, files named *.test.ts   (vitest.config.ts)
 *   Playwright  tests/e2e, files named *.spec.ts                  (playwright.config.ts)
 *
 * A test file that fits neither is run by nobody and nothing else reports it, so this test
 * does. Test code that is not itself a test is a helper: a file named helpers.ts, or any file
 * in a folder named helpers or fixtures.
 *
 * It also keeps JSX files (.tsx, .jsx) under src/ui (docs/02, the layer table).
 */

const REPO_ROOT = resolve(import.meta.dirname, '..');
/** The folders that hold code. A test file in src or tools is in the wrong place. */
const CODE_FOLDERS = ['src', 'tools', 'tests'];

const NAMED_AS_A_TEST = /\.(test|spec)\.[^./]+$/;
const HELPER = /(^|\/)(helpers\.ts$|(helpers|fixtures)\/)/;

const JSX_FILE = /\.[jt]sx$/;
/**
 * The automatic JSX runtime imports preact/jsx-runtime where lint cannot see it, so the layer
 * rules cannot keep Preact out of a layer that holds a JSX file. Only these folders may.
 */
const JSX_FOLDERS = ['src/ui/'];
const JSX_ELSEWHERE = 'JSX belongs in src/ui, so Preact stays out of the other layers';

/** What is wrong with where a file is or what it is called, or null when nothing is. */
function problemWith(file: string): string | null {
  if (!file.startsWith('tests/')) {
    if (NAMED_AS_A_TEST.test(file)) return 'tests belong under tests, where a runner finds them';
    if (JSX_FILE.test(file) && !JSX_FOLDERS.some((folder) => file.startsWith(folder))) {
      return JSX_ELSEWHERE;
    }
    return null;
  }
  const inE2e = file.startsWith('tests/e2e/');
  if (file.endsWith('.test.ts')) {
    return inE2e ? 'Vitest skips tests/e2e: name it *.spec.ts or move it out' : null;
  }
  if (file.endsWith('.spec.ts')) {
    return inE2e ? null : 'Playwright runs tests/e2e only: name it *.test.ts or move it there';
  }
  if (NAMED_AS_A_TEST.test(file)) {
    return 'both runners pick up .ts files only';
  }
  if (file.endsWith('.ts') && !HELPER.test(file)) {
    return 'neither a test nor a helper: name it *.test.ts, or helpers.ts, or put it in a helpers or fixtures folder';
  }
  // Tests stay .ts: no test imports a .tsx file either, since Vitest has no JSX settings.
  if (JSX_FILE.test(file)) return JSX_ELSEWHERE;
  return null;
}

function listFiles(folder: string): string[] {
  return readdirSync(join(REPO_ROOT, folder), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(REPO_ROOT.length + 1))
    .map((file) => file.replaceAll('\\', '/'))
    .sort();
}

describe('test files', () => {
  it('are each run by Vitest or Playwright, or are plainly helpers', () => {
    const files = CODE_FOLDERS.flatMap(listFiles);
    // Guard against a silent pass: the walk must have found the tests.
    expect(files).toContain('tests/test-files.test.ts');
    expect(files).toContain('tests/e2e/smoke.spec.ts');

    const problems = files.flatMap((file) => {
      const problem = problemWith(file);
      return problem ? [`${file}: ${problem}`] : [];
    });
    expect(problems).toEqual([]);
  });

  it.each([
    'tests/core/orbit.test.ts',
    'tests/e2e/smoke.spec.ts',
    'tests/e2e/pages/menu.spec.ts',
    'tests/core/helpers.ts',
    'tests/helpers/systems.ts',
    'tests/fixtures/systems/build.ts',
    'tests/fixtures/systems/fx-one.json',
    'tests/lint/lexical-resolver.mjs',
    'tests/golden/README.md',
    'src/core/config.ts',
    'tools/validate-systems.ts',
    'src/ui/hud.tsx',
    'src/ui/components/TopBar.tsx',
    'src/ui/sheets/x.jsx',
  ])('accepts %s', (file) => {
    expect(problemWith(file)).toBeNull();
  });

  it.each([
    ['tests/core/orbit.spec.ts', 'Playwright runs tests/e2e only'],
    ['tests/e2e/helper.test.ts', 'Vitest skips tests/e2e'],
    ['tests/core/thing.test.tsx', '.ts files only'],
    ['tests/e2e/menu.spec.js', '.ts files only'],
    ['tests/core/orbit.ts', 'neither a test nor a helper'],
    ['tests/e2e/pages.ts', 'neither a test nor a helper'],
    ['tests/core/orbit-test.ts', 'neither a test nor a helper'],
    ['tools/bot.test.ts', 'tests belong under tests'],
    ['src/game/session.spec.ts', 'tests belong under tests'],
    ['src/game/x.tsx', 'JSX belongs in src/ui'],
    ['src/render/x.jsx', 'JSX belongs in src/ui'],
    ['src/editor/x.tsx', 'JSX belongs in src/ui'],
    ['src/app/main.tsx', 'JSX belongs in src/ui'],
    ['src/uikit/x.tsx', 'JSX belongs in src/ui'],
    ['tools/x.tsx', 'JSX belongs in src/ui'],
    ['tests/helpers/render.tsx', 'JSX belongs in src/ui'],
    ['tests/fixtures/x.jsx', 'JSX belongs in src/ui'],
  ])('rejects %s', (file, reason) => {
    expect(problemWith(file)).toContain(reason);
  });
});
