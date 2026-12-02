import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * CI's e2e job, lifted from Planet Golf without its shards: one job for the e2e target and one for
 * the build target, the dev target left as a local gate. Each job runs one worker with a reporter
 * that prints every test and its time.
 *
 * There is no YAML parser among the dependencies, so the file is read by lines in the form it is
 * written in: one include entry a line, as a flow mapping.
 */

const CI = readFileSync(
  fileURLToPath(new URL('../../.github/workflows/ci.yml', import.meta.url)),
  'utf8',
);

/** The targets of the matrix's include entries, in order: `- { target: e2e }`. */
function targets(): string[] {
  return [...CI.matchAll(/^\s*-\s*\{\s*target:\s*([\w-]+)\s*\}\s*$/gm)].map((m) => m[1]);
}

describe('the e2e job of ci.yml', () => {
  it('runs Playwright on one worker with a reporter that prints every test and its time', () => {
    const runs = [...CI.matchAll(/^\s*run:\s*npm run e2e\b(.*)$/gm)].map((m) => m[1]);
    expect(runs).toHaveLength(1);
    const args = runs[0];
    expect(args).toMatch(/\s--workers=1(\s|$)/);
    expect(args, 'no shards').not.toMatch(/--shard/);
    const reporter = /\s--reporter=(\S+)/.exec(args);
    expect(reporter, 'a --reporter is named').not.toBeNull();
    expect((reporter?.[1] ?? '').split(','), 'the list reporter prints each test').toContain(
      'list',
    );
    const envs = [...CI.matchAll(/^\s*E2E_TARGET:\s*(.+?)\s*$/gm)].map((m) => m[1]);
    expect(envs, 'each job runs the target of its matrix entry').toEqual(['${{ matrix.target }}']);
  });

  it('runs the e2e and build targets, one job each, the dev target left out', () => {
    expect(
      CI.match(/^\s*include:\s*$/gm),
      'the matrix is one list of include entries',
    ).toHaveLength(1);
    expect(targets()).toEqual(['e2e', 'build']);
    expect(CI, 'no target list').not.toMatch(/^\s*target:\s*\[/m);
    expect(CI, 'no exclude').not.toMatch(/^\s*exclude:/m);
    expect(CI, 'every include entry is read').not.toMatch(/^\s*-\s*\{\s*target:\s*[\w-]+\s*,/m);
    const uploads = [...CI.matchAll(/^\s*name:\s*e2e-test-results-(.+?)\s*$/gm)].map((m) => m[1]);
    expect(uploads, 'each upload is named with its target').toEqual(['${{ matrix.target }}']);
  });

  it('lets every job finish when one fails, and keeps the guard on a hung job', () => {
    expect(CI).toMatch(/^\s*fail-fast:\s*false\s*$/m);
    const job = CI.slice(CI.search(/^ {2}e2e:\s*$/m));
    expect(job, 'the e2e job is there').not.toBe(CI);
    expect(job).toMatch(/^ {4}timeout-minutes:\s*\d+\s*$/m);
    expect(job, 'the job name says the target').toMatch(/^ {4}name:.*\$\{\{ matrix\.target \}\}/m);
  });
});
