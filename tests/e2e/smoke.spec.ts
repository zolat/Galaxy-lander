import type { Page } from '@playwright/test';
import type { TestHook } from '../../src/app/testHook';
import { LOOKS, THEME } from '../../src/render/theme';
import { expect, test } from './helpers/console';
import { shot } from './helpers/game';
import { decodePng, type Picture } from './helpers/png';

/**
 * Step 1's smoke: the page loads under the content security policy, draws a full-screen stage,
 * and draws the home system on it. Every spec fails on a console error or warning
 * (helpers/console.ts).
 */

/** How long the page has to boot. Planet Golf's boot took up to 3.8 s in a two-worker run. */
const BOOT_MS = 40_000;

/**
 * The least share of the screenshot in Pip's crust colour: the planet is drawn, filling the
 * screen less a margin, so its crust covers a good part of it.
 */
const CRUST_MIN = 0.02;

type HookWindow = Window & { readonly __GL_TEST__?: TestHook };

/** The share of a screenshot's pixels that are exactly `colour` (0xRRGGBB). */
function share(picture: Picture, colour: number): number {
  const { rgb } = picture;
  let count = 0;
  for (let i = 0; i < rgb.length; i += 3) {
    if (((rgb[i] << 16) | (rgb[i + 1] << 8) | rgb[i + 2]) === colour) count += 1;
  }
  return count / (picture.width * picture.height);
}

/** The colours of a screenshot, as the number of distinct ones. */
function colourCount(picture: Picture): number {
  const { rgb } = picture;
  const seen = new Set<number>();
  for (let i = 0; i < rgb.length; i += 3) seen.add((rgb[i] << 16) | (rgb[i + 1] << 8) | rgb[i + 2]);
  return seen.size;
}

async function waitForCanvas(page: Page): Promise<void> {
  const canvas = page.locator('#stage canvas');
  await expect(canvas).toBeVisible({ timeout: BOOT_MS });
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('Every project in playwright.config.ts must set a viewport');
  // The canvas fills the page, in CSS px.
  await expect
    .poll(() => canvas.boundingBox(), { timeout: BOOT_MS })
    .toEqual({ x: 0, y: 0, width: viewport.width, height: viewport.height });
}

test('the game page draws the home system on a full-screen stage', async ({ page }, info) => {
  test.setTimeout(120_000);
  const response = await page.goto('/');
  await expect(page).toHaveTitle('Galaxy Lander');

  // The e2e and build targets are served by "vite preview", which sends a policy that forbids
  // eval (vite.config.ts). Read back here, so a lost header cannot leave every spec passing on a
  // page that allows eval.
  if ((process.env.E2E_TARGET ?? 'dev') !== 'dev') {
    const policy = (await response?.allHeaders())?.['content-security-policy'] ?? '';
    expect(policy, 'the page is served under a policy that forbids eval').toContain(
      "script-src 'self'",
    );
    expect(policy).not.toContain('unsafe-eval');
  }

  await waitForCanvas(page);
  await expect(page.locator('.boot-error')).toHaveCount(0);

  // The planet takes a few frames to come through; poll the picture until it is drawn.
  let picture: Picture | null = null;
  await expect
    .poll(
      async () => {
        picture = decodePng(await page.locator('#stage canvas').screenshot());
        return share(picture, LOOKS.terra.crust);
      },
      { timeout: BOOT_MS },
    )
    .toBeGreaterThan(CRUST_MIN);
  if (picture === null) throw new Error('no screenshot was taken');
  // Not a blank page: the sky, the planet's layers, the pads and the stars between them.
  expect(colourCount(picture)).toBeGreaterThan(50);
  // The sky is there too: the page is not all planet.
  expect(share(picture, LOOKS.terra.crust)).toBeLessThan(0.8);
  expect(THEME.space).not.toBe(LOOKS.terra.crust);
  await shot(page, info, 'home');
});

test('the test hook says the home system is drawn @hook', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await waitForCanvas(page);
  await expect
    .poll(() => page.evaluate(() => (window as HookWindow).__GL_TEST__?.ready ?? false), {
      timeout: BOOT_MS,
    })
    .toBe(true);
  const hook = await page.evaluate(() => {
    const read = (window as HookWindow).__GL_TEST__;
    return read === undefined
      ? null
      : { ready: read.ready, systemId: read.systemId, bodyCount: read.bodyCount };
  });
  expect(hook).toEqual({ ready: true, systemId: 'home', bodyCount: 1 });
  // The lander stands on the home pad, landed, with a full tank.
  const state = await page.evaluate(() => (window as HookWindow).__GL_TEST__?.state() ?? null);
  expect(state?.state).toBe('landed');
  expect(state?.lander.pad).toBe(0);
  expect(state?.lander.fuel).toBe(state?.tuning.fuelUnits);
});

test('the files that ship have no test hook', async ({ page }) => {
  test.skip((process.env.E2E_TARGET ?? 'dev') !== 'build', 'the hook is on the other targets');
  await page.goto('/');
  await waitForCanvas(page);
  expect(await page.evaluate(() => '__GL_TEST__' in window)).toBe(false);
});

test('the point scheme leaves the lander and the readouts in view @hook', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'desktop', 'touch is for a phone');
  test.setTimeout(120_000);
  await page.goto('/');
  await waitForCanvas(page);
  await expect
    .poll(() => page.evaluate(() => (window as HookWindow).__GL_TEST__?.ready ?? false), {
      timeout: BOOT_MS,
    })
    .toBe(true);
  // The point scheme: only respawn and Tuning are buttons; the play area is the control.
  await expect(page.locator('[data-touch-key]')).toHaveCount(2);
  const s = await page.evaluate(() => {
    const h = (window as HookWindow).__GL_TEST__!;
    h.run(60, 0, 8);
    return h.step(10, 0, 4);
  });
  expect(s.state).toBe('flying');
  const viewport = page.viewportSize()!;
  expect(s.screen.x).toBeGreaterThan(0);
  expect(s.screen.x).toBeLessThan(viewport.width);
  expect(s.screen.y).toBeGreaterThan(0);
  expect(s.screen.y).toBeLessThan(viewport.height);
  // An aim finger off to the side of the lander, and a second finger firing.
  const cdp = await page.context().newCDPSession(page);
  const aim = { x: Math.min(viewport.width - 40, s.screen.x + 140), y: s.screen.y, id: 1 };
  const fire = { x: 40, y: viewport.height - 40, id: 2 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [aim] });
  const aiming = await page.evaluate(() => (window as HookWindow).__GL_TEST__!.step(8));
  expect(aiming.point.aiming).toBe(true);
  await expect(page.locator('.hud-descent')).not.toHaveClass(/is-off/);
  await shot(page, info, 'point-aiming');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [aim, fire] });
  const firing = await page.evaluate(() => (window as HookWindow).__GL_TEST__!.step(8));
  expect(firing.point.firing).toBe(true);
  await shot(page, info, 'point-firing');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.evaluate(() => (window as HookWindow).__GL_TEST__!.release());
});
