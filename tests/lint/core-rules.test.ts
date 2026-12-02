import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint, type Linter } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

/*
 * Permanent proof of the two lint blocks for src/core beyond the layer rules (lifted from Planet
 * Golf with the hot-path list of docs/02 and docs/03):
 *
 *   - Engine-dependent maths (Math.sin and friends, and the ** operator) is named in
 *     src/core/maths.ts and nowhere else in src/core.
 *   - The hot-path files do not allocate outside functions named create*.
 *
 * Like boundaries.test.ts, each case lints a few lines of source through the ESLint Node API as
 * if they were saved at a given path, and nothing is written to disk. Each banned case stands
 * beside an allowed one, so a rule that reports everything, or a path that ESLint silently skips,
 * fails here too.
 */

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

const GLOBALS_RULE = 'no-restricted-globals';
const PROPERTIES_RULE = 'no-restricted-properties';
const SYNTAX_RULE = 'no-restricted-syntax';

/** The repo's configuration exactly as `npm run lint` uses it. */
const eslint = new ESLint({ cwd: ROOT });

const lint = async (file: string, code: string): Promise<Linter.LintMessage[]> => {
  const results = await eslint.lintText(code, { filePath: path.join(ROOT, file) });
  expect(results, `ESLint skipped ${file}`).toHaveLength(1);
  return results[0]?.messages ?? [];
};

/**
 * The rule id of each error. A warning, a parse failure or an "ignored file" notice shows up as
 * text instead, so it can never pass for a clean result or for the expected rule.
 */
const problems = async (file: string, code: string): Promise<string[]> =>
  (await lint(file, code)).map((message) =>
    message.severity === 2 && message.ruleId !== null
      ? message.ruleId
      : `unexpected: ${message.message}`,
  );

const evaluating = (expression: string): string => `export const value = ${expression};\n`;

/** One file beside the others, one in a folder below, and one of the hot-path files. */
const CORE_FILES = ['src/core/fixture.ts', 'src/core/terrain/fixture.ts', 'src/core/step.ts'];
const MATHS_FILE = 'src/core/maths.ts';
const OUTSIDE_CORE = ['src/game/fixture.ts', 'tools/fixture.ts', 'tests/core/fixture.ts'];

/** The Math functions ECMAScript does not specify exactly. */
const ENGINE_DEPENDENT = [
  ...['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2'],
  ...['sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh'],
  ...['exp', 'expm1', 'log', 'log1p', 'log2', 'log10'],
  ...['pow', 'hypot', 'cbrt'],
];

/** The ones the language specifies exactly, which core code calls directly. */
const EXACT = ['sqrt', 'abs', 'floor', 'ceil', 'round', 'min', 'max', 'sign', 'imul'];

const POWER_OPERATOR = [
  ['**', evaluating('2 ** 3')],
  ['**=', 'let value = 2;\nvalue **= 3;\nexport const result = value;\n'],
] as const;

/** The built-in rules that catch text run as code however eval and Function are reached. */
const EVAL_RULE = 'no-eval';
const NEW_FUNC_RULE = 'no-new-func';

/**
 * Ways past hard rule 1 that the first bans and the ES2022-only core typecheck both let through: the
 * clock and the device through Intl, Math.random by another name, results that hang on garbage
 * collection, and text run as code. Each is source with the rules it must break.
 */
const PURITY_DODGES: readonly (readonly [what: string, code: string, rules: readonly string[]])[] =
  [
    ['Intl', evaluating('new Intl.DateTimeFormat().format()'), [GLOBALS_RULE]],
    [
      'Reflect',
      evaluating("(Reflect.get(Math, 'random') as () => number)()"),
      [GLOBALS_RULE, SYNTAX_RULE],
    ],
    ['WeakRef', evaluating('new WeakRef(Number)'), [GLOBALS_RULE]],
    ['FinalizationRegistry', evaluating('new FinalizationRegistry(Number)'), [GLOBALS_RULE]],
    ['eval', evaluating("eval('1')"), [GLOBALS_RULE, EVAL_RULE]],
    ['eval called indirectly', evaluating("(0, eval)('1')"), [GLOBALS_RULE, EVAL_RULE]],
    ['Function', evaluating("new Function('return 1')"), [GLOBALS_RULE, NEW_FUNC_RULE]],
    ['Function without new', evaluating("Function('return 1')"), [GLOBALS_RULE, NEW_FUNC_RULE]],
    ['an alias of Math', 'const M = Math;\nexport const value = M.random();\n', [SYNTAX_RULE]],
    [
      'a key into Math worked out at run time',
      "const key = 'random';\nexport const value = Math[key]();\n",
      [SYNTAX_RULE],
    ],
  ];

/** Identifiers named Math that are not the global, which the alias selector must leave alone. */
const NOT_THE_GLOBAL_MATH = [
  ['a property name', 'const q = { Math: 1 };\nexport const value = q.Math;\n'],
  ['Math.name and the constants', evaluating('Math.sqrt(Math.PI)')],
] as const;

const DEFAULT_EXPORT = 'export default 1;\n';
const GLOB = "export const found = import.meta.glob('../systems/*.json');\n";

/** The hot path (eslint.config.js, HOT_PATH_FILES): the files that run every step. */
const HOT_NAMES = [
  ...['step', 'collide', 'bodies', 'world', 'predict', 'events'],
  ...['lander', 'landing', 'journey'],
];
const HOT_FILES = HOT_NAMES.map((name) => `src/core/${name}.ts`);

/** Every file docs/02 places in src/core for step 1, hot or not. */
const CORE_NAMES = [
  ...['maths', 'angles', 'rng', 'types', 'config', 'feel', 'events', 'schema', 'serialise'],
  ...['terrain', 'system', 'bodies', 'collide', 'lander', 'landing', 'step', 'journey'],
  ...['world', 'predict', 'orbit', 'strand', 'validate', 'flight', 'fuzz'],
];

/** Not hot: other core files, a hot name in a folder below, and a hot name in another layer. */
const NOT_HOT_FILES = [
  'src/core/fixture.ts',
  'src/core/config.ts',
  'src/core/terrain.ts',
  'src/core/terrain/step.ts',
  'src/game/step.ts',
];

/** A function declaration returning a number, as source. */
const declaring = (name: string, params: string, body: readonly string[]): string =>
  `export function ${name}(${params}): number {\n${body.map((line) => `  ${line}\n`).join('')}}\n`;

interface Construct {
  readonly what: string;
  readonly params: string;
  readonly body: readonly string[];
}

/** One snippet per banned construct. Each holds that construct and none of the others. */
const ALLOCATIONS: readonly Construct[] = [
  { what: 'an object literal', params: '', body: ['const made = { a: 1 };', 'return made.a;'] },
  { what: 'an array literal', params: '', body: ['const made = [1, 2];', 'return made.length;'] },
  {
    what: 'a template string',
    params: 'a: number',
    body: ['const made = `${a}`;', 'return made.length;'],
  },
  { what: 'a spread', params: 'values: number[]', body: ['return Math.max(...values);'] },
  { what: 'a rest parameter', params: '...values: number[]', body: ['return values.length;'] },
  {
    what: 'object destructuring',
    params: 'q: { a: number }',
    body: ['const { a } = q;', 'return a;'],
  },
  {
    what: 'array destructuring',
    params: 'values: number[]',
    body: ['const [first = 0] = values;', 'return first;'],
  },
  {
    what: 'for...of',
    params: 'values: number[]',
    body: ['let total = 0;', 'for (const value of values) total += value;', 'return total;'],
  },
  {
    what: 'for...in',
    params: 'q: { a: number }',
    body: ['let total = 0;', 'for (const key in q) total += key.length;', 'return total;'],
  },
  {
    what: 'new',
    params: '',
    body: ['const made = new Float64Array(4);', 'return made.length;'],
  },
];

const OBJECT_LITERAL = ALLOCATIONS[0];
if (!OBJECT_LITERAL) throw new Error('ALLOCATIONS is empty');

/** A guard that throws a constant message: the one `new` a hot function may write. */
const GUARD: Construct = {
  what: 'a guard that throws a new error',
  params: 'a: number',
  body: ["if (a < 0) throw new RangeError('a must not be negative');", 'return a;'],
};

const FUNCTION_VALUES = [
  ['an arrow function at module level', 'export const add = (a: number): number => a + 1;\n'],
  [
    'a function expression at module level',
    'export const add = function (a: number): number {\n  return a + 1;\n};\n',
  ],
  [
    'an arrow function inside a function',
    declaring('sum', 'values: number[]', ['return values.reduce((a, b) => a + b, 0);']),
  ],
  [
    'an arrow function inside a create* function',
    declaring('createSum', 'values: number[]', ['return values.reduce((a, b) => a + b, 0);']),
  ],
  ['a class method', 'export class Thing {\n  size(): number {\n    return 1;\n  }\n}\n'],
] as const;

describe('ESLint rules for src/core', { timeout: 30_000 }, () => {
  beforeAll(async () => {
    // Loading the config, the TypeScript parser and the plugins takes a second or two, once.
    await eslint.lintText('', { filePath: path.join(ROOT, 'src/core/fixture.ts') });
  }, 120_000);

  describe('engine-dependent maths lives in src/core/maths.ts', () => {
    describe.each(CORE_FILES)('in %s', (file) => {
      it.each(ENGINE_DEPENDENT)('bans Math.%s', async (name) => {
        expect(await problems(file, evaluating(`Math.${name}(0.5)`))).toEqual([PROPERTIES_RULE]);
      });

      it.each(EXACT)('leaves Math.%s alone, which the language specifies exactly', async (name) => {
        expect(await problems(file, evaluating(`Math.${name}(0.5)`))).toEqual([]);
      });

      it('leaves the constants on Math alone', async () => {
        expect(await problems(file, evaluating('Math.PI'))).toEqual([]);
      });

      it('bans a function taken out of Math by destructuring or by a string key', async () => {
        const destructured = 'const { sin } = Math;\nexport const value = sin(0.5);\n';
        expect(await problems(file, destructured)).toEqual([PROPERTIES_RULE]);
        expect(await problems(file, evaluating("Math['sin'](0.5)"))).toEqual([PROPERTIES_RULE]);
      });

      it.each(POWER_OPERATOR)('bans the %s operator', async (_operator, code) => {
        expect(await problems(file, code)).toEqual([SYNTAX_RULE]);
      });

      it('leaves the other arithmetic operators alone', async () => {
        const code = 'let value = 2 * 3;\nvalue *= 3;\nexport const result = value;\n';
        expect(await problems(file, code)).toEqual([]);
      });

      it('still bans Math.random, a default export and import.meta.glob', async () => {
        // Each new block replaces the options of an earlier one, so the earlier bans are repeated.
        expect(await problems(file, evaluating('Math.random()'))).toEqual([PROPERTIES_RULE]);
        expect(await problems(file, DEFAULT_EXPORT)).toEqual([SYNTAX_RULE]);
        expect(await problems(file, GLOB)).toEqual([SYNTAX_RULE]);
      });
    });

    it('says where to find the function instead', async () => {
      const [banned] = await lint('src/core/fixture.ts', evaluating('Math.atan2(1, 2)'));
      expect(banned?.message).toContain('src/core/maths.ts');
      const [power] = await lint('src/core/fixture.ts', evaluating('2 ** 3'));
      expect(power?.message).toContain('src/core/maths.ts');
    });

    describe(`in ${MATHS_FILE}, the one place that names them`, () => {
      it.each(ENGINE_DEPENDENT)('allows Math.%s', async (name) => {
        expect(await problems(MATHS_FILE, evaluating(`Math.${name}`))).toEqual([]);
      });

      it.each(POWER_OPERATOR)('allows the %s operator', async (_operator, code) => {
        expect(await problems(MATHS_FILE, code)).toEqual([]);
      });

      it('keeps every other core rule', async () => {
        expect(await problems(MATHS_FILE, evaluating('Math.random()'))).toEqual([PROPERTIES_RULE]);
        expect(await problems(MATHS_FILE, evaluating('Date.now()'))).toEqual([GLOBALS_RULE]);
        expect(await problems(MATHS_FILE, DEFAULT_EXPORT)).toEqual([SYNTAX_RULE]);
        expect(await problems(MATHS_FILE, GLOB)).toEqual([SYNTAX_RULE]);
      });
    });

    describe.each(OUTSIDE_CORE)('in %s, outside src/core', (file) => {
      it('allows every Math function and the ** operator', async () => {
        const all = ENGINE_DEPENDENT.map((name) => `Math.${name}`).join(', ');
        expect(await problems(file, evaluating(`[${all}]`))).toEqual([]);
        for (const [, code] of POWER_OPERATOR) expect(await problems(file, code)).toEqual([]);
      });
    });
  });

  describe('src/core stays pure past the first bans (hard rule 1)', () => {
    /** The rule ids of a lint, sorted, since two rules can report at the same place. */
    const sorted = async (file: string, code: string): Promise<string[]> =>
      (await problems(file, code)).sort();
    const dodge = (what: string): string => {
      const found = PURITY_DODGES.find(([name]) => name === what);
      if (found === undefined) throw new Error(`no case named ${what}`);
      return found[1];
    };

    describe.each([...CORE_FILES, MATHS_FILE])('in %s', (file) => {
      it.each(PURITY_DODGES)('bans %s', async (_what, code, rules) => {
        expect(await sorted(file, code)).toEqual([...rules].sort());
      });

      it.each(NOT_THE_GLOBAL_MATH)('leaves Math alone as %s', async (_what, code) => {
        expect(await problems(file, code)).toEqual([]);
      });
    });

    it('says why', async () => {
      const [intl] = await lint('src/core/fixture.ts', dodge('Intl'));
      expect(intl?.message).toContain('time zone');
      const [alias] = await lint('src/core/fixture.ts', dodge('an alias of Math'));
      expect(alias?.message).toContain('alias of Math');
    });

    // The pure-game block bans every one of these in src/game as well, by the same rules (its
    // own cases are in tests/lint/boundaries.test.ts): each is a way to a random number, the
    // device or the garbage collector that ES2022 has, so tsconfig.game.json lets it through.
    describe.each(OUTSIDE_CORE)('in %s, outside src/core', (file) => {
      it.each(PURITY_DODGES)(
        'allows %s, unless src/game bans it too',
        async (_what, code, rules) => {
          const banned = file.startsWith('src/game/');
          expect(await sorted(file, code)).toEqual(banned ? [...rules].sort() : []);
        },
      );
    });
  });

  describe('the hot path does not allocate', () => {
    it.each(CORE_NAMES)('src/core/%s.ts is checked only if it is a hot-path file', async (name) => {
      const { params, body } = OBJECT_LITERAL;
      expect(await problems(`src/core/${name}.ts`, declaring('measure', params, body))).toEqual(
        HOT_NAMES.includes(name) ? [SYNTAX_RULE] : [],
      );
    });

    it('covers every hot-path file with a core file name', () => {
      expect(HOT_NAMES.filter((name) => !CORE_NAMES.includes(name))).toEqual([]);
    });

    describe.each(HOT_FILES)('in %s', (file) => {
      it.each(ALLOCATIONS)('bans $what in a function', async ({ params, body }) => {
        expect(await problems(file, declaring('measure', params, body))).toEqual([SYNTAX_RULE]);
      });

      it.each(ALLOCATIONS)('allows $what in a function named create*', async ({ params, body }) => {
        expect(await problems(file, declaring('createMeasure', params, body))).toEqual([]);
      });

      it.each(FUNCTION_VALUES)('bans %s', async (_what, code) => {
        expect(await problems(file, code)).toEqual([SYNTAX_RULE]);
      });

      it('allows a guard that throws a new error', async () => {
        expect(await problems(file, declaring('measure', GUARD.params, GUARD.body))).toEqual([]);
      });

      it('allows the code a step is made of', async () => {
        // Loops over typed arrays, fields of caller-owned records, exact maths and plain calls.
        const code =
          "import { sin } from './maths';\n" +
          'interface Probe {\n  x: number;\n  hits: number;\n}\n' +
          declaring('advance', 'probe: Probe, bodies: Float64Array, count: number', [
            "if (count < 0) throw new RangeError('count must not be negative');",
            'let nearest = -1;',
            'let best = Infinity;',
            'for (let i = 0; i < count; i++) {',
            '  const dx = bodies[4 * i] - probe.x;',
            '  const d2 = dx * dx;',
            '  if (d2 < best) {',
            '    best = d2;',
            '    nearest = i;',
            '  }',
            '}',
            'probe.x += Math.sqrt(best) * sin(probe.x);',
            'probe.hits |= nearest >= 0 ? 1 << nearest : 0;',
            'return nearest;',
          ]);
        expect(await problems(file, code)).toEqual([]);
      });

      it('allows allocation at module level, where scratch and lookup tables are made', async () => {
        const code =
          'export const Kind = { none: 0, contact: 1 } as const;\n' +
          'export const names = [`none`, `contact`];\n' +
          'export const scratch = new Float64Array(4);\n' +
          'export const [first] = names;\n';
        expect(await problems(file, code)).toEqual([]);
      });
    });

    describe('the edges of the two exemptions', () => {
      const file = 'src/core/step.ts';

      it.each(['recreateMeasure', 'Create', 'measureCreate', 'make'])(
        'checks a function named %s, which does not start with create',
        async (name) => {
          const { params, body } = OBJECT_LITERAL;
          expect(await problems(file, declaring(name, params, body))).toEqual([SYNTAX_RULE]);
        },
      );

      /** `outer`, with `inner` declared inside it and called. `body` is the inner function's. */
      const nesting = (outer: string, inner: string, body: readonly string[]): string =>
        declaring(outer, '', [
          ...declaring(inner, '', body).replace('export ', '').trimEnd().split('\n'),
          `return ${inner}();`,
        ]);

      it('bans a function declared inside a function, which is a closure made on every call', async () => {
        const code = nesting('measure', 'inner', ['return 1;']);
        expect(await problems(file, code)).toEqual([SYNTAX_RULE]);
        const [banned] = await lint(file, code);
        expect(banned?.message).toContain('module level');
      });

      it('allows a function declared inside a create* function, and still checks its body', async () => {
        expect(await problems(file, nesting('createMeasure', 'inner', ['return 1;']))).toEqual([]);
        expect(
          await problems(file, nesting('createMeasure', 'measure', OBJECT_LITERAL.body)),
        ).toEqual([SYNTAX_RULE]);
      });

      it('checks a create* function declared inside another function', async () => {
        // Once for being declared there, once for the object literal the outer function now holds.
        expect(
          await problems(file, nesting('measure', 'createMeasure', OBJECT_LITERAL.body)),
        ).toEqual([SYNTAX_RULE, SYNTAX_RULE]);
      });

      it('bans a new error that is not thrown where it is made', async () => {
        const code = declaring('measure', 'a: number', [
          "const error = new RangeError('a must not be negative');",
          'if (a < 0) throw error;',
          'return a;',
        ]);
        expect(await problems(file, code)).toEqual([SYNTAX_RULE]);
      });

      it('bans a guard whose message is a template string', async () => {
        const code = declaring('measure', 'a: number', [
          'if (a < 0) throw new RangeError(`${a} is negative`);',
          'return a;',
        ]);
        expect(await problems(file, code)).toEqual([SYNTAX_RULE]);
      });

      it('does not mistake a type for an allocation', async () => {
        // An object type, a tuple type, a template literal type, and a function type with a rest.
        const params = 'q: { a: number }, pair: [number, number], sum: (...v: number[]) => number';
        const code = declaring('measure', params, [
          "const key: `a${string}` = 'a';",
          'return q.a + pair[0] + key.length + sum(1, 2);',
        ]);
        expect(await problems(file, code)).toEqual([]);
      });

      it('does not mistake an overload signature for a nested function', async () => {
        const code =
          'export function pick(a: number): number;\n' +
          'export function pick(a: number, b?: number): number {\n' +
          '  return b === undefined ? a : b;\n' +
          '}\n';
        expect(await problems(file, code)).toEqual([]);
      });

      it('says how to fix it', async () => {
        const { params, body } = OBJECT_LITERAL;
        const [banned] = await lint(file, declaring('measure', params, body));
        expect(banned?.message).toContain('create*');
      });
    });

    describe.each(NOT_HOT_FILES)('in %s, which is not a hot-path file', (file) => {
      it.each(ALLOCATIONS)('allows $what in a function', async ({ params, body }) => {
        expect(await problems(file, declaring('measure', params, body))).toEqual([]);
      });

      it.each(FUNCTION_VALUES)('allows %s', async (_what, code) => {
        expect(await problems(file, code)).toEqual([]);
      });
    });
  });
});
