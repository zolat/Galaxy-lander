import { expect, test } from './helpers/console';
import { openGame, shot, type HookWindow } from './helpers/game';

/*
 * The Tuning panel (docs/07, Step 1): Backquote opens it, a slider changes a dev multiplier and
 * the flight carries on under it, Reset puts every multiplier back, and the zoom slider moves the
 * camera's multiplier. The world never pauses while it is open.
 */

test('backquote opens the Tuning panel, and a multiplier takes effect @hook', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await openGame(page);
  const panel = page.getByRole('dialog', { name: 'Tuning' });
  await expect(panel).toHaveCount(0);
  await page.keyboard.press('Backquote');
  await expect(panel).toBeVisible();
  expect(await page.evaluate(() => (window as HookWindow).__GL_TEST__!.devOpen())).toBe(true);
  await shot(page, info, 'tuning-open');

  // A quarter of the thrust is less than Pip's weight: full throttle burns fuel and does not lift.
  await panel.locator('[data-knob="thrust"]').fill('0.25');
  await expect(panel.locator('[data-knob="thrust"]')).toHaveValue('0.25');
  const weak = await page.evaluate(() => {
    const h = (window as HookWindow).__GL_TEST__!;
    return h.step(60, 0, 8);
  });
  expect(weak.dev.thrust).toBe(0.25);
  expect(weak.state).toBe('landed');
  expect(weak.lander.fuel).toBeLessThan(weak.tuning.fuelUnits);

  // Reset: full thrust again, and the same burn lifts off.
  await panel.getByRole('button', { name: 'Reset' }).click();
  const strong = await page.evaluate(() => {
    const h = (window as HookWindow).__GL_TEST__!;
    return h.step(60, 0, 8);
  });
  expect(strong.dev.thrust).toBe(1);
  expect(strong.state).toBe('flying');

  // The zoom slider is the camera's multiplier.
  await panel.locator('[data-knob="zoom"]').fill('2');
  const zoomed = await page.evaluate(() => (window as HookWindow).__GL_TEST__!.step(1));
  expect(zoomed.camera.manual).toBe(2);

  // Backquote closes it again, and the world ran on while it was open.
  await page.keyboard.press('Backquote');
  await expect(panel).toHaveCount(0);
  expect(zoomed.tick).toBeGreaterThan(120);
  await page.evaluate(() => (window as HookWindow).__GL_TEST__!.release());
});

test('the gravity multiplier carries the flight on under the new gravity @hook', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openGame(page);
  // The same hop up and fall twice, once at half gravity: it stays up longer.
  const airTime = async (gravity: number): Promise<number> =>
    page.evaluate((g) => {
      const h = (window as HookWindow).__GL_TEST__!;
      h.setDev('gravity', g);
      h.step(0);
      h.run(30, 0, 8);
      let ticks = 30;
      while (h.state().state === 'flying' && ticks < 6000) {
        h.run(2, 0, 0);
        ticks += 2;
      }
      h.respawn();
      h.step(0);
      return ticks;
    }, gravity);
  const normal = await airTime(1);
  const light = await airTime(0.5);
  expect(light).toBeGreaterThan(normal * 1.5);
});

test('after a slider is dragged, the arrow keys fly the lander @hook', async ({ page }) => {
  test.setTimeout(120_000);
  await openGame(page);
  await page.keyboard.press('Backquote');
  const panel = page.getByRole('dialog', { name: 'Tuning' });
  await expect(panel).toBeVisible();
  // Drag the zoom slider by a pointer, a little to the right, and let go.
  const slider = panel.locator('[data-knob="zoom"]');
  const box = await slider.boundingBox();
  if (box === null) throw new Error('the zoom slider is not laid out');
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => slider.evaluate((el) => el === document.activeElement)).toBe(false);
  const zoomed = await page.evaluate(() => (window as HookWindow).__GL_TEST__!.step(0));
  expect(zoomed.camera.manual).not.toBe(1);

  // The up arrow now fires the engine: the lander lifts off on a full burn.
  await page.keyboard.down('ArrowUp');
  const up = await page.evaluate(() => (window as HookWindow).__GL_TEST__!.step(40));
  await page.keyboard.up('ArrowUp');
  expect(up.lander.fuel).toBe(up.tuning.fuelUnits - 40 * 8);
  expect(up.state).toBe('flying');
  // And the slider kept its value: the arrow did not move it.
  expect(up.camera.manual).toBe(zoomed.camera.manual);
  await page.evaluate(() => (window as HookWindow).__GL_TEST__!.release());
});
