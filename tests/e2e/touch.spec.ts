import type { Locator, Page } from '@playwright/test';
import { expect, test } from './helpers/console';
import { openGame, shot, type HookWindow } from './helpers/game';

/*
 * The stopgap touch keys on a phone (docs/05, By touch: the buttons scheme), by real
 * touch: held touches through the browser's own touch input, with real time stopped by the hook.
 * Throttle held lifts off and burns fuel, a second thumb on a turn button turns at the same time,
 * and respawn puts the lander back. The readouts stay clear of every button.
 */

type Box = { x: number; y: number; width: number; height: number };

async function centre(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('a touch key is not laid out');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

async function boxes(page: Page, selector: string): Promise<Box[]> {
  return page.locator(selector).evaluateAll((els) =>
    els
      .filter((el) => getComputedStyle(el).visibility !== 'hidden' && el.getClientRects().length)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }),
  );
}

/** The buttons scheme, as the Tuning panel picks it (the point scheme is the default). */
async function useButtons(page: Page): Promise<void> {
  await page.evaluate(() => {
    const h = (window as HookWindow).__GL_TEST__!;
    h.setSettings({ touchScheme: 'buttons' });
    h.step(0);
  });
  await expect(page.locator('[data-touch-key]')).toHaveCount(6);
}

test('the touch keys fly the lander by real touch @hook', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-portrait', 'a phone held upright, by touch');
  test.setTimeout(120_000);
  await openGame(page);
  await useButtons(page);
  const keys = page.locator('[data-touch-key]');
  await expect(keys).toHaveCount(6);
  await expect(page.locator('#hud')).toHaveAttribute('data-touch', 'true');
  await expect(page.locator('.hud-hint')).toHaveText(/Hold ▲ to fire/);
  for (const box of await boxes(page, '[data-touch-key]')) {
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(56);
  }
  await shot(page, info, 'touch-on-the-pad');

  const cdp = await page.context().newCDPSession(page);
  const throttle = await centre(page.locator('[data-touch-key="throttle"]'));
  const right = await centre(page.locator('[data-touch-key="right"]'));
  await page.evaluate(() => (window as HookWindow).__GL_TEST__!.manual(true));

  // Thumb on the throttle: a full burn, off the pad.
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: throttle.x, y: throttle.y, id: 1 }],
  });
  const up = await page.evaluate(() => (window as HookWindow).__GL_TEST__!.step(60));
  expect(up.state).toBe('flying');
  expect(up.lander.fuel).toBe(up.tuning.fuelUnits - 60 * 8);
  await expect(page.locator('#hud')).toHaveAttribute('data-throttle', '8');

  // The other thumb on clockwise while the throttle is still held: it turns and still burns.
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { x: throttle.x, y: throttle.y, id: 1 },
      { x: right.x, y: right.y, id: 2 },
    ],
  });
  const turned = await page.evaluate(() => (window as HookWindow).__GL_TEST__!.step(20));
  expect(turned.lander.heading).toBeGreaterThan(up.lander.heading);
  expect(up.lander.fuel - turned.lander.fuel).toBe(20 * 8);
  // The readouts show and no button covers them while both thumbs are down.
  await expect(page.locator('.hud-descent')).not.toHaveClass(/is-off/);
  const readouts = [
    ...(await boxes(page, '.hud-descent')),
    ...(await boxes(page, '.hud-fuel')),
    ...(await boxes(page, '.hud-status')),
  ];
  expect(readouts.length).toBe(3);
  for (const key of await boxes(page, '[data-touch-key]')) {
    for (const r of readouts) expect(overlaps(key, r), JSON.stringify({ key, r })).toBe(false);
  }
  await shot(page, info, 'touch-flying');

  // Both thumbs off: nothing stays held.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const coast = await page.evaluate(() => (window as HookWindow).__GL_TEST__!.step(10));
  expect(coast.lander.fuel).toBe(turned.lander.fuel);
  expect(coast.lander.spin).toBe(0);

  // Respawn.
  const respawn = await centre(page.locator('[data-touch-key="respawn"]'));
  await page.touchscreen.tap(respawn.x, respawn.y);
  const back = await page.evaluate(() => (window as HookWindow).__GL_TEST__!.step(1));
  expect(back.state).toBe('landed');
  expect(back.lander.pad).toBe(0);
  expect(back.counts.respawns).toBe(1);

  // Tuning opens and closes by its button.
  const tuning = await centre(page.locator('[data-touch-key="tuning"]'));
  await page.touchscreen.tap(tuning.x, tuning.y);
  await expect(page.getByRole('dialog', { name: 'Tuning' })).toBeVisible();
  await page.touchscreen.tap(tuning.x, tuning.y);
  await expect(page.getByRole('dialog', { name: 'Tuning' })).toHaveCount(0);
  await page.evaluate(() => (window as HookWindow).__GL_TEST__!.release());
});

test('a finger sliding off a touch key lets go of it @hook', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-portrait', 'a phone held upright, by touch');
  test.setTimeout(120_000);
  await openGame(page);
  await useButtons(page);
  const cdp = await page.context().newCDPSession(page);
  const throttle = await centre(page.locator('[data-touch-key="throttle"]'));
  await page.evaluate(() => (window as HookWindow).__GL_TEST__!.manual(true));
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: throttle.x, y: throttle.y, id: 1 }],
  });
  const held = await page.evaluate(() => (window as HookWindow).__GL_TEST__!.step(30));
  expect(held.state).toBe('flying');
  // Slide well up and off the button, still touching.
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: throttle.x, y: throttle.y - 160, id: 1 }],
  });
  const off = await page.evaluate(() => (window as HookWindow).__GL_TEST__!.step(10));
  expect(off.lander.fuel).toBe(held.lander.fuel);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.evaluate(() => (window as HookWindow).__GL_TEST__!.release());
});
