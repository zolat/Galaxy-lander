import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests in Chromium, run with "npm run e2e": phone viewports by touch and a desktop
 * viewport by mouse and keyboard (docs/02-architecture.md, End-to-end tests).
 *
 * Playwright owns tests/e2e and runs *.spec.ts only. Unit tests are *.test.ts and
 * belong to Vitest (vitest.config.ts), so neither runner picks up the other's files.
 * tests/test-files.test.ts fails when a file fits neither runner.
 *
 * Every spec imports `test` and `expect` from tests/e2e/helpers/console.ts, whose automatic
 * fixture fails a test on a console error or warning or an uncaught page error.
 * tests/lint/e2e-fixture.test.ts fails a spec that does not.
 */

/**
 * What the tests load, picked with the E2E_TARGET environment variable:
 *
 *   dev (the default)  the Vite dev server, which starts at once. The test hook is there
 *   e2e                a production-mode bundle built with --mode e2e into dist-e2e, which keeps
 *                      the test hook, served by "vite preview"
 *   build              a fresh production build served by "vite preview": the files that ship.
 *                      It has no test hook, so the specs tagged @hook are left out
 *
 * Each target has a port of its own, which "npm run dev" (5173) does not use, and vite.config.ts
 * gives a server on its own port its own cache folder. So the tests run beside it, and they
 * always start their own server: one that is already on the port could be serving another
 * checkout, so it is an error, never reused. The ports are Planet Golf's plus 100, so the two
 * games' suites can run on one machine at once.
 *
 * The e2e target writes dist-e2e, never dist, so it cannot leave a bundle with the hook where
 * "npm run build" and tools/check-bundle.ts look.
 */
const TARGETS = {
  dev: {
    port: 5473,
    command: (port: number) => `npx vite --port ${port} --strictPort`,
    grepInvert: undefined,
  },
  e2e: {
    port: 4573,
    command: (port: number) =>
      `npx vite build --mode e2e --outDir dist-e2e && npx vite preview --outDir dist-e2e --port ${port} --strictPort`,
    grepInvert: undefined,
  },
  build: {
    port: 4673,
    command: (port: number) => `npm run build && npx vite preview --port ${port} --strictPort`,
    grepInvert: /@hook/,
  },
};

const targetName = process.env.E2E_TARGET ?? 'dev';
if (!Object.hasOwn(TARGETS, targetName)) {
  throw new Error(
    `E2E_TARGET must be one of ${Object.keys(TARGETS).join(', ')}. It is "${targetName}".`,
  );
}
const target = TARGETS[targetName as keyof typeof TARGETS];

/** E2E_PORT moves the port, for two checkouts on one machine that run e2e at the same time. */
const port = Number(process.env.E2E_PORT ?? target.port);
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error(`E2E_PORT must be a port number. It is "${process.env.E2E_PORT}".`);
}
const baseURL = `http://localhost:${port}`;

/**
 * Optional path to a Chromium binary, for machines that ship their own browser
 * and must not run "playwright install". Left unset, Playwright uses the browser
 * it downloaded with "npx playwright install chromium".
 *
 * Such machines are usually containers that run as root, where Chromium starts
 * only with --no-sandbox. Playwright passes that flag by default
 * (chromiumSandbox: false). It is pinned below so it stays that way.
 */
const chromiumPath = process.env.PW_CHROMIUM_PATH;

/**
 * Chrome on Android: touch, mobile layout and a mobile user agent that matches
 * the engine under test. No built-in descriptor has a 390 x 844 viewport, so the
 * projects set the size themselves. It is the full screen, as in a Capacitor web
 * view with no browser toolbars.
 */
const phone = devices['Pixel 7'];
const portrait = { width: 390, height: 844 };
const landscape = { width: portrait.height, height: portrait.width };
/** A laptop screen: a fine pointer and no touch. */
const desktop = { width: 1280, height: 800 };

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts',
  grepInvert: target.grepInvert,
  // Screenshots and other test output, one folder per target so that a run of one target
  // keeps the others'. Ignored by git.
  outputDir: `test-results/${targetName}`,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // Every expect without a timeout of its own. Playwright's default, 5 s, is under eight times
  // what some such waits took in Planet Golf's two-worker runs while the page booted, and every
  // wait should allow eight times what it takes. A limit is only a cap: it costs nothing when the
  // check passes.
  expect: { timeout: 30_000 },
  use: {
    baseURL,
    trace: 'off',
    screenshot: 'only-on-failure',
    launchOptions: chromiumPath ? { executablePath: chromiumPath, chromiumSandbox: false } : {},
  },
  projects: [
    {
      // Every spec, by touch.
      name: 'phone-portrait',
      use: { ...phone, viewport: portrait, screen: portrait },
    },
    {
      // The smoke only: the layout at a short, wide phone screen.
      name: 'phone-landscape',
      testMatch: '**/smoke.spec.ts',
      use: { ...phone, viewport: landscape, screen: landscape },
    },
    {
      // Every spec, by mouse and keyboard.
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: desktop, screen: desktop, hasTouch: false },
    },
  ],
  webServer: {
    command: target.command(port),
    url: baseURL,
    reuseExistingServer: false,
    // The e2e and build targets build first, which takes longer than the dev server's start.
    timeout: 180_000,
    // Playwright kills the server outright by default. SIGTERM lets Vite close and remove the
    // lock file it keeps in its cache folder.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 2_000 },
  },
});
