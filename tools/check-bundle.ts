/**
 * Checks the files of a production build: for the e2e test hook, for asset paths that would not
 * load from a Capacitor web view, and for React. Lifted from Planet Golf without its checks for
 * the level editor, which Galaxy Lander does not have yet.
 *
 * Usage: tsx tools/check-bundle.ts [build-dir]   (build-dir defaults to dist)
 *
 * Fails (exit 1) when any file holds the test hook's name, when an .html or .css file, or CSS
 * held in a .js file, names an asset by a root-relative path, when a .js file holds React's
 * element symbol, or when the check could not have caught a leak (no build, no HTML page, or the
 * hook's name has gone from its source).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

/**
 * The property the e2e test hook installs itself under (src/app/testHook.ts). The hook exists
 * on the dev server and in --mode e2e builds only; main.ts loads it behind a condition that a
 * normal production build folds to false. Finding the name proves the bundler kept the module.
 */
const HOOK_MARKER = '__GL_TEST__';
const HOOK_SOURCE = 'src/app/testHook.ts';

const repoRoot = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const buildDir = resolve(args[0] ?? join(repoRoot, 'dist'));
/** The build directory as shown in messages: repo-relative when it is inside the repo. */
const buildName = buildDir.startsWith(repoRoot + sep) ? relative(repoRoot, buildDir) : buildDir;

function fail(lines: readonly string[]): never {
  console.error(`check-bundle: FAILED\n${lines.map((line) => `  ${line}`).join('\n')}`);
  process.exit(1);
}

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

// "npm run build -- <flag>" hands the flag to this script, not to "vite build".
if (args.length > 1 || args[0]?.startsWith('-')) {
  fail([
    `Unexpected arguments: ${args.join(' ')}`,
    'Usage: tsx tools/check-bundle.ts [build-dir]',
    'To give Vite a flag, run "npx vite build <flags>" and then this check on the folder it wrote.',
  ]);
}

// Guard against a silent pass: if the hook no longer carries its name, scanning the build for it
// proves nothing.
if (!readFileSync(join(repoRoot, HOOK_SOURCE), 'utf8').includes(HOOK_MARKER)) {
  fail([
    `${HOOK_SOURCE} no longer contains the hook's name ${HOOK_MARKER}.`,
    'Restore it, or update HOOK_MARKER in tools/check-bundle.ts to match.',
  ]);
}

if (!statSync(buildDir, { throwIfNoEntry: false })?.isDirectory()) {
  fail([`No build found at ${buildName}. Run "vite build" first.`]);
}

const files = listFiles(buildDir);
if (files.length === 0) {
  fail([`The build at ${buildName} is empty. Run "vite build" first.`]);
}

/*
 * The build is served from wherever its index.html is: any static host path, or a Capacitor
 * web view's file URL (vite.config.ts sets base './'). A path that starts at the root of the
 * host loads nothing there, so every asset must be named relative to the page.
 */
/** An attribute that loads a URL, quoted or not, with any spacing round the "=", in any case. */
const ROOT_ATTRIBUTE = /\b(?:src|href|srcset|poster|action|formaction|data)\s*=\s*["']?\s*\//gi;
const ROOT_CSS: readonly RegExp[] = [
  // url() in CSS or a style attribute, quoted or not, with any spacing inside the bracket.
  /\burl\(\s*["']?\s*\//gi,
  // A CSS @import of a bare string.
  /@import\s+["']\s*\//gi,
];
const PAGE_FILE = /\.(?:html|css)$/;
/*
 * The HUD's CSS will ship as strings inside the JS, as Planet Golf's does, so the CSS patterns read
 * .js files too. The attribute pattern does not: in JS it would match code such as
 * a.href = "/...", which loads nothing by itself.
 */
const PAGE_PATTERNS: readonly RegExp[] = [ROOT_ATTRIBUTE, ...ROOT_CSS];

/*
 * The JSX runtime is Preact's (tsconfig.json and vite.config.ts), and React is not installed, so
 * today a .tsx file that asks for React's runtime fails the build before this check runs. If React
 * ever arrives (a dependency that brings it), the bundler inlines it and its import names are gone
 * from the output, so the check looks for what the inlined runtime keeps: the symbol it tags each
 * element with, 'react.transitional.element' from React 19 and 'react.element' before it.
 * preact/compat also defines 'react.element', so a build that starts using compat fails here too,
 * which is a decision to make on purpose (the HUD uses Preact alone).
 */
const REACT_SYMBOLS = ['react.transitional.element', 'react.element'];

const hookLeaks: string[] = [];
const rootPaths: string[] = [];
const reactFinds: string[] = [];
let pages = 0;
for (const file of files) {
  const name = relative(buildDir, file);
  const text = readFileSync(file, 'utf8');
  if (text.includes(HOOK_MARKER)) {
    hookLeaks.push(`${name}: contains the test hook's name ${HOOK_MARKER}`);
  }
  const isJs = file.endsWith('.js');
  if (file.endsWith('.html')) pages += 1;
  const pathPatterns = PAGE_FILE.test(file) ? PAGE_PATTERNS : isJs ? ROOT_CSS : [];
  for (const pattern of pathPatterns) {
    for (const found of text.matchAll(pattern)) {
      rootPaths.push(`${name}: holds ${found[0]}`);
    }
  }
  if (isJs) {
    for (const symbol of REACT_SYMBOLS.filter((found) => text.includes(found))) {
      reactFinds.push(`${name}: holds ${symbol}`);
    }
  }
}

const failures: string[] = [];
if (hookLeaks.length > 0) {
  failures.push(
    `The e2e test hook has leaked into ${buildName}:`,
    ...hookLeaks,
    'It must be in dev and --mode e2e builds only (see the end of the boot in src/app/main.ts).',
  );
}
// Guard against a silent pass: with no page in the build, the path check read nothing.
if (pages === 0) {
  failures.push(`${buildName} holds no .html page, so its asset paths could not be checked.`);
}
if (rootPaths.length > 0) {
  failures.push(
    `${buildName} names assets from the root of the host, which a web view cannot load:`,
    ...rootPaths,
    'Name every asset relative to the page (vite.config.ts sets base to "./").',
  );
}
if (reactFinds.length > 0) {
  failures.push(
    `${buildName} holds React, which the game does not use:`,
    ...reactFinds,
    'JSX compiles to preact/jsx-runtime: see "jsxImportSource" in tsconfig.json and oxc.jsx in vite.config.ts.',
  );
}
if (failures.length > 0) fail(failures);

console.log(
  `check-bundle: OK, no test hook, no root-relative asset path and no React in ${buildName} (files scanned: ${files.length})`,
);
