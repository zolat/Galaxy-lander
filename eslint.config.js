// @ts-check
import js from '@eslint/js';
import prettier from 'eslint-config-prettier/flat';
import { createConfig } from 'eslint-plugin-boundaries/config';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/*
 * Layer boundaries. This encodes the layer table in docs/02-architecture.md, so a change to one
 * needs the same change in the other. tests/lint/boundaries.test.ts holds the same table and lints
 * every pair of importing folder and import target, so widening or narrowing a policy fails it.
 *
 * eslint-plugin-boundaries 7 checks local files, npm packages and Node built-ins with the single
 * boundaries/dependencies rule. The default is "disallow", so anything not granted below is an
 * error. When several policies match an import, the last one decides.
 */

/** @param {...string} types */
const from = (...types) => ({ element: { type: types } });
/** @param {...string} types */
const toLayer = (...types) => ({ to: { element: { type: types } } });
/** @param {...string} sources */
const toPackage = (...sources) => ({ to: { module: { origin: 'external', source: sources } } });

const TO_ANY_LOCAL_FILE = { to: { module: { origin: 'local' } } };
const TO_ANY_PACKAGE = { to: { module: { origin: 'external' } } };
const TO_NODE_BUILTIN = { to: { module: { origin: 'core' } } };
const TO_UNRESOLVED_FILE = { to: { module: { origin: 'local' }, element: { isUnknown: true } } };

/** One element per folder. Imports inside one element are never checked. */
const elements = [
  ...['core', 'game', 'render', 'ui', 'app', 'systems'].map((type) => ({
    type,
    pattern: `src/${type}`,
    partialMatch: false,
  })),
  { type: 'tools', pattern: 'tools', partialMatch: false },
  { type: 'tests', pattern: 'tests', partialMatch: false },
];

const policies = [
  // The layer table.
  { from: from('core'), allow: toPackage('zod') },
  { from: from('game'), allow: toLayer('core') },
  { from: from('render'), allow: toLayer('core', 'game') },
  { from: from('ui'), allow: [toLayer('game'), toPackage('preact', '@preact/signals')] },
  { from: from('app'), allow: toLayer('core', 'game', 'render', 'ui', 'systems') },
  { from: from('tools'), allow: [toLayer('core', 'systems'), TO_NODE_BUILTIN, TO_ANY_PACKAGE] },

  // Fail closed: an import the resolver cannot place in a layer is an error, not a free pass.
  {
    disallow: TO_UNRESOLVED_FILE,
    message:
      '"{{{ dependency.source }}}" does not resolve to a file inside a known layer, so the layer rules cannot check it.',
  },
  { from: from('tests'), allow: [TO_ANY_LOCAL_FILE, TO_NODE_BUILTIN, TO_ANY_PACKAGE] },

  // Hard rule 7: PixiJS only under src/render. This also binds tools and tests.
  {
    disallow: toPackage('pixi.js'),
    message:
      'pixi.js may only be imported under src/render (hard rule 7). Game state never lives in display objects.',
  },
  { from: from('render'), allow: toPackage('pixi.js') },
];

/*
 * Hard rule 1: src/core is pure, deterministic and headless. Each ban says what to do instead.
 * tsconfig.core.json backs this up by leaving the DOM and Node types out of the core typecheck.
 */
const NO_CLOCK =
  'src/core must be deterministic (hard rule 1). Take time as an argument from the caller.';
const NO_DOM = 'src/core has no DOM (hard rule 1). It must run headless in Node.';
const NO_GLOBAL_OBJECT =
  'src/core may not go through the global object (hard rule 1). It reaches every global banned here, such as Date and Math.random.';
const NO_TIMERS =
  'src/core has no timers or frame callbacks (hard rule 1). The loop lives in src/app and calls step().';
const NO_LOCALE =
  'src/core must not depend on the device (hard rule 1). Intl reads its clock, locale and time zone.';
const NO_REFLECT =
  'src/core may not reach a property by a string through Reflect (hard rule 1). It gets past the Math bans here.';
const NO_GC_OBSERVER =
  'src/core must be deterministic (hard rule 1). A weak reference makes results depend on when garbage is collected.';
const NO_EVAL =
  'src/core may not run text as code (hard rule 1). It reaches every global banned here, and a content security policy may forbid it.';

const coreRestrictedGlobals = [
  // Banning the global objects themselves also covers globalThis.Date, window.setTimeout and so on.
  { name: 'globalThis', message: NO_GLOBAL_OBJECT },
  { name: 'self', message: NO_GLOBAL_OBJECT },
  { name: 'Date', message: NO_CLOCK },
  { name: 'performance', message: NO_CLOCK },
  { name: 'window', message: NO_DOM },
  { name: 'document', message: NO_DOM },
  { name: 'navigator', message: NO_DOM },
  {
    name: 'localStorage',
    message: `${NO_DOM} Persistence belongs to the app, outside the pure layers.`,
  },
  { name: 'setTimeout', message: NO_TIMERS },
  { name: 'setInterval', message: NO_TIMERS },
  { name: 'requestAnimationFrame', message: NO_TIMERS },
  {
    name: 'console',
    message: 'src/core is pure (hard rule 1). Return data or push an event instead of logging.',
  },
  {
    name: 'process',
    message:
      'src/core must run the same in the browser and in Node (hard rule 1). No Node globals.',
  },
  // ES2022 globals, which the core typecheck lets through, that reach the clock, the device, a
  // banned global by another name, or the garbage collector.
  { name: 'Intl', message: NO_LOCALE },
  { name: 'Reflect', message: NO_REFLECT },
  { name: 'WeakRef', message: NO_GC_OBSERVER },
  { name: 'FinalizationRegistry', message: NO_GC_OBSERVER },
  { name: 'eval', message: NO_EVAL },
  { name: 'Function', message: NO_EVAL },
];

const mathRandomBan = {
  object: 'Math',
  property: 'random',
  message: 'src/core must be deterministic (hard rule 1). Use the seeded RNG in src/core/rng.ts.',
};

/*
 * src/game is pure as well (docs/02, the notes under the layer table): it advances in whole ticks
 * and is tested headless with no clock, so it reads no DOM, clock or timer and draws no unseeded
 * random number. Math.random is its one Math ban. The bans on engine-dependent Math functions
 * stay in core, which owns the simulation that replays must reproduce. Each ban says what to do
 * instead. tsconfig.game.json backs this up by typechecking src/game with no DOM, Node or Vite
 * types, which also rejects the browser globals not named here (matchMedia, innerWidth and so on).
 */
const GAME_NO_CLOCK =
  'src/game advances in whole ticks and never reads a clock. Take the time, or a tick count, as an argument from src/app.';
const GAME_NO_DOM =
  'src/game has no DOM, so it runs and is tested headless. src/app reads the page and passes plain values in.';
const GAME_NO_GLOBAL_OBJECT =
  'src/game may not go through the global object. It reaches every global banned here, such as Date and Math.random. Take what you need as an argument from src/app.';
const GAME_NO_TIMERS =
  'src/game has no timers or frame callbacks. Count ticks in the game state; the loop lives in src/app.';
const GAME_NO_CRYPTO =
  'src/game must be repeatable from its inputs, and crypto draws unseeded random numbers. Use the seeded RNG in src/core/rng.ts (createRng, nextFloat).';
const GAME_NO_LOCALE =
  'src/game must not depend on the device: Intl reads its clock, locale and time zone. Formatting lives in src/ui; src/app passes anything else in.';
const GAME_NO_MICROTASKS =
  'src/game runs in whole ticks and queues no work for later. Count ticks in the game state; the loop lives in src/app.';
const GAME_NO_NETWORK =
  'src/game reads no network. src/app fetches what is needed and passes plain values in.';
const GAME_NO_REFLECT =
  'src/game may not reach a property by a string through Reflect. It gets past the Math.random ban. Take what you need as an argument from src/app.';
const GAME_NO_GC_OBSERVER =
  'src/game must be repeatable from its inputs, and a weak reference makes results depend on when garbage is collected. Keep what you need in the game state, or take it as an argument from src/app.';
const GAME_NO_EVAL =
  'src/game may not run text as code. It reaches Math.random and every global banned here, and a content security policy may forbid it. Take what you need as an argument from src/app.';

const gameRestrictedGlobals = [
  { name: 'globalThis', message: GAME_NO_GLOBAL_OBJECT },
  { name: 'self', message: GAME_NO_GLOBAL_OBJECT },
  { name: 'Date', message: GAME_NO_CLOCK },
  { name: 'performance', message: GAME_NO_CLOCK },
  { name: 'window', message: GAME_NO_DOM },
  { name: 'document', message: GAME_NO_DOM },
  { name: 'navigator', message: GAME_NO_DOM },
  {
    name: 'localStorage',
    message: `${GAME_NO_DOM} Persistence belongs to the app, outside the pure layers.`,
  },
  { name: 'setTimeout', message: GAME_NO_TIMERS },
  { name: 'setInterval', message: GAME_NO_TIMERS },
  { name: 'requestAnimationFrame', message: GAME_NO_TIMERS },
  // Globals that Node has as well, so the headless tests would run them without complaint. The
  // ones from Intl on are ES2022, so tsconfig.game.json lets them through too.
  { name: 'crypto', message: GAME_NO_CRYPTO },
  { name: 'queueMicrotask', message: GAME_NO_MICROTASKS },
  { name: 'fetch', message: GAME_NO_NETWORK },
  { name: 'Intl', message: GAME_NO_LOCALE },
  { name: 'Reflect', message: GAME_NO_REFLECT },
  { name: 'WeakRef', message: GAME_NO_GC_OBSERVER },
  { name: 'FinalizationRegistry', message: GAME_NO_GC_OBSERVER },
  { name: 'eval', message: GAME_NO_EVAL },
  { name: 'Function', message: GAME_NO_EVAL },
];

const gameMathRandomBan = {
  object: 'Math',
  property: 'random',
  message:
    'src/game must be repeatable from its inputs. Use the seeded RNG in src/core/rng.ts (createRng, nextFloat).',
};

/*
 * The Math functions whose result ECMAScript leaves to the engine, so two devices can differ in
 * the last bit. src/core names them in maths.ts only, which keeps cross-device replays a one-file
 * change. Math.sqrt, abs, floor, ceil, round, min, max, sign and imul are exactly specified and
 * stay free to use.
 */
const ENGINE_DEPENDENT_MATH = [
  ...['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2'],
  ...['sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh'],
  ...['exp', 'expm1', 'log', 'log1p', 'log2', 'log10'],
  ...['pow', 'hypot', 'cbrt'],
];

const engineMathBans = ENGINE_DEPENDENT_MATH.map((property) => ({
  object: 'Math',
  property,
  message: `Math.${property} can differ between engines. Import it from src/core/maths.ts, the one place that names it.`,
}));

/*
 * Math named any way but Math.name, or Math['name'] with a literal key, is out of sight of the
 * no-restricted-properties bans: an alias (const M = Math), a key worked out at run time, or Math
 * passed to a function. Destructuring is left out because no-restricted-properties checks it.
 * The other exclusions are places where an identifier named Math is not the global.
 */
const mathAliasSelector = {
  selector: [
    'Identifier[name="Math"]:not(',
    'MemberExpression[computed=false] > Identifier.object,',
    'MemberExpression[property.type="Literal"] > Identifier.object,',
    'MemberExpression[computed=false] > Identifier.property,',
    'Property[computed=false] > Identifier.key,',
    'VariableDeclarator[id.type="ObjectPattern"] > Identifier.init)',
  ].join(' '),
  message:
    'Name Math only as Math.name in src/core (hard rule 1). An alias of Math, or a key worked out at run time, gets past the bans on Math.random and on the functions that differ between engines.',
};

/** The same selector for src/game, where Math.random is the one Math ban to keep in sight. */
const gameMathAliasSelector = {
  selector: mathAliasSelector.selector,
  message:
    'Name Math only as Math.name in src/game. An alias of Math, or a key worked out at run time, gets past the Math.random ban. Use the seeded RNG in src/core/rng.ts (createRng, nextFloat).',
};

const NO_POWER_OPERATOR =
  'The ** operator is Math.pow, which can differ between engines. Multiply, or import pow from src/core/maths.ts.';

const powerOperatorSelectors = [
  { selector: 'BinaryExpression[operator="**"]', message: NO_POWER_OPERATOR },
  { selector: 'AssignmentExpression[operator="**="]', message: NO_POWER_OPERATOR },
];

/*
 * The hot path: the files that run every step, for play and for every preview. They must not
 * allocate, because a garbage collection pause shows up as a dropped frame (docs/03, Determinism
 * across engines, and docs/07, Conventions). tests/lint/core-rules.test.ts proves each selector.
 * Some of these files arrive with the lander; a name on the list binds the file once it exists.
 */
const HOT_PATH_FILES = [
  'src/core/{step,collide,bodies,world,predict,events,lander,landing,journey}.ts',
];

const NO_CLOSURES =
  'No function values in a hot-path file: a closure is an allocation. Write a function declaration.';

/** Constructs that allocate, or that hide an iterator or a copy. */
const HOT_PATH_ALLOCATIONS = [
  ['ObjectExpression', 'object literal'],
  ['ArrayExpression', 'array literal'],
  ['TemplateLiteral', 'template string'],
  ['SpreadElement', 'spread'],
  // The receiving end of a spread: the arguments are gathered into a new array on every call.
  // Only as a parameter of the function itself, so a rest in a function type is left alone.
  ['> RestElement', 'rest parameter'],
  ['ObjectPattern', 'object destructuring'],
  ['ArrayPattern', 'array destructuring'],
  ['ForOfStatement', 'for...of'],
  ['ForInStatement', 'for...in'],
  // A guard may throw a new error: the path that allocates is the one that ends the run.
  [':not(ThrowStatement) > NewExpression', 'new'],
];

/** The allocators are the functions named create*. Everything else in the file is checked. */
const OUTSIDE_AN_ALLOCATOR = 'FunctionDeclaration:not([id.name=/^create/])';

const hotPathSelectors = [
  { selector: 'ArrowFunctionExpression', message: NO_CLOSURES },
  { selector: 'FunctionExpression', message: NO_CLOSURES },
  {
    // The third way to write a closure. The two above are function values, banned anywhere.
    selector: `${OUTSIDE_AN_ALLOCATOR} FunctionDeclaration`,
    message:
      'No function declared inside a hot-path function: it is a closure, made anew on every call. Declare it at module level.',
  },
  ...HOT_PATH_ALLOCATIONS.map(([selector, construct]) => ({
    selector: `${OUTSIDE_AN_ALLOCATOR} ${selector}`,
    message: `No ${construct} in a hot-path function: the step, collision and prediction paths must not allocate. Use caller-owned buffers and module scratch, and allocate only in a function named create*.`,
  })),
];

/** Every extension ESLint lints here, so the boundaries plugin is registered for all of them. */
const LINTED_FILES = '**/*.{js,cjs,mjs,jsx,ts,tsx,cts,mts}';

const NAMED_EXPORTS_ONLY = 'Named exports only (docs/07-build-plan.md, Conventions).';

/** Every way to write a default export. The name may be an identifier or a string literal. */
const namedExportSelectors = [
  { selector: 'ExportDefaultDeclaration', message: NAMED_EXPORTS_ONLY },
  {
    selector:
      ':matches(ExportSpecifier, ExportAllDeclaration):matches([exported.name="default"], [exported.value="default"])',
    message: NAMED_EXPORTS_ONLY,
  },
];

const globSelector = {
  selector:
    'MemberExpression[object.type="MetaProperty"][object.meta.name="import"][property.name="glob"]',
  message:
    'import.meta.glob loads files without an import the layer rules can check. Only src/app may use it.',
};

export default defineConfig(
  globalIgnores([
    'node_modules/',
    'dist/',
    'dist-e2e/',
    'coverage/',
    'test-results/',
    'playwright-report/',
    '.claude/',
  ]),

  { linterOptions: { reportUnusedDisableDirectives: 'error' } },

  js.configs.recommended,
  tseslint.configs.recommended,
  {
    // Tool config files and plain scripts run in Node. TypeScript files do not need this.
    files: ['**/*.{js,cjs,mjs}'],
    languageOptions: { globals: globals.node },
  },
  {
    rules: {
      // Same convention as noUnusedLocals and noUnusedParameters in tsconfig.json.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },

  createConfig({
    name: 'galaxy-lander/layer-boundaries',
    files: [LINTED_FILES],
    settings: {
      'boundaries/root-path': import.meta.dirname,
      'boundaries/elements': elements,
    },
    rules: {
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          checkAllOrigins: true,
          checkUnknownLocals: true,
          message:
            'Files in "{{ from.element.types.[0] }}" may not import "{{{ dependency.source }}}". See the layer table in docs/02-architecture.md.',
          policies,
        },
      ],
    },
  }),
  {
    // The plugin resolves imports through this setting. The TypeScript resolver finds
    // extensionless .ts imports, the way "moduleResolution": "bundler" does. Given the repo
    // folder it reads tsconfig.json for path aliases. There are none, so imports written under
    // tools and tests, which tsconfig.json does not include, resolve like any other.
    name: 'galaxy-lander/import-resolver',
    settings: { 'import/resolver': { typescript: { project: import.meta.dirname } } },
  },
  {
    // Every linted file must sit in a layer, otherwise the rule above would skip it. The only
    // exception is a tool config file at the repo root, such as vite.config.ts.
    name: 'galaxy-lander/no-files-outside-layers',
    files: [LINTED_FILES],
    ignores: ['*.config.{js,cjs,mjs,ts,cts,mts}'],
    rules: { 'boundaries/no-unknown-files': 'error' },
  },

  {
    name: 'galaxy-lander/named-exports-only',
    files: ['src/**', 'tools/**', 'tests/**'],
    rules: { 'no-restricted-syntax': ['error', ...namedExportSelectors] },
  },
  {
    // The options of a later block replace those of an earlier one for the same rule, so this
    // block repeats the named-export selectors instead of adding to them.
    name: 'galaxy-lander/no-glob-outside-app',
    files: ['src/**', 'tools/**'],
    ignores: ['src/app/**'],
    rules: { 'no-restricted-syntax': ['error', ...namedExportSelectors, globSelector] },
  },

  {
    // A reference directive adds types, such as the DOM or Node globals, for every file in the
    // same tsc run. That would undo the split between the tsconfig files, which gives each kind
    // of code only the globals it really has.
    name: 'galaxy-lander/no-reference-directives',
    rules: {
      '@typescript-eslint/triple-slash-reference': [
        'error',
        { lib: 'never', path: 'never', types: 'never' },
      ],
    },
  },

  {
    // No earlier block sets the globals or properties rule for src/game. no-restricted-syntax
    // replaces the options of the two src/** blocks above, so it repeats their selectors.
    name: 'galaxy-lander/pure-game',
    files: ['src/game/**'],
    rules: {
      'no-restricted-globals': ['error', ...gameRestrictedGlobals],
      'no-restricted-properties': ['error', gameMathRandomBan],
      'no-restricted-syntax': [
        'error',
        ...namedExportSelectors,
        globSelector,
        gameMathAliasSelector,
      ],
      // As in core: text run as code, however eval and Function are reached.
      'no-eval': 'error',
      'no-new-func': 'error',
    },
  },
  {
    name: 'galaxy-lander/pure-core',
    files: ['src/core/**'],
    // An eslint-disable comment has no effect under src/core. Nothing else checks Date,
    // Math.random or the layer rule there, so an exception has to be made in this file.
    linterOptions: { noInlineConfig: true },
    rules: {
      'no-restricted-globals': ['error', ...coreRestrictedGlobals],
      'no-restricted-properties': ['error', mathRandomBan],
      // This replaces the options of the two blocks above, so it repeats their selectors.
      'no-restricted-syntax': ['error', ...namedExportSelectors, globSelector, mathAliasSelector],
      // Text run as code however eval and Function are reached, as (0, eval) or as Function
      // called without new. no-implied-eval is left out: it finds setTimeout and setInterval only
      // as declared globals, which ES2022 does not have, so it would see nothing here. The
      // timers are banned by name above.
      'no-eval': 'error',
      'no-new-func': 'error',
    },
  },
  {
    // Rule options do not merge across blocks: a later block replaces an earlier one for the
    // same rule and file. So this block repeats the Math.random ban, the named-export selectors,
    // the import.meta.glob selector and the Math alias selector, and the hot-path block repeats
    // this block.
    name: 'galaxy-lander/core-portable-maths',
    files: ['src/core/**'],
    ignores: ['src/core/maths.ts'],
    rules: {
      'no-restricted-properties': ['error', mathRandomBan, ...engineMathBans],
      'no-restricted-syntax': [
        'error',
        ...namedExportSelectors,
        globSelector,
        mathAliasSelector,
        ...powerOperatorSelectors,
      ],
    },
  },
  {
    name: 'galaxy-lander/core-hot-path',
    files: HOT_PATH_FILES,
    rules: {
      'no-restricted-syntax': [
        'error',
        ...namedExportSelectors,
        globSelector,
        mathAliasSelector,
        ...powerOperatorSelectors,
        ...hotPathSelectors,
      ],
    },
  },

  prettier,
);
