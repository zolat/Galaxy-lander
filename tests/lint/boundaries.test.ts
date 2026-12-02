import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint, type Linter } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

/*
 * Permanent proof that eslint.config.js enforces the layer table in docs/02-architecture.md and
 * hard rules 1 and 7 in CLAUDE.md. Each case lints a few lines of source through the ESLint Node
 * API as if they were saved at a given path. Nothing is written to disk.
 *
 * The import rules are checked exhaustively. IMPORT_RULES below says what each layer may import,
 * and one case is generated for every pair of importing folder and import target, so a policy in
 * eslint.config.js that grants more or less than the table fails here. The other rules are
 * checked case by case, each banned case beside a matching allowed one, so a rule that reports
 * everything, or a path that ESLint silently skips, fails here too.
 */

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

const LAYER_RULE = 'boundaries/dependencies';
const UNKNOWN_FILE_RULE = 'boundaries/no-unknown-files';
const GLOBALS_RULE = 'no-restricted-globals';
const PROPERTIES_RULE = 'no-restricted-properties';
const SYNTAX_RULE = 'no-restricted-syntax';
const EVAL_RULE = 'no-eval';
const NEW_FUNC_RULE = 'no-new-func';
const REFERENCE_RULE = '@typescript-eslint/triple-slash-reference';

/*
 * The matrix swaps in a resolver that places relative imports by path alone (see
 * lexical-resolver.mjs), so it does not depend on which files exist today. The elements, the
 * policies and every other rule come from eslint.config.js unchanged.
 */
const matrix = new ESLint({
  cwd: ROOT,
  overrideConfig: {
    settings: { 'import/resolver': [path.join(ROOT, 'tests/lint/lexical-resolver.mjs')] },
  },
});

/** The repo's configuration exactly as `npm run lint` uses it, resolving against the real files. */
const production = new ESLint({ cwd: ROOT });

const lint = async (eslint: ESLint, file: string, code: string): Promise<Linter.LintMessage[]> => {
  const results = await eslint.lintText(code, { filePath: path.join(ROOT, file) });
  expect(results, `ESLint skipped ${file}`).toHaveLength(1);
  return results[0]?.messages ?? [];
};

/**
 * The rule id of each error. A warning, a parse failure or an "ignored file" notice shows up as
 * text instead, so it can never pass for a clean result or for the expected rule.
 */
const problems = async (eslint: ESLint, file: string, code: string): Promise<string[]> =>
  (await lint(eslint, file, code)).map((message) =>
    message.severity === 2 && message.ruleId !== null
      ? message.ruleId
      : `unexpected: ${message.message}`,
  );

const importing = (source: string): string =>
  `import * as thing from '${source}';\nexport const used = thing;\n`;

const evaluating = (expression: string): string => `export const value = ${expression};\n`;

/*
 * The import targets. Every importing folder is tried against every one of them.
 */

/** One file in each layer. The keys are the element types in eslint.config.js. */
const LAYER_TARGETS = {
  core: 'src/core/config',
  game: 'src/game/session',
  render: 'src/render/stage',
  ui: 'src/ui/hud',
  app: 'src/app/main',
  systems: 'src/systems/home.json',
  tools: 'tools/validate-systems',
  tests: 'tests/core/helper',
} as const;

type Layer = keyof typeof LAYER_TARGETS;
const LAYERS = Object.keys(LAYER_TARGETS) as Layer[];

/** Local files in no layer: under src, at the repo root and in a stray top-level folder. */
const UNLAYERED_TARGETS = ['src/misc/thing', 'vite.config', 'scripts/release'];

const UNNAMED = 'a package eslint.config.js does not name';

/**
 * Specifiers for each npm package that eslint.config.js names, written as the config writes it,
 * with a subpath of each. The unnamed ones include near misses of those names.
 */
const PACKAGE_SPECIFIERS = {
  zod: ['zod', 'zod/mini'],
  'pixi.js': ['pixi.js', 'pixi.js/unsafe-eval'],
  preact: ['preact', 'preact/hooks'],
  '@preact/signals': ['@preact/signals', '@preact/signals/utils'],
  [UNNAMED]: [
    'left-pad',
    'zod-to-json-schema',
    '@preact/signals-core',
    '@capacitor-community/sqlite',
  ],
} as const;

type PackageName = keyof typeof PACKAGE_SPECIFIERS;
const PACKAGE_NAMES = Object.keys(PACKAGE_SPECIFIERS) as PackageName[];

const NODE_BUILTINS = ['node:fs', 'fs', 'fs/promises'];

interface ImportRule {
  /** The layer the folders belong to. Files in one layer may always import each other. */
  readonly layer: Layer;
  /** Where the importing file is placed: the top of the layer and a folder below it. */
  readonly folders: readonly string[];
  /** The other layers it may import. */
  readonly layers: readonly Layer[];
  /** The npm packages it may import. */
  readonly packages: readonly PackageName[];
  readonly nodeBuiltins: boolean;
  /** Whether it may import local files that sit in no layer. */
  readonly unlayeredFiles: boolean;
}

/**
 * What each layer may import and nothing more. This is the layer table in
 * docs/02-architecture.md with the enforced details listed under it, so a change to the table,
 * to eslint.config.js or to this needs the same change in the other two.
 */
const IMPORT_RULES: readonly ImportRule[] = [
  {
    layer: 'core',
    folders: ['src/core', 'src/core/terrain'],
    layers: [],
    packages: ['zod'],
    nodeBuiltins: false,
    unlayeredFiles: false,
  },
  {
    layer: 'game',
    folders: ['src/game', 'src/game/input'],
    layers: ['core'],
    packages: [],
    nodeBuiltins: false,
    unlayeredFiles: false,
  },
  {
    layer: 'render',
    folders: ['src/render', 'src/render/views'],
    layers: ['core', 'game'],
    packages: ['pixi.js'],
    nodeBuiltins: false,
    unlayeredFiles: false,
  },
  {
    layer: 'ui',
    folders: ['src/ui', 'src/ui/components', 'src/ui/sheets'],
    layers: ['game'],
    packages: ['preact', '@preact/signals'],
    nodeBuiltins: false,
    unlayeredFiles: false,
  },
  {
    // Every layer under src, and the system data.
    layer: 'app',
    folders: ['src/app', 'src/app/boot'],
    layers: ['core', 'game', 'render', 'ui', 'systems'],
    packages: [],
    nodeBuiltins: false,
    unlayeredFiles: false,
  },
  {
    // System data. A script that turned up here could import nothing.
    layer: 'systems',
    folders: ['src/systems'],
    layers: [],
    packages: [],
    nodeBuiltins: false,
    unlayeredFiles: false,
  },
  {
    // Any package except PixiJS, which has one home.
    layer: 'tools',
    folders: ['tools', 'tools/lib'],
    layers: ['core', 'systems'],
    packages: ['zod', 'preact', '@preact/signals', UNNAMED],
    nodeBuiltins: true,
    unlayeredFiles: false,
  },
  {
    // Any local file, and any package except PixiJS, which has one home.
    layer: 'tests',
    folders: ['tests/golden', 'tests/e2e/pages'],
    layers: ['core', 'game', 'render', 'ui', 'app', 'systems', 'tools'],
    packages: ['zod', 'preact', '@preact/signals', UNNAMED],
    nodeBuiltins: true,
    unlayeredFiles: true,
  },
];

interface ImportCase {
  readonly title: string;
  readonly folder: string;
  readonly source: string;
  readonly allowed: boolean;
}

/** The specifier a file in `folder` writes to import the local file `target`. */
const specifierFrom = (folder: string, target: string): string => {
  const relative = path.posix.relative(folder, target);
  return relative.startsWith('.') ? relative : `./${relative}`;
};

const IMPORT_CASES: readonly ImportCase[] = IMPORT_RULES.flatMap((rule) =>
  rule.folders.flatMap((folder) => {
    const importCase = (source: string, allowed: boolean): ImportCase => ({
      title: `${folder} ${allowed ? 'may' : 'may not'} import ${source}`,
      folder,
      source,
      allowed,
    });
    return [
      ...LAYERS.map((layer) =>
        importCase(
          specifierFrom(folder, LAYER_TARGETS[layer]),
          layer === rule.layer || rule.layers.includes(layer),
        ),
      ),
      ...UNLAYERED_TARGETS.map((target) =>
        importCase(specifierFrom(folder, target), rule.unlayeredFiles),
      ),
      ...PACKAGE_NAMES.flatMap((name) =>
        PACKAGE_SPECIFIERS[name].map((source) => importCase(source, rule.packages.includes(name))),
      ),
      ...NODE_BUILTINS.map((source) => importCase(source, rule.nodeBuiltins)),
    ];
  }),
);

/** Every string stored under the key `key`, at any depth of `tree`. */
const stringsUnder = (key: string, tree: unknown): string[] => {
  if (Array.isArray(tree)) return tree.flatMap((child) => stringsUnder(key, child));
  if (typeof tree !== 'object' || tree === null) return [];
  return Object.entries(tree).flatMap(([name, value]) =>
    name === key
      ? [value].flat().filter((item) => typeof item === 'string')
      : stringsUnder(key, value),
  );
};

describe('ESLint layer boundaries', { timeout: 30_000 }, () => {
  beforeAll(async () => {
    // Loading the config, the TypeScript parser and the plugin takes a second or two, once.
    await matrix.lintText('', { filePath: path.join(ROOT, 'src/core/fixture.ts') });
    await production.lintText('', { filePath: path.join(ROOT, 'src/core/fixture.ts') });
  }, 120_000);

  describe('imports between layers', () => {
    it('has a row and a target for every layer and package in eslint.config.js', async () => {
      // The configuration ESLint computes for one file: the settings and every rule's options.
      const config = await production.calculateConfigForFile(
        path.join(ROOT, 'src/core/fixture.ts'),
      );

      const elementTypes = stringsUnder('type', config?.settings?.['boundaries/elements']);
      expect(elementTypes.sort()).toEqual([...LAYERS].sort());
      expect([...new Set(IMPORT_RULES.map((rule) => rule.layer))].sort()).toEqual(
        [...LAYERS].sort(),
      );

      const namedPackages = new Set(stringsUnder('source', config?.rules?.[LAYER_RULE]));
      expect([...namedPackages].sort()).toEqual(
        PACKAGE_NAMES.filter((name) => name !== UNNAMED).sort(),
      );
    });

    it.each(IMPORT_CASES)('$title', async ({ folder, source, allowed }) => {
      expect(await problems(matrix, `${folder}/fixture.ts`, importing(source))).toEqual(
        allowed ? [] : [LAYER_RULE],
      );
    });

    it.each([
      [
        'a type-only import',
        "import type { SessionState } from '../game/session';\nexport type State = SessionState;\n",
      ],
      ['a re-export', "export { SESSION_STEP_SECONDS } from '../game/session';\n"],
      ['a dynamic import', "export const load = () => import('../game/session');\n"],
    ])('%s crosses a boundary like any other import', async (_kind, code) => {
      expect(await problems(matrix, 'src/core/fixture.ts', code)).toEqual([LAYER_RULE]);
    });

    it.each(['js', 'cjs', 'mjs', 'jsx', 'ts', 'tsx', 'cts', 'mts'])(
      'checks imports in a .%s file',
      async (extension) => {
        const file = `src/game/fixture.${extension}`;
        expect(await problems(matrix, file, importing('../render/stage'))).toEqual([LAYER_RULE]);
        expect(await problems(matrix, file, importing('../core/config'))).toEqual([]);
      },
    );
  });

  describe('files outside the layers', () => {
    it.each(['src/fixture.ts', 'src/misc/fixture.ts', 'scripts/fixture.ts', 'fixture.ts'])(
      'reports %s, which sits in no layer',
      async (file) => {
        expect(await problems(matrix, file, evaluating('1'))).toEqual([UNKNOWN_FILE_RULE]);
      },
    );

    it.each(['src/core/fixture.ts', 'tools/fixture.ts', 'tests/core/fixture.ts'])(
      'accepts %s',
      async (file) => {
        expect(await problems(matrix, file, evaluating('1'))).toEqual([]);
      },
    );

    it.each(['fixture.config.ts', 'fixture.config.js', 'fixture.config.mjs'])(
      'exempts %s, a tool config file at the repo root',
      async (file) => {
        expect(await problems(matrix, file, 'export default {};\n')).toEqual([]);
      },
    );
  });

  describe('with the real import resolver', () => {
    it('places an extensionless .ts import in its layer', async () => {
      const target = 'src/core/config.ts';
      expect(existsSync(path.join(ROOT, target)), `this check imports ${target}`).toBe(true);

      expect(
        await problems(production, 'src/game/fixture.ts', importing('../core/config')),
      ).toEqual([]);

      const [banned] = await lint(production, 'src/ui/fixture.ts', importing('../core/config'));
      expect(banned?.ruleId).toBe(LAYER_RULE);
      expect(banned?.message).toContain('layer table');
    });

    it('places an extensionless .tsx import in its layer', async () => {
      const target = 'src/ui/hud.tsx';
      expect(existsSync(path.join(ROOT, target)), `this check imports ${target}`).toBe(true);

      expect(await problems(production, 'src/app/fixture.ts', importing('../ui/hud'))).toEqual([]);

      // Banned for the layer, not unresolved: the resolver found the file.
      const [banned] = await lint(production, 'src/game/fixture.ts', importing('../ui/hud'));
      expect(banned?.ruleId).toBe(LAYER_RULE);
      expect(banned?.message).toContain('layer table');
    });

    it('places imports written under tools and tests, which tsconfig.json does not include', async () => {
      for (const target of ['src/core/config.ts', 'src/game/clock.ts']) {
        expect(existsSync(path.join(ROOT, target)), `this check imports ${target}`).toBe(true);
      }

      expect(
        await problems(production, 'tools/fixture.ts', importing('../src/core/config')),
      ).toEqual([]);
      expect(
        await problems(production, 'tests/game/fixture.ts', importing('../../src/game/clock')),
      ).toEqual([]);

      const [banned] = await lint(production, 'tools/fixture.ts', importing('../src/game/clock'));
      expect(banned?.ruleId).toBe(LAYER_RULE);
      expect(banned?.message).toContain('layer table');
    });

    it('fails closed on a relative import it cannot resolve', async () => {
      const [unresolved] = await lint(
        production,
        'src/game/fixture.ts',
        importing('../core/no-such-file'),
      );
      expect(unresolved?.ruleId).toBe(LAYER_RULE);
      expect(unresolved?.message).toContain('does not resolve');
    });
  });

  describe('src/core is pure (hard rule 1)', () => {
    const CORE_FILES = ['src/core/fixture.ts', 'src/core/terrain/fixture.ts'];

    const BANNED_IN_CORE: (readonly [expression: string, rule: string])[] = [
      ['Math.random()', PROPERTIES_RULE],
      ['Date.now()', GLOBALS_RULE],
      ['new Date()', GLOBALS_RULE],
      ['window.innerWidth', GLOBALS_RULE],
      ['document.title', GLOBALS_RULE],
      ['navigator.userAgent', GLOBALS_RULE],
      ['performance.now()', GLOBALS_RULE],
      ['localStorage.length', GLOBALS_RULE],
      ['setTimeout(() => {}, 0)', GLOBALS_RULE],
      ['setInterval(() => {}, 0)', GLOBALS_RULE],
      ['requestAnimationFrame(() => {})', GLOBALS_RULE],
      ['console.log(1)', GLOBALS_RULE],
      ['process.env', GLOBALS_RULE],
      // The same globals reached through the global object.
      ['globalThis.performance.now()', GLOBALS_RULE],
      ['globalThis.Math.random()', GLOBALS_RULE],
      ['globalThis.Date.now()', GLOBALS_RULE],
      ['window.setTimeout(() => {}, 0)', GLOBALS_RULE],
      ['self.Date.now()', GLOBALS_RULE],
    ];

    describe.each(CORE_FILES)('in %s', (file) => {
      it.each(BANNED_IN_CORE)('bans %s', async (expression, rule) => {
        expect(await problems(matrix, file, evaluating(expression))).toEqual([rule]);
      });

      it('bans Math.random taken out of Math by destructuring', async () => {
        const code = 'const { random } = Math;\nexport const value = random();\n';
        expect(await problems(matrix, file, code)).toEqual([PROPERTIES_RULE]);
      });

      it('leaves deterministic maths alone', async () => {
        expect(await problems(matrix, file, evaluating('Math.sqrt(2)'))).toEqual([]);
      });
    });

    it.each(BANNED_IN_CORE)('leaves %s alone outside src/core', async (expression) => {
      expect(await problems(matrix, 'src/app/fixture.ts', evaluating(expression))).toEqual([]);
    });

    describe('inline ESLint configuration has no effect', () => {
      const IGNORED = expect.stringContaining("has no effect because you have 'noInlineConfig'");

      it.each([
        '/* eslint-disable */',
        '/* eslint-disable no-restricted-globals */',
        '// eslint-disable-next-line',
        '// eslint-disable-next-line no-restricted-globals',
        '/* eslint no-restricted-globals: "off" */',
      ])('reports Date.now() under %s', async (comment) => {
        const code = `${comment}\n${evaluating('Date.now()')}`;
        expect(await problems(matrix, 'src/core/fixture.ts', code)).toEqual([
          IGNORED,
          GLOBALS_RULE,
        ]);
      });

      const DISABLE_LAYER_RULE = `/* eslint-disable ${LAYER_RULE} */\n`;

      it('keeps the layer rule and the Math.random ban too', async () => {
        const code =
          `/* eslint-disable ${LAYER_RULE}, ${PROPERTIES_RULE} */\n` +
          "import * as thing from '../game/session';\n" +
          'export const used = [thing, Math.random()];\n';
        expect(await problems(matrix, 'src/core/fixture.ts', code)).toEqual([
          IGNORED,
          LAYER_RULE,
          PROPERTIES_RULE,
        ]);
        expect(
          await problems(
            matrix,
            'src/core/terrain/fixture.ts',
            DISABLE_LAYER_RULE + importing('../../game/session'),
          ),
        ).toEqual([IGNORED, LAYER_RULE]);
      });

      it('is honoured outside src/core, so the cases above test the setting and not the comment', async () => {
        expect(
          await problems(
            matrix,
            'src/game/fixture.ts',
            DISABLE_LAYER_RULE + importing('../render/stage'),
          ),
        ).toEqual([]);
      });
    });
  });

  describe('src/game is pure', () => {
    const GAME_FILES = ['src/game/fixture.ts', 'src/game/input/fixture.ts'];

    /** The seeded RNG, for every way to an unseeded random number. */
    const RNG = 'src/core/rng.ts';
    /** src/app, which passes plain values in, for every other global. */
    const APP = 'src/app';

    const BANNED_IN_GAME: (readonly [expression: string, rule: string, instead: string])[] = [
      ['Math.random()', PROPERTIES_RULE, RNG],
      ['Date.now()', GLOBALS_RULE, APP],
      ['new Date()', GLOBALS_RULE, APP],
      ['performance.now()', GLOBALS_RULE, APP],
      ['window.innerWidth', GLOBALS_RULE, APP],
      ['document.title', GLOBALS_RULE, APP],
      ['navigator.userAgent', GLOBALS_RULE, APP],
      ['localStorage.length', GLOBALS_RULE, APP],
      ['setTimeout(() => {}, 0)', GLOBALS_RULE, APP],
      ['setInterval(() => {}, 0)', GLOBALS_RULE, APP],
      ['requestAnimationFrame(() => {})', GLOBALS_RULE, APP],
      // The same globals reached through the global object.
      ['globalThis.performance.now()', GLOBALS_RULE, APP],
      ['self.Date.now()', GLOBALS_RULE, APP],
      // Globals that Node has too, so a headless test would run them without complaint.
      ['crypto.randomUUID()', GLOBALS_RULE, RNG],
      ['crypto.getRandomValues(new Uint8Array(1))', GLOBALS_RULE, RNG],
      ['new Intl.NumberFormat()', GLOBALS_RULE, APP],
      ['queueMicrotask(() => {})', GLOBALS_RULE, APP],
      ["fetch('/levels.json')", GLOBALS_RULE, APP],
      ['Reflect.ownKeys({})', GLOBALS_RULE, APP],
      ['new WeakRef(Number)', GLOBALS_RULE, APP],
      ['new FinalizationRegistry(Number)', GLOBALS_RULE, APP],
      // Math.random past its property ban: an alias, or a key worked out at run time.
      ['(() => { const M = Math; return M.random(); })()', SYNTAX_RULE, RNG],
      ["Math['ran' + 'dom']()", SYNTAX_RULE, RNG],
    ];

    describe.each(GAME_FILES)('in %s', (file) => {
      it.each(BANNED_IN_GAME)('bans %s', async (expression, rule) => {
        expect(await problems(matrix, file, evaluating(expression))).toEqual([rule]);
      });

      it.each([
        'Math.sqrt(2)',
        'Math.hypot(3, 4)',
        'Math.log(2)',
        "Math['max'](1, 2)",
        '(() => { const { min } = Math; return min(1, 2); })()',
      ])('leaves %s alone', async (expression) => {
        expect(await problems(matrix, file, evaluating(expression))).toEqual([]);
      });

      // Text run as code reaches Math.random and every banned global, so two rules report it.
      it.each([
        ["eval('Math.random()')", EVAL_RULE],
        ["(0, eval)('Math.random()')", EVAL_RULE],
        ["new Function('return Math.random()')()", NEW_FUNC_RULE],
        ["Function('return Math.random()')()", NEW_FUNC_RULE],
      ])('reports %s', async (expression, rule) => {
        const found = await problems(matrix, file, evaluating(expression));
        expect(found.sort()).toEqual([GLOBALS_RULE, rule].sort());
        const messages = await lint(matrix, file, evaluating(expression));
        const banned = messages.find((message) => message.ruleId === GLOBALS_RULE);
        expect(banned?.message).toContain(APP);
      });

      // The pure-game block sets no-restricted-syntax, which replaces the options of the src/**
      // blocks, so it has to keep their selectors.
      it.each([
        ['a default export', 'export default 1;\n'],
        ['import.meta.glob', "export const files = import.meta.glob('./*.ts');\n"],
      ])('still reports %s', async (_what, code) => {
        expect(await problems(matrix, file, code)).toEqual([SYNTAX_RULE]);
      });
    });

    it.each(['Date.now()', 'Math.random()'])('leaves %s alone in src/app', async (expression) => {
      expect(await problems(matrix, 'src/app/fixture.ts', evaluating(expression))).toEqual([]);
    });

    // Each ban names where the thing it bans comes from instead: the seeded RNG for a random
    // number, src/app (which passes plain values in) for every other global.
    it.each(BANNED_IN_GAME)(
      'gives %s a message that says what to do instead',
      async (expression, _rule, instead) => {
        const [banned] = await lint(matrix, 'src/game/fixture.ts', evaluating(expression));
        expect(banned?.message).toContain(instead);
      },
    );
  });

  describe('reference directives, which would change the globals of a whole tsc run', () => {
    it.each([
      ['src/core/fixture.ts', '/// <reference lib="dom" />'],
      ['src/ui/fixture.ts', '/// <reference types="node" />'],
      ['tools/fixture.ts', '/// <reference lib="dom" />'],
      ['tests/core/fixture.ts', '/// <reference path="../../src/app/main.ts" />'],
      ['fixture.config.ts', '/// <reference lib="dom" />'],
    ])('bans one in %s: %s', async (file, directive) => {
      const code = `${directive}\nexport const value = 1;\n`;
      expect(await problems(matrix, file, code)).toEqual([REFERENCE_RULE]);
    });
  });

  describe('named exports only', () => {
    const DEFAULT_EXPORTS = [
      'export default 1;\n',
      'const one = 1;\nexport { one as default };\n',
      "const one = 1;\nexport { one as 'default' };\n",
    ];

    const DEFAULT_RE_EXPORTS = [
      "export { SESSION_STEP_SECONDS as default } from '../game/session';\n",
      "export { SESSION_STEP_SECONDS as 'default' } from '../game/session';\n",
      "export * as default from '../game/session';\n",
    ];

    const NAMED_RE_EXPORTS = [
      "export { SESSION_STEP_SECONDS as step } from '../game/session';\n",
      "export * as session from '../game/session';\n",
      "export * from '../game/session';\n",
    ];

    // Folders with and without the import.meta.glob ban, which sets the same ESLint rule.
    describe.each([
      'src/core',
      'src/game',
      'src/game/input',
      'src/app',
      'src/render',
      'tools',
      'tests/core',
    ])('under %s', (folder) => {
      it.each(DEFAULT_EXPORTS)('bans %j', async (code) => {
        expect(await problems(matrix, `${folder}/fixture.ts`, code)).toEqual([SYNTAX_RULE]);
      });

      it('accepts a named export', async () => {
        expect(await problems(matrix, `${folder}/fixture.ts`, evaluating('1'))).toEqual([]);
      });
    });

    // In src/render, which may import src/game, so that the layer rule stays quiet.
    it.each(DEFAULT_RE_EXPORTS)('bans %j', async (code) => {
      expect(await problems(matrix, 'src/render/fixture.ts', code)).toEqual([SYNTAX_RULE]);
    });

    it('bans a namespace re-exported under the string name "default"', async () => {
      // The boundaries plugin also reports this form, because it reads 'default' as the import.
      const code = "export * as 'default' from '../game/session';\n";
      expect(await problems(matrix, 'src/render/fixture.ts', code)).toContain(SYNTAX_RULE);
    });

    it.each(NAMED_RE_EXPORTS)('accepts %j', async (code) => {
      expect(await problems(matrix, 'src/render/fixture.ts', code)).toEqual([]);
    });
  });

  describe('import.meta.glob, which the layer rules cannot see', () => {
    const globbing = (pattern: string): string =>
      `export const found = import.meta.glob('${pattern}');\n`;

    it.each([
      'src/core',
      'src/game',
      'src/game/input',
      'src/render',
      'src/ui',
      'src/systems',
      'tools',
    ])('is banned under %s', async (folder) => {
      const file = `${folder}/fixture.ts`;
      const pattern = `${specifierFrom(folder, 'src/systems')}/*.json`;
      expect(await problems(matrix, file, globbing(pattern))).toEqual([SYNTAX_RULE]);
      expect(
        await problems(
          matrix,
          file,
          `export const found = import.meta.glob<{ id: string }>('${pattern}', { eager: true });\n`,
        ),
      ).toEqual([SYNTAX_RULE]);
    });

    it.each(['src/app', 'src/app/boot', 'tests/golden'])('is allowed under %s', async (folder) => {
      const pattern = `${specifierFrom(folder, 'src/systems')}/*.json`;
      expect(await problems(matrix, `${folder}/fixture.ts`, globbing(pattern))).toEqual([]);
    });

    it('leaves the other import.meta properties alone', async () => {
      expect(await problems(matrix, 'tools/fixture.ts', evaluating('import.meta.dirname'))).toEqual(
        [],
      );
      expect(await problems(matrix, 'tools/fixture.ts', evaluating('import.meta.url'))).toEqual([]);
      expect(
        await problems(matrix, 'src/game/fixture.ts', evaluating('import.meta.env.DEV')),
      ).toEqual([]);
    });
  });
});
