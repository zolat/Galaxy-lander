import type { Page, TestInfo } from '@playwright/test';
import type { TestHook } from '../../../src/app/testHook';
import { expect } from './console';

/*
 * What the game's specs share: loading the page until the hook says the first frame is drawn,
 * and saving a screenshot as an attachment to look at.
 */

/** How long the page has to boot. Planet Golf's boot took up to 3.8 s in a two-worker run. */
export const BOOT_MS = 40_000;

export type HookWindow = Window & { readonly __GL_TEST__?: TestHook };

/** Opens the game and waits for its first drawn frame and the hook. */
export async function openGame(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('#stage canvas')).toBeVisible({ timeout: BOOT_MS });
  await expect
    .poll(() => page.evaluate(() => (window as HookWindow).__GL_TEST__?.ready ?? false), {
      timeout: BOOT_MS,
    })
    .toBe(true);
  await expect(page.locator('.boot-error')).toHaveCount(0);
}

/** Saves a screenshot of the page into the test's output folder and attaches it. */
export async function shot(page: Page, info: TestInfo, name: string): Promise<void> {
  const path = info.outputPath(`${name}.png`);
  // Animations finished, so a toast is caught at full strength and a picture repeats.
  await page.screenshot({ path, animations: 'disabled' });
  await info.attach(name, { path, contentType: 'image/png' });
}
