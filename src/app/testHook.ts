/**
 * The end-to-end test hook, `window.__GL_TEST__`. It exists only on the dev server and in builds
 * made with `--mode e2e`: main.ts loads this module by a dynamic import behind a condition that a
 * normal production build folds to false, and tools/check-bundle.ts proves that the name below is
 * absent from `dist`.
 *
 * Step 1's hook only reads: it says the page is ready and what it drew. The lander's builder
 * grows it to drive the game, as Planet Golf's hook does.
 */

/** The property the hook is installed under. tools/check-bundle.ts looks for this string. */
export const TEST_HOOK_KEY = '__GL_TEST__';

/** What a spec reads. A plain object, safe to send out of the page. */
export interface TestHook {
  /** True once the first frame has been drawn. */
  readonly ready: boolean;
  /** The id of the system on screen. */
  readonly systemId: string;
  /** How many bodies it has. */
  readonly bodyCount: number;
}

/** Installs the hook on `target`, read-only. `read` is asked afresh on every access. */
export function installTestHook(target: Window, read: () => TestHook): void {
  Object.defineProperty(target, TEST_HOOK_KEY, {
    get: () => Object.freeze({ ...read() }),
    configurable: true,
    enumerable: false,
  });
}
