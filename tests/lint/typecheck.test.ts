import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/*
 * Permanent proof of the tsconfig split. "npm run typecheck" runs tsc once for each tsconfig
 * file, and each one gives its files only the globals they have when they run: the DOM for the
 * browser layers, Node for the tools and config files, neither for src/core or src/game. Tests
 * get both, because they run in Node and import browser-layer modules.
 *
 * Two things are proved here. Nothing is left out: the script runs every tsconfig file, and
 * every file ESLint lints belongs to at least one. And each config still rejects the other
 * side's globals: a probe is typechecked in memory beside the real files of the config, so a
 * global that leaks in through somebody's import or tsconfig edit fails here. Nothing is written
 * to disk.
 */

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

const { scripts } = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};

/** The tsconfig files "npm run typecheck" hands to tsc. */
const PROJECTS = [...(scripts.typecheck ?? '').matchAll(/ -p (\S+)/g)].map((match) => match[1]);

const describing = (diagnostic: ts.Diagnostic): string =>
  ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');

/** Reads a tsconfig file the way tsc does: its options and the files its "include" matches. */
const parse = (project: string): ts.ParsedCommandLine => {
  const parsed = ts.getParsedCommandLineOfConfigFile(path.join(ROOT, project), undefined, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(describing(diagnostic));
    },
  });
  if (!parsed) throw new Error(`${project} could not be read`);
  expect(parsed.errors.map(describing), `problems in ${project}`).toEqual([]);
  return parsed;
};

/** The extensions eslint.config.js lints (LINTED_FILES). */
const LINTED_EXTENSION = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/** Too large to walk, and ESLint never lints inside either. */
const NOT_WALKED = new Set(['node_modules', '.git']);

const listScripts = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) return NOT_WALKED.has(entry.name) ? [] : listScripts(entryPath);
    return LINTED_EXTENSION.test(entry.name) ? [entryPath] : [];
  });

/**
 * Typechecks one expression per line as if they were saved at `file`, together with every real
 * file of `project`, and returns the expressions tsc reports.
 */
const rejected = (project: string, file: string, expressions: readonly string[]): string[] => {
  const { options, fileNames } = parse(project);
  const probe = path.join(ROOT, file);
  const source = expressions
    .map((expression, index) => `export const value${index} = ${expression};`)
    .join('\n');

  const host = ts.createCompilerHost(options);
  const onDisk = { fileExists: host.fileExists, readFile: host.readFile };
  host.fileExists = (name) => path.normalize(name) === probe || onDisk.fileExists(name);
  host.readFile = (name) => (path.normalize(name) === probe ? source : onDisk.readFile(name));

  const program = ts.createProgram({ rootNames: [...fileNames, probe], options, host });
  expect(
    [...program.getOptionsDiagnostics(), ...program.getGlobalDiagnostics()].map(describing),
    `problems in ${project}`,
  ).toEqual([]);

  const sourceFile = program.getSourceFile(probe);
  if (!sourceFile) throw new Error(`${file} did not reach the program for ${project}`);
  const reportedLines = new Set(
    program
      .getSemanticDiagnostics(sourceFile)
      .map((diagnostic) => sourceFile.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line),
  );
  return expressions.filter((_expression, index) => reportedLines.has(index));
};

const PLAIN = ['Math.sqrt(2)', 'new Map<string, number>()'];
const BROWSER = ['document.title', 'window.innerWidth', 'new Image()'];
/** Browser globals named bare, as the pure-game lint block does not name them. */
const BARE_BROWSER = ['innerWidth', 'devicePixelRatio', "matchMedia('(pointer: fine)')"];
const VITE_CLIENT = ['import.meta.env.DEV'];
const NODE = ['process.cwd()', 'Buffer.from([1])', '__dirname'];
/** In the browser and in Node alike, but in no ECMAScript lib. */
const TIMERS_AND_LOGGING = ['setTimeout(() => {}, 0)', 'console.log(1)'];
/** A timer id is a number in a browser. Once the Node types are present it is a Timeout object. */
const NUMERIC_TIMER_ID = ['((id: number) => id)(setTimeout(() => {}, 0))'];

interface GlobalsCase {
  readonly project: string;
  /** Where the probe is typechecked: beside real files that the config includes. */
  readonly file: string;
  readonly accepts: readonly string[];
  readonly rejects: readonly string[];
}

const GLOBALS: readonly GlobalsCase[] = [
  {
    project: 'tsconfig.json',
    file: 'src/app/probe.ts',
    accepts: [
      ...PLAIN,
      ...BROWSER,
      ...BARE_BROWSER,
      ...VITE_CLIENT,
      ...TIMERS_AND_LOGGING,
      ...NUMERIC_TIMER_ID,
    ],
    rejects: NODE,
  },
  {
    project: 'tsconfig.core.json',
    file: 'src/core/probe.ts',
    accepts: PLAIN,
    rejects: [...BROWSER, ...BARE_BROWSER, ...VITE_CLIENT, ...NODE, ...TIMERS_AND_LOGGING],
  },
  {
    // src/game is pure as well: lint bans what ES2022 still has, and this rejects the rest.
    project: 'tsconfig.game.json',
    file: 'src/game/probe.ts',
    accepts: PLAIN,
    rejects: [...BROWSER, ...BARE_BROWSER, ...VITE_CLIENT, ...NODE, ...TIMERS_AND_LOGGING],
  },
  {
    project: 'tsconfig.node.json',
    file: 'tools/probe.ts',
    accepts: [...PLAIN, ...NODE, ...TIMERS_AND_LOGGING],
    rejects: [...BROWSER, ...BARE_BROWSER, ...VITE_CLIENT],
  },
  {
    // Tests run in Node and import browser-layer modules, so this config rejects nothing above.
    // A test that touches a global it does not have fails when Vitest or Playwright runs it.
    project: 'tsconfig.tests.json',
    file: 'tests/e2e/probe.ts',
    accepts: [
      ...PLAIN,
      ...BROWSER,
      ...BARE_BROWSER,
      ...VITE_CLIENT,
      ...NODE,
      ...TIMERS_AND_LOGGING,
    ],
    rejects: [],
  },
];

describe('npm run typecheck', { timeout: 60_000 }, () => {
  it('runs every tsconfig file at the repo root', () => {
    const onDisk = readdirSync(ROOT).filter((name) => /^tsconfig(?:\..+)?\.json$/.test(name));
    expect([...PROJECTS].sort()).toEqual(onDisk.sort());
    expect(GLOBALS.map((globals) => globals.project).sort()).toEqual(onDisk.sort());
  });

  it('covers every file ESLint lints', async () => {
    const eslint = new ESLint({ cwd: ROOT });
    const typechecked = new Set(
      PROJECTS.flatMap((project) => parse(project).fileNames.map((file) => path.normalize(file))),
    );

    const linted: string[] = [];
    for (const file of listScripts(ROOT)) {
      if (!(await eslint.isPathIgnored(file))) linted.push(file);
    }
    expect(linted).toContain(path.join(ROOT, 'eslint.config.js'));
    expect(linted).toContain(path.join(ROOT, 'src/core/config.ts'));

    const missed = linted.filter((file) => !typechecked.has(file));
    expect(
      missed.map((file) => path.relative(ROOT, file)),
      'files in no tsconfig',
    ).toEqual([]);
  });

  it('compiles JSX to the Preact runtime in src/ui', () => {
    // An intrinsic element with Preact's own attribute name, and JSX inside an expression. Both
    // fail without "jsx" in tsconfig.json, and without "jsxImportSource" the runtime would be
    // React's, which is not installed.
    expect(
      rejected('tsconfig.json', 'src/ui/probe.tsx', [
        '<div class="x" />',
        '(() => <span>{1}</span>)()',
      ]),
    ).toEqual([]);
  });

  it.each(GLOBALS)(
    '$project gives $file its own globals and no others',
    ({ project, file, accepts, rejects }) => {
      // The probe stands beside real files of the config, so the config's "include" reaches it.
      const folder = path.join(ROOT, path.dirname(file));
      const neighbours = parse(project).fileNames.filter((name) => path.dirname(name) === folder);
      expect(neighbours, `${project} includes nothing in ${folder}`).not.toEqual([]);

      expect(rejected(project, file, [...accepts, ...rejects])).toEqual(rejects);
    },
  );
});
