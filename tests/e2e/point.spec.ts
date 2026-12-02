import type { Page } from '@playwright/test';
import type { TestState } from '../../src/app/testHook';
import { expect, test } from './helpers/console';
import { openGame, shot, type HookWindow } from './helpers/game';
import { Fingers, type Finger } from './helpers/touch';

/*
 * The point scheme (docs/05, By touch; the owner's proposal of 2 December 2026): the nose turns
 * towards the finger, and a second finger fires. By real touch on a phone held upright, and by
 * mouse on the desktop, with real time stopped by the hook. A hop to the second pad is flown by
 * touches alone, closed-loop over the hook's readings, to show a landing can be made this way.
 */

const DEG = Math.PI / 180;

function wrap(a: number): number {
  let d = a % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

async function step(page: Page, ticks: number): Promise<TestState> {
  return page.evaluate((n) => (window as HookWindow).__GL_TEST__!.step(n), ticks);
}

/** A point `r` px from (x, y) along `angle`, kept on the screen and off the top-right buttons. */
function along(page: Page, x: number, y: number, angle: number, r: number, id: number): Finger {
  const vp = page.viewportSize()!;
  for (let k = r; k > 30; k -= 10) {
    const px = x + Math.cos(angle) * k;
    const py = y + Math.sin(angle) * k;
    const onScreen = px > 12 && px < vp.width - 12 && py > 12 && py < vp.height - 12;
    const onButtons = px > vp.width - 160 && py < 90;
    if (onScreen && !onButtons) return { id, x: px, y: py };
  }
  return { id, x: x + Math.cos(angle) * 30, y: y + Math.sin(angle) * 30 };
}

test('one finger turns the nose towards it, and a second finger fires @hook', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'phone-portrait', 'a phone held upright, by touch');
  test.setTimeout(120_000);
  await openGame(page);
  await expect(page.locator('.hud-hint')).toHaveText(/second finger fires/);
  await expect(page.locator('[data-touch-key]')).toHaveCount(2);
  const fingers = await Fingers.on(page);
  const start = await page.evaluate(() => {
    const h = (window as HookWindow).__GL_TEST__!;
    h.manual(true);
    return h.step(0);
  });
  const vp = page.viewportSize()!;
  const pad = start.pads[0];
  const up = Math.atan2(pad.ny, pad.nx);
  const fire: Finger = { id: 9, x: 40, y: vp.height - 60 };

  // One finger, straight up from the pad: it aims and never fires.
  const aim = along(page, start.screen.x, start.screen.y, up, 150, 1);
  await fingers.set([aim]);
  const aimed = await step(page, 10);
  expect(aimed.point.aiming).toBe(true);
  expect(aimed.lander.fuel).toBe(start.lander.fuel);
  expect(aimed.state).toBe('landed');

  // A second finger: a full burn, off the pad.
  await fingers.set([aim, fire]);
  const lifted = await step(page, 40);
  expect(lifted.state).toBe('flying');
  expect(lifted.lander.fuel).toBe(start.lander.fuel - 40 * 8);
  await shot(page, info, 'point-firing');

  // Lift it: the burn stops.
  await fingers.set([aim]);
  const coasting = await step(page, 10);
  expect(coasting.point.firing).toBe(false);
  expect(coasting.lander.fuel).toBe(lifted.lander.fuel);

  // The aim finger off to the side: the nose turns to it and settles, with no fuel burnt.
  const side = along(
    page,
    coasting.screen.x,
    coasting.screen.y,
    coasting.lander.heading + 80 * DEG,
    150,
    1,
  );
  await fingers.set([side]);
  const turned = await step(page, 90);
  expect(turned.point.hasTarget).toBe(true);
  expect(Math.abs(wrap(turned.lander.heading - turned.point.target))).toBeLessThan(3 * DEG);
  expect(Math.abs(wrap(turned.lander.heading - coasting.lander.heading))).toBeGreaterThan(40 * DEG);
  expect(turned.lander.fuel).toBe(coasting.lander.fuel);
  await shot(page, info, 'point-aiming');

  // Lift the aim: the heading holds.
  await fingers.lift();
  const held = await step(page, 30);
  expect(held.point.aiming).toBe(false);
  expect(Math.abs(wrap(held.lander.heading - turned.lander.heading))).toBeLessThan(2 * DEG);
  expect(held.lander.spin).toBe(0);
  await page.evaluate(() => (window as HookWindow).__GL_TEST__!.release());
});

test('a hop to the second pad flown by touches alone @hook', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-portrait', 'a phone held upright, by touch');
  test.setTimeout(240_000);
  await openGame(page);
  const fingers = await Fingers.on(page);
  const vp = page.viewportSize()!;
  const fire: Finger = { id: 9, x: 40, y: vp.height - 60 };
  let s = await page.evaluate(() => {
    const h = (window as HookWindow).__GL_TEST__!;
    h.manual(true);
    return h.step(0);
  });
  const target = 1;
  const T = s.tuning;
  const reach = T.footY + T.footR;
  const p0 = s.pads[target];
  const padR = Math.hypot(p0.x - s.bodies[p0.body].x, p0.y - s.bodies[p0.body].y);
  const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
  /** Ticks a control step runs: the fire finger is on or off for a whole step. */
  const every = 4;
  let descending = false;
  let carry = 0;
  let ticks = 0;
  let presses = 0;
  let firing = false;
  let shotLow = false;
  while (ticks < 90 / T.h) {
    if (s.state === 'wrecked') break;
    if (s.state === 'landed' && s.counts.liftoffs > 0) break;
    const b = s.bodies[p0.body];
    const p = s.pads[target];
    const dx = s.lander.x - b.x;
    const dy = s.lander.y - b.y;
    const r = Math.hypot(dx, dy);
    const ux = dx / r;
    const uy = dy / r;
    const tx = -uy;
    const ty = ux;
    const rvx = s.lander.vx - b.vx;
    const rvy = s.lander.vy - b.vy;
    const vr = rvx * ux + rvy * uy;
    const vt = rvx * tx + rvy * ty;
    const arc = wrap(Math.atan2(p.y - b.y, p.x - b.x) - Math.atan2(dy, dx)) * padR;
    const alt = r - padR - reach;
    const g = b.mu / (r * r);
    if (!descending && Math.abs(arc) < 5 && Math.abs(vt) < 4) descending = true;
    if (descending && Math.abs(arc) > 15) descending = false;
    const vtWant = clamp(arc * 0.9, -45, 45);
    const vrWant = descending ? -clamp(alt * 0.6, 3, 18) : clamp(45 - alt, -15, 25);
    const kv = 2.5;
    const ar = Math.max(0.1, g - (vt * vt) / r + kv * (vrWant - vr));
    const lean = (alt < 10 ? 4 : alt < 25 ? 15 : 55) * DEG;
    const at = clamp(kv * (vtWant - vt), -ar * Math.tan(lean), ar * Math.tan(lean));
    const want = Math.atan2(ar * uy + at * ty, ar * ux + at * tx);
    const err = wrap(want - s.lander.heading);
    // The engine is on or off: the share of each step it should burn, carried from step to step.
    const share = Math.cos(err) > 0.7 ? clamp(Math.hypot(ar, at) / T.thrust, 0, 1) : 0;
    carry += share;
    const fireNow = carry >= 0.5;
    if (fireNow) carry -= 1;
    if (fireNow && !firing) presses += 1;
    firing = fireNow;
    const aim = along(page, s.screen.x, s.screen.y, want, 120, 1);
    await fingers.set(fireNow ? [aim, fire] : [aim]);
    s = await page.evaluate((n) => {
      const h = (window as HookWindow).__GL_TEST__!;
      h.run(n);
      return h.state();
    }, every);
    ticks += every;
    if (!shotLow && descending && s.descent.height < 25) {
      shotLow = true;
      await page.evaluate(() => (window as HookWindow).__GL_TEST__!.step(0));
      await shot(page, info, 'point-descent');
    }
  }
  await fingers.lift();
  const end = await step(page, 1);
  const summary = JSON.stringify({ ticks, presses, state: end.state, wreck: end.wreck });
  expect(end.state, summary).toBe('landed');
  expect(end.lander.pad, summary).toBe(1);
  expect(end.counts.wrecks).toBe(0);
  await shot(page, info, 'point-landed');
  info.annotations.push({ type: 'hop', description: summary });
  await page.evaluate(() => (window as HookWindow).__GL_TEST__!.release());
});

test('the mouse points the nose and its button fires, unless pointMouse is off @hook', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'a mouse and a keyboard');
  test.setTimeout(120_000);
  await openGame(page);
  await expect(page.locator('.hud-hint')).toHaveText(/point with the mouse/);
  const start = await page.evaluate(() => {
    const h = (window as HookWindow).__GL_TEST__!;
    h.manual(true);
    return h.step(0);
  });
  const pad = start.pads[0];
  const up = Math.atan2(pad.ny, pad.nx);
  // The cursor above the pad and the up arrow held: it lifts off pointing at the cursor.
  const above = along(page, start.screen.x, start.screen.y, up, 150, 1);
  await page.mouse.move(above.x, above.y);
  await page.keyboard.down('ArrowUp');
  const lifted = await step(page, 40);
  await page.keyboard.up('ArrowUp');
  expect(lifted.state).toBe('flying');

  // The cursor off to the side: the nose follows it.
  const side = along(
    page,
    lifted.screen.x,
    lifted.screen.y,
    lifted.lander.heading + 70 * DEG,
    160,
    1,
  );
  await page.mouse.move(side.x, side.y);
  const turned = await step(page, 90);
  expect(Math.abs(wrap(turned.lander.heading - turned.point.target))).toBeLessThan(3 * DEG);
  expect(Math.abs(wrap(turned.lander.heading - lifted.lander.heading))).toBeGreaterThan(30 * DEG);
  await shot(page, info, 'point-mouse-aiming');

  // The left button fires.
  await page.mouse.down();
  const fired = await step(page, 10);
  expect(fired.lander.fuel).toBe(turned.lander.fuel - 10 * 8);
  await shot(page, info, 'point-mouse-firing');
  await page.mouse.up();

  // pointMouse off: neither the cursor nor the button does anything.
  await page.evaluate(() => (window as HookWindow).__GL_TEST__!.setSettings({ pointMouse: false }));
  const off = await step(page, 1);
  expect(off.settings.pointMouse).toBe(false);
  await expect(page.locator('.hud-hint')).toHaveCount(0);
  const away = along(page, off.screen.x, off.screen.y, off.lander.heading + 120 * DEG, 160, 1);
  await page.mouse.move(away.x, away.y);
  await page.mouse.down();
  const ignored = await step(page, 30);
  await page.mouse.up();
  expect(ignored.lander.fuel).toBe(off.lander.fuel);
  expect(Math.abs(wrap(ignored.lander.heading - off.lander.heading))).toBeLessThan(2 * DEG);
  expect(ignored.point.aiming).toBe(false);
  await page.evaluate(() => (window as HookWindow).__GL_TEST__!.release());
});
