import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

/*
 * tools/check-bundle.ts on small fake builds (lifted from Planet Golf): each of its
 * checks fails a build that holds what it looks for, so turning one off fails a case here. Each
 * case writes a folder under the system temp folder and runs the script on it, as "npm run build"
 * does on dist.
 */

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const TSX = path.join(ROOT, 'node_modules/.bin/tsx');
const work = mkdtempSync(path.join(tmpdir(), 'check-bundle-'));

afterAll(() => rmSync(work, { recursive: true, force: true }));

const PAGE =
  '<!doctype html><html><head><link rel="icon" href="./favicon.svg">' +
  '<script type="module" src="./assets/main.js"></script></head><body></body></html>';

let n = 0;
function check(files: Readonly<Record<string, string>>): { status: number | null; err: string } {
  n += 1;
  const dir = path.join(work, `build-${n}`);
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(dir, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  const run = spawnSync(TSX, ['tools/check-bundle.ts', dir], { cwd: ROOT, encoding: 'utf8' });
  return { status: run.status, err: run.stderr };
}

describe('tools/check-bundle.ts', () => {
  it('passes a clean build with relative paths', () => {
    const run = check({
      'index.html': PAGE,
      // A root-relative string in JS is not a page attribute: only CSS in JS is checked.
      'assets/main.js': 'const a = "/not/a/page/path"; link.href = "/x"; export { a };',
      'assets/style.css':
        'a{background:url(./x.png)} b{background:url("data:image/png;base64,AA")} @import "./y.css";',
    });
    expect(run.err).toBe('');
    expect(run.status).toBe(0);
  });

  it('fails a build that holds the test hook, naming the file', () => {
    const run = check({
      'index.html': PAGE,
      'assets/testHook-abc.js': 'Object.defineProperty(window, "__GL_TEST__", {});',
    });
    expect(run.status).toBe(1);
    expect(run.err).toContain('test hook');
    expect(run.err).toContain(path.join('assets', 'testHook-abc.js'));
  });

  it('reports every root-relative form, quoted or not, in any case and spacing', () => {
    const forms = [
      '<img src="/a.png">',
      "<img src='/b.png'>",
      '<img src=/c.png>',
      '<img SRC = "/d.png">',
      '<a href="//host/e">',
      '<img srcset="/f.png 2x">',
      '<video poster="/g.png">',
      '<form action="/h">',
      '<button formaction="/i">',
      '<object data="/j.svg">',
    ];
    const css = ['a{background:url(/k.png)}', 'b{background:URL( "/l.png" )}', '@import "/m.css";'];
    const run = check({
      'index.html': `<!doctype html><html><body>${forms.join('')}</body></html>`,
      'assets/style.css': css.join('\n'),
    });
    expect(run.status).toBe(1);
    const reported = run.err.split('\n').filter((line) => line.includes(': holds '));
    expect(reported).toHaveLength(forms.length + css.length);
  });

  it('fails a build with no page, since its paths could not be checked', () => {
    const run = check({ 'assets/main.js': 'export {};' });
    expect(run.status).toBe(1);
    expect(run.err).toContain('holds no .html page');
  });

  it('fails a build whose JS holds CSS that names an asset from the root', () => {
    // The HUD's CSS will ship as a string inside the JS, not as a .css file.
    const run = check({
      'index.html': PAGE,
      'assets/main.js':
        'const HUD_CSS = `#hud { background-image: url(/hud-sky.png); }\n@import "/more.css";`;',
    });
    expect(run.status).toBe(1);
    const reported = run.err.split('\n').filter((line) => line.includes(': holds '));
    expect(reported).toHaveLength(2);
    expect(run.err).toContain(path.join('assets', 'main.js'));
  });

  it.each(['react.transitional.element', 'react.element'])(
    'fails a build that holds React, found by its element symbol %s',
    (symbol) => {
      // A bundler inlines React's JSX runtime, so its import names are gone from the output and
      // only the runtime's own strings are left.
      const run = check({
        'index.html': PAGE,
        'assets/main.js': `const REACT_ELEMENT_TYPE = Symbol.for("${symbol}");`,
      });
      expect(run.status).toBe(1);
      expect(run.err).toContain(`holds ${symbol}`);
    },
  );
});
