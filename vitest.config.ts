import { configDefaults, defineConfig } from 'vitest/config';

/**
 * Unit tests run headless in Node.
 *
 * This file is standalone on purpose. Vitest looks for vitest.config.* before
 * vite.config.*, so the game's Vite settings never reach the unit tests.
 *
 * Unit tests are named *.test.ts. Playwright owns tests/e2e (*.spec.ts, run with
 * "npm run e2e"), so that folder is excluded here whatever its files are called.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: [...configDefaults.exclude, 'tests/e2e/**'],
    // tests/lint drives the ESLint Node API, which takes a few seconds on a cold run.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
