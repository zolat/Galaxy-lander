import { expect, test as base } from '@playwright/test';

/*
 * The console check, for every spec (lifted from Planet Golf). Each spec imports
 * `test` and `expect` from here, never from @playwright/test, and tests/lint/e2e-fixture.test.ts
 * fails one that does not. The fixture is automatic, so a test gets it without naming it: a
 * console error, a console warning outside ALLOWED_WARNINGS (and, for a test that steps the game
 * by the hook, ALLOWED_HOOK_WARNINGS), or an uncaught page error fails the test it happened in.
 * The one way through is expectedConsoleErrors, for an error a test causes on purpose.
 */

/**
 * The only console warnings a test may see. Chromium's software GL logs them a few times on
 * every page load. They describe the test machine's graphics driver, not the game.
 */
export const ALLOWED_WARNINGS: readonly RegExp[] = [
  /GL Driver Message .*GPU stall due to ReadPixels/,
];

/**
 * One more, for a test that steps the game through the test hook (its title carries @hook). A
 * hook that draws many frames in one page task, with nothing presented between them, can make
 * Chromium's software GL here (ANGLE on Vulkan) log that it ran out of reserved queue serials and
 * ended its render pass early, which changes no pixel (measured in Planet Golf). The game's own
 * loop presents every frame it draws, so a test without the hook must never see this, and there it
 * still fails the test.
 */
export const ALLOWED_HOOK_WARNINGS: readonly RegExp[] = [
  /GL Driver Message .*Running out of reserved outsideRenderPass queueSerial/,
];

export const test = base.extend<{
  /**
   * Console errors a test causes on purpose, such as the one the boot error path logs. Set with
   * test.use. Each pattern lets exactly one console error that it matches through, and the test
   * fails if any pattern was not used, so the error it names must happen.
   */
  expectedConsoleErrors: readonly RegExp[];
  browserProblems: void;
}>({
  expectedConsoleErrors: [[], { option: true }],
  browserProblems: [
    async ({ page, expectedConsoleErrors }, use, testInfo) => {
      /** Console errors, console warnings and uncaught page errors seen by this test. */
      const problems: string[] = [];
      const allowed = testInfo.title.includes('@hook')
        ? [...ALLOWED_WARNINGS, ...ALLOWED_HOOK_WARNINGS]
        : ALLOWED_WARNINGS;
      /** The expected errors not yet seen. */
      const unseen = [...expectedConsoleErrors];
      // Labels of the console groups that are open. PixiJS reports the use of a deprecated API
      // as a group whose label holds the message, with a warning inside that holds only the stack.
      const openGroups: string[] = [];
      page.on('console', (message) => {
        const type = message.type();
        const text = message.text();
        if (type === 'startGroup' || type === 'startGroupCollapsed') {
          openGroups.push(text);
        } else if (type === 'endGroup') {
          openGroups.pop();
        } else if (type === 'error' && unseen.some((expected) => expected.test(text))) {
          unseen.splice(
            unseen.findIndex((expected) => expected.test(text)),
            1,
          );
        } else if (
          type === 'error' ||
          type === 'assert' ||
          (type === 'warning' && !allowed.some((pattern) => pattern.test(text)))
        ) {
          problems.push([`console ${type}:`, ...openGroups, text].join('\n'));
        }
      });
      page.on('pageerror', (error) => {
        problems.push(`page error: ${error.message}`);
      });
      await use();
      // After use, so it also runs when the test body fails and a failed boot is reported with
      // its cause.
      expect(problems, 'console errors, console warnings and page errors').toEqual([]);
      expect(unseen.map(String), 'expected console errors that never came').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect } from '@playwright/test';
