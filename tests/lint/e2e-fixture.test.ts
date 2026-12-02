import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/*
 * Every end-to-end spec runs with the console check (lifted from Planet Golf): it
 * imports `test` and `expect` from tests/e2e/helpers/console.ts, whose automatic fixture fails a
 * test on a console error or warning or an uncaught page error, and it never imports either from
 * @playwright/test, or from playwright/test (the same module under its other name), which would
 * run the test without it. Types such as Page may still come from either. The imports are read
 * with TypeScript's parser, so a comment or a string that looks like an import counts for nothing.
 */

const REPO_ROOT = resolve(import.meta.dirname, '../..');
const E2E_DIR = join(REPO_ROOT, 'tests/e2e');
const FIXTURE = join(E2E_DIR, 'helpers/console.ts');
/** The names a spec must take from the fixture and must not take from Playwright. */
const FIXTURE_NAMES = ['test', 'expect'];
/** Playwright's test module under both of its names: '@playwright/test' re-exports 'playwright/test'. */
const PLAYWRIGHT_MODULES = ['@playwright/test', 'playwright/test'];

/** Every *.spec.ts under `dir`, as absolute paths. */
function specsUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return specsUnder(path);
    return entry.isFile() && entry.name.endsWith('.spec.ts') ? [path] : [];
  });
}

/** The value names a file imports from each module specifier (type-only imports left out). */
function valueImports(file: string, source: string): Map<string, string[]> {
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false);
  const imports = new Map<string, string[]>();
  for (const statement of parsed.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    const clause = statement.importClause;
    const names: string[] = [];
    if (clause && !clause.isTypeOnly) {
      if (clause.name) names.push('default');
      const bindings = clause.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) names.push('*');
      if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) {
          if (!element.isTypeOnly) names.push((element.propertyName ?? element.name).text);
        }
      }
    }
    const from = statement.moduleSpecifier.text;
    imports.set(from, [...(imports.get(from) ?? []), ...names]);
  }
  return imports;
}

/** What is wrong with a spec's imports, or an empty list. `file` is absolute. */
function problemsWith(file: string, source: string): string[] {
  const problems: string[] = [];
  const imports = valueImports(file, source);
  const fromFixture = [...imports]
    .filter(([from]) => from.startsWith('.') && resolve(dirname(file), from) + '.ts' === FIXTURE)
    .flatMap(([, names]) => names);
  for (const name of FIXTURE_NAMES) {
    if (!fromFixture.includes(name)) problems.push(`does not import ${name} from helpers/console`);
  }
  for (const module of PLAYWRIGHT_MODULES) {
    const fromPlaywright = imports.get(module) ?? [];
    for (const name of [...FIXTURE_NAMES, 'default', '*']) {
      if (fromPlaywright.includes(name)) problems.push(`imports ${name} from ${module}`);
    }
  }
  return problems;
}

describe('every e2e spec runs with the console check', () => {
  const specs = specsUnder(E2E_DIR);

  it('finds the specs', () => {
    expect(specs.length).toBeGreaterThan(0);
  });

  it.each(specs.map((file) => [relative(REPO_ROOT, file), file]))(
    '%s imports test and expect from helpers/console',
    (_name, file) => {
      expect(problemsWith(file, readFileSync(file, 'utf8'))).toEqual([]);
    },
  );

  it('the fixture is automatic and exports test and expect', () => {
    const source = readFileSync(FIXTURE, 'utf8');
    expect(source).toMatch(/\{\s*auto:\s*true\s*\}/);
    expect(source).toMatch(/export const test = base\.extend/);
    expect(source).toMatch(/export \{ expect \} from '@playwright\/test'/);
  });
});

describe('the import check', () => {
  const spec = join(E2E_DIR, 'probe.spec.ts');
  const nested = join(E2E_DIR, 'pages/probe.spec.ts');

  it.each([
    [spec, "import { expect, test } from './helpers/console';"],
    [
      spec,
      "import type { Page } from '@playwright/test';\nimport { test, expect } from './helpers/console';",
    ],
    [
      spec,
      "import { type Page } from '@playwright/test';\nimport { test, expect } from './helpers/console';",
    ],
    [nested, "import { expect, test } from '../helpers/console';"],
    [
      spec,
      "import type { Page } from 'playwright/test';\nimport { test, expect } from './helpers/console';",
    ],
    [spec, "import { expect, test as it } from './helpers/console';"],
  ])('accepts %s: %s', (file, source) => {
    expect(problemsWith(file, source)).toEqual([]);
  });

  it.each([
    [spec, "import { expect, test } from '@playwright/test';", 4],
    [
      spec,
      "import { test } from './helpers/console';\nimport { expect } from '@playwright/test';",
      2,
    ],
    [spec, "// import { expect, test } from './helpers/console';", 2],
    [spec, 'const text = "import { expect, test } from \'./helpers/console\'";', 2],
    [nested, "import { expect, test } from './helpers/console';", 2],
    [spec, "import type { expect, test } from './helpers/console';", 2],
    [
      spec,
      "import { expect, test } from './helpers/console';\nimport pw from '@playwright/test';",
      1,
    ],
    [
      spec,
      "import { expect, test } from './helpers/console';\nimport * as pw from '@playwright/test';",
      1,
    ],
    // The same module under its other name.
    [
      spec,
      "import { expect, test } from './helpers/console';\nimport { test as raw } from 'playwright/test';",
      1,
    ],
    [spec, "import { expect, test } from 'playwright/test';", 4],
    [
      spec,
      "import { expect, test } from './helpers/console';\nimport * as pw from 'playwright/test';",
      1,
    ],
  ])('rejects %s: %s', (file, source, count) => {
    expect(problemsWith(file, source)).toHaveLength(count);
  });
});
