/**
 * Checks every hand-made system file (docs/04, "Validation"). Lifted from Planet Golf's
 * tools/validate-levels.ts without courses or probes.
 *
 * Usage: tsx tools/validate-systems.ts [--strict] [--root <dir>]   (npm run systems)
 *        tsx tools/validate-systems.ts --schema           prints the system format as JSON Schema
 *
 * Loads every file in src/systems and tests/fixtures/systems through loadSystem, checks that each
 * file is named <id>.json and that no two files hold one id, and prints the issues file by file.
 *
 * Exits 1 when anything has an error. With --strict a warning on a game system fails too; the
 * test fixtures are held to errors only. Info never fails.
 *
 * --root <dir> reads <dir>/src/systems and <dir>/tests/fixtures/systems in place of this
 * repository's. The tests use it to show that each kind of failure does fail.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import process from 'node:process';
import { systemJsonSchema } from '../src/core/schema';
import type { Issue } from '../src/core/types';
import { loadSystem } from '../src/core/validate';

const USAGE =
  'Usage: tsx tools/validate-systems.ts [--strict] [--root <dir>]  or  tsx tools/validate-systems.ts --schema';
const FLAGS = ['--strict', '--schema'] as const;
type Flag = (typeof FLAGS)[number];
const ROOT_OPTION = '--root';

const REPO_ROOT = resolve(import.meta.dirname, '..');
const SYSTEMS_DIR = 'src/systems';
const FIXTURES_DIR = 'tests/fixtures/systems';

/** A system file is named after its id. */
const FILE_NAME = /^([a-z][a-z0-9-]*)\.json$/;

interface Checked {
  readonly file: string;
  readonly id: string | null;
  readonly issues: readonly Issue[];
  /** Problems with the file itself rather than the system in it. Always errors. */
  readonly problems: readonly string[];
  /** A game system, held to --strict; a fixture is held to errors only. */
  readonly game: boolean;
}

const isFlag = (arg: string): arg is Flag => (FLAGS as readonly string[]).includes(arg);

function jsonFiles(root: string, folder: string): string[] {
  if (!existsSync(join(root, folder))) return [];
  return readdirSync(join(root, folder))
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => `${folder}/${name}`);
}

function readJson(root: string, file: string): { value: unknown } | { problem: string } {
  try {
    return { value: JSON.parse(readFileSync(join(root, file), 'utf8')) };
  } catch (error) {
    return {
      problem: `cannot be read as JSON: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** `bodies[3].terrain.zones[0]`, or `(the document)` for an empty path. */
function formatPath(path: readonly (string | number)[]): string {
  if (path.length === 0) return '(the document)';
  return path
    .map((part, i) => (typeof part === 'number' ? `[${part}]` : i === 0 ? part : `.${part}`))
    .join('');
}

function formatIssue(item: Issue): string {
  const time = item.time === undefined ? '' : ` (at ${item.time.toFixed(2)} s)`;
  return `    ${item.severity.padEnd(7)} ${item.code}  ${formatPath(item.path)}${time}: ${item.message}`;
}

function checkSystemFile(root: string, file: string, game: boolean): Checked {
  const read = readJson(root, file);
  if ('problem' in read) return { file, id: null, issues: [], problems: [read.problem], game };
  const result = loadSystem(read.value);
  const problems: string[] = [];
  const raw = read.value;
  const id =
    typeof raw === 'object' && raw !== null && 'id' in raw && typeof raw.id === 'string'
      ? raw.id
      : null;
  const named = FILE_NAME.exec(basename(file));
  if (id !== null && (named === null || named[1] !== id)) {
    problems.push(
      `is named for "${named?.[1] ?? basename(file)}" but holds system "${id}": name it ${id}.json`,
    );
  }
  return { file, id, issues: result.issues, problems, game };
}

function main(argv: readonly string[]): number {
  // --root takes the argument after it. Everything else is a plain flag.
  const args = [...argv];
  let root = REPO_ROOT;
  const rootAt = args.indexOf(ROOT_OPTION);
  if (rootAt >= 0) {
    const [, dir] = args.splice(rootAt, 2);
    if (dir === undefined || dir.startsWith('--')) {
      console.error(`systems: ${ROOT_OPTION} needs a folder.\n${USAGE}`);
      return 2;
    }
    root = resolve(dir);
  }
  const unknown = args.filter((arg) => !isFlag(arg));
  if (unknown.length > 0) {
    console.error(`systems: unknown argument "${unknown.join(' ')}".\n${USAGE}`);
    return 2;
  }
  const flags = new Set(args.filter(isFlag));
  if (flags.has('--schema')) {
    if (flags.size > 1 || rootAt >= 0) {
      console.error(`systems: --schema prints the format and takes no other flag.\n${USAGE}`);
      return 2;
    }
    console.log(JSON.stringify(systemJsonSchema(), null, 2));
    return 0;
  }
  const strict = flags.has('--strict');

  const checked = [
    ...jsonFiles(root, SYSTEMS_DIR).map((file) => checkSystemFile(root, file, true)),
    ...jsonFiles(root, FIXTURES_DIR).map((file) => checkSystemFile(root, file, false)),
  ];

  // Two files with one id would leave a reference unable to say which it means.
  const byId = new Map<string, string>();
  const duplicates = new Map<string, string>();
  for (const system of checked) {
    if (system.id === null) continue;
    const earlier = byId.get(system.id);
    if (earlier === undefined) byId.set(system.id, system.file);
    else duplicates.set(system.file, `holds system "${system.id}", as ${earlier} does`);
  }

  let failures = 0;
  const totals = { error: 0, warning: 0, info: 0 };
  if (!checked.some((system) => system.game)) {
    failures += 1;
    totals.error += 1;
    console.log(`FAIL ${SYSTEMS_DIR}`);
    console.log('    error   file  holds no system file');
  }
  for (const system of checked) {
    const problems = [...system.problems];
    const duplicate = duplicates.get(system.file);
    if (duplicate !== undefined) problems.push(duplicate);
    const counts = { error: problems.length, warning: 0, info: 0 };
    for (const item of system.issues) counts[item.severity] += 1;
    totals.error += counts.error;
    totals.warning += counts.warning;
    totals.info += counts.info;
    const failed = counts.error > 0 || (strict && system.game && counts.warning > 0);
    if (failed) failures += 1;

    const parts = (['error', 'warning', 'info'] as const)
      .filter((severity) => counts[severity] > 0)
      .map((severity) => `${counts[severity]} ${severity}${counts[severity] === 1 ? '' : 's'}`);
    const role = system.game ? 'a game system' : 'a fixture, errors only';
    console.log(
      `${failed ? 'FAIL' : 'ok  '} ${system.file} (${system.id ?? 'no id'}, ${role})${parts.length > 0 ? `: ${parts.join(', ')}` : ''}`,
    );
    for (const problem of problems) console.log(`    error   file  ${problem}`);
    for (const item of system.issues) console.log(formatIssue(item));
  }

  console.log(
    `\n${checked.length} system files${strict ? ', strict' : ''}: ${totals.error} errors, ${totals.warning} warnings, ${totals.info} info. ${failures === 0 ? 'All pass.' : `${failures} failed.`}`,
  );
  return failures === 0 ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
