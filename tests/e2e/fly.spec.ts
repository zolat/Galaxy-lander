import type { Page } from '@playwright/test';
import type { TestState } from '../../src/app/testHook';
import { expect, test } from './helpers/console';
import { openGame, shot, type HookWindow } from './helpers/game';

/*
 * Step 1's flights, through the test hook with real time stopped (docs/design/step-1-contract.md,
 * Gates): a hop from the home pad that lands on Pip's second pad, flown by a simple closed-loop
 * controller in the page over the hook's readings, so it does not hang on exact numbers; a wreck
 * that shows its reason and then respawns on the pad; and the keys flying the lander.
 */

/** What the in-page autopilot reports. */
interface HopResult {
  state: TestState;
  ticks: number;
  /** The highest the feet went over the ground on the way. */
  peak: number;
  /** The touchdown's readings a tick before it. */
  last: { vr: number; vt: number; tiltDeg: number };
}

/**
 * Flies from where the lander is to pad `target` of its system and lands there, in the page. A
 * plain controller in polar terms about the pad's planet: climb to a cruise height, carry the
 * speed round the planet that brings it over the pad, then come straight down slowly. Each step
 * it wants a velocity, turns that into an acceleration with gravity and the turn of the orbit
 * allowed for, points the lander along it (leaning less the nearer the ground) and sets the
 * throttle to its size. It stops early, mid-descent, once the feet are under `stopBelow` u (0
 * flies to the end). Serialised into the page, so it uses nothing from outside itself.
 */
function flyToPad([target, stopBelow]: [number, number]): HopResult {
  const hook = (window as HookWindow).__GL_TEST__;
  if (hook === undefined) throw new Error('no test hook');
  const TAU = 2 * Math.PI;
  const wrap = (a: number): number => {
    let d = a % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
  };
  const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
  const DEG = Math.PI / 180;

  let s = hook.state();
  const pad0 = s.pads[target];
  const T = s.tuning;
  const padR = Math.hypot(pad0.x - s.bodies[pad0.body].x, pad0.y - s.bodies[pad0.body].y);
  const reach = T.footY + T.footR;
  const cruise = 45;
  const maxTicks = Math.round(90 / T.h);
  const every = 2;
  let ticks = 0;
  let descending = false;
  let carry = 0;
  let peak = 0;
  const last = { vr: 0, vt: 0, tiltDeg: 0 };
  while (ticks < maxTicks) {
    s = hook.state();
    if (s.state === 'wrecked') break;
    if (s.state === 'landed' && s.counts.liftoffs > 0) break;
    if (descending && s.descent.height < stopBelow) break;
    const b = s.bodies[pad0.body];
    const p = s.pads[target];
    const dx = s.lander.x - b.x;
    const dy = s.lander.y - b.y;
    const r = Math.hypot(dx, dy);
    const ux = dx / r;
    const uy = dy / r;
    // Clockwise round the planet, the way the angle grows on screen.
    const tx = -uy;
    const ty = ux;
    const rvx = s.lander.vx - b.vx;
    const rvy = s.lander.vy - b.vy;
    const vr = rvx * ux + rvy * uy;
    const vt = rvx * tx + rvy * ty;
    const arc = wrap(Math.atan2(p.y - b.y, p.x - b.x) - Math.atan2(dy, dx)) * padR;
    const alt = r - padR - reach;
    const g = b.mu / (r * r);
    last.vr = vr;
    last.vt = vt;
    last.tiltDeg = wrap(s.lander.heading - Math.atan2(uy, ux)) / DEG;
    if (!descending && Math.abs(arc) < 5 && Math.abs(vt) < 4) descending = true;
    if (descending && Math.abs(arc) > 15) descending = false;
    peak = Math.max(peak, s.descent.height);

    const vtWant = clamp(arc * 0.9, -45, 45);
    const vrWant = descending ? -clamp(alt * 0.6, 3, 18) : clamp(cruise - alt, -15, 25);
    const kv = 2.5;
    // Never push towards the planet: the most is to cut the engine.
    const ar = Math.max(0.1, g - (vt * vt) / r + kv * (vrWant - vr));
    const lean = (alt < 10 ? 4 : alt < 25 ? 15 : 55) * DEG;
    const at = clamp(kv * (vtWant - vt), -ar * Math.tan(lean), ar * Math.tan(lean));
    const want = Math.atan2(ar * uy + at * ty, ar * ux + at * tx);
    const err = wrap(want - s.lander.heading);
    const spinWant = clamp(err * 8, -T.turnRate, T.turnRate);
    const turn = clamp(Math.round((spinWant / T.turnRate) * 8), -8, 8);
    const align = Math.cos(err);
    const size = (Math.hypot(ar, at) / T.thrust) * 8;
    // The throttle is whole eighths: what rounding leaves is carried to the next step, so the
    // mean thrust is what was asked (a rounded hover can hold a lander off the ground for good).
    const exact = clamp(align > 0.7 ? size * align : 0, 0, 8);
    const thr = clamp(Math.round(exact + carry), 0, 8);
    carry += exact - thr;
    hook.run(every, turn, thr);
    ticks += every;
  }
  return { state: hook.step(0), ticks, peak, last };
}

async function hook<T>(page: Page, fn: () => T): Promise<T> {
  return page.evaluate(fn);
}

test('a scripted hop lifts off the home pad and lands on the second pad @hook', async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  await openGame(page);
  await shot(page, info, 'on-the-pad');
  const start = await hook(page, () => (window as HookWindow).__GL_TEST__!.state());
  expect(start.state).toBe('landed');
  expect(start.lander.pad).toBe(0);
  expect(start.pads.length).toBeGreaterThanOrEqual(2);
  // The HUD at rest: LANDED on the pad, the key hint, the fuel full.
  await expect(page.locator('.hud-status')).toHaveText('LANDED, PAD');
  await expect(page.locator('.hud-hint')).toBeVisible();
  await expect(page.locator('#hud')).toHaveAttribute('data-fuel', '100');

  // A short burn: off the pad, flame and coast line, for the picture of flight.
  const climbing = await hook(page, () => {
    const h = (window as HookWindow).__GL_TEST__!;
    h.run(50, 0, 8);
    return h.step(10, 0, 8);
  });
  expect(climbing.state).toBe('flying');
  expect(climbing.counts.liftoffs).toBe(1);
  await expect(page.locator('#hud')).toHaveAttribute('data-throttle', '8');
  await expect(page.locator('.hud-status')).toHaveText(/^(SUBORBITAL|IN ORBIT|ESCAPING)/);
  await expect(page.locator('.hud-descent')).not.toHaveClass(/is-off/);
  await shot(page, info, 'lift-off');

  // Down to the close view over the second pad, for its picture, then on to the landing.
  const low = await page.evaluate(flyToPad, [1, 25] as [number, number]);
  expect(low.state.state).toBe('flying');
  await expect(page.locator('.hud-descent')).not.toHaveClass(/is-off/);
  await shot(page, info, 'descent');
  const hop = await page.evaluate(flyToPad, [1, 0] as [number, number]);
  const end = hop.state;
  expect(end.state, JSON.stringify({ ...hop, state: undefined })).toBe('landed');
  expect(end.lander.pad).toBe(1);
  expect(end.journey.checkpoint).toBe(1);
  expect(end.counts.wrecks).toBe(0);
  expect(end.counts.landings).toBe(1);
  expect(['landed', 'perfect']).toContain(end.toast);
  // It was a hop, not a skim along the ground.
  expect(Math.max(low.peak, hop.peak)).toBeGreaterThan(30);
  // The engine off, as a player would leave it on the pad.
  await page.evaluate(() => (window as HookWindow).__GL_TEST__!.step(1, 0, 0));
  await expect(page.locator('.hud-toast')).toHaveText(/^(LANDED|PERFECT LANDING)$/);
  await expect(page.locator('.hud-status')).toHaveText('LANDED, PAD');
  await expect(page.locator('.hud-hint')).toHaveCount(0);
  await shot(page, info, 'landed-second-pad');
});

test('a scripted wreck shows its reason, then the lander respawns on its pad @hook', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await openGame(page);
  // Up off the pad under full throttle, then the engine cut: it falls back far too fast.
  const wrecked = await hook(page, () => {
    const h = (window as HookWindow).__GL_TEST__!;
    h.run(60, 0, 8);
    let s = h.state();
    for (let i = 0; i < 600 && s.state !== 'wrecked'; i += 1) {
      h.run(2, 0, 0);
      s = h.state();
    }
    // A few ticks on, so the pieces have flown.
    return h.step(12);
  });
  expect(wrecked.state).toBe('wrecked');
  expect(wrecked.counts.wrecks).toBe(1);
  expect(wrecked.toast).toBe('tooFast');
  expect(wrecked.wreck.limit).toBe(28);
  expect(wrecked.wreck.value).toBeGreaterThan(28);
  const toast = page.locator('.hud-toast');
  await expect(toast).toHaveText(/^TOO FAST: \d+ INTO THE GROUND, LIMIT 28$/);
  await expect(toast).toHaveText(
    `TOO FAST: ${Math.round(wrecked.wreck.value)} INTO THE GROUND, LIMIT 28`,
  );
  await shot(page, info, 'wreck');

  const back = await hook(page, () => {
    const h = (window as HookWindow).__GL_TEST__!;
    return h.step(h.state().tuning.respawnTicks);
  });
  expect(back.state).toBe('landed');
  expect(back.counts.respawns).toBe(1);
  expect(back.lander.pad).toBe(0);
  expect(back.lander.fuel).toBe(back.tuning.fuelUnits);
  await expect(toast).toHaveCount(0);
  await expect(page.locator('.hud-status')).toHaveText('LANDED, PAD');
  await shot(page, info, 'respawned');
});

test('the keys fly the lander, and R puts it back on the pad @hook', async ({ page }) => {
  test.setTimeout(120_000);
  await openGame(page);
  await hook(page, () => (window as HookWindow).__GL_TEST__!.manual(true));
  await page.keyboard.down('ArrowUp');
  const up = await hook(page, () => (window as HookWindow).__GL_TEST__!.step(60));
  expect(up.state).toBe('flying');
  expect(up.lander.fuel).toBe(up.tuning.fuelUnits - 60 * 8);
  // Shift halves it: four units a tick.
  await page.keyboard.down('Shift');
  const half = await hook(page, () => (window as HookWindow).__GL_TEST__!.step(10));
  expect(up.lander.fuel - half.lander.fuel).toBe(10 * 4);
  await page.keyboard.up('Shift');
  await page.keyboard.up('ArrowUp');
  // D turns clockwise.
  await page.keyboard.down('KeyD');
  const turned = await hook(page, () => (window as HookWindow).__GL_TEST__!.step(20));
  await page.keyboard.up('KeyD');
  expect(turned.lander.heading).toBeGreaterThan(half.lander.heading);
  expect(turned.lander.fuel).toBe(half.lander.fuel);
  // R: back on the checkpoint pad at once.
  await page.keyboard.press('KeyR');
  const back = await hook(page, () => (window as HookWindow).__GL_TEST__!.step(1));
  expect(back.state).toBe('landed');
  expect(back.lander.pad).toBe(0);
  expect(back.counts.respawns).toBe(1);
  await hook(page, () => (window as HookWindow).__GL_TEST__!.release());
});
