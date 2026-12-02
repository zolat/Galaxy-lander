import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/core/config';
import { LOOP } from '../../src/core/feel';
import { createFrameClock, frameAlpha, frameTicks, type FrameClock } from '../../src/game/clock';
import { startLoop } from '../../src/app/loop';

/** A requestAnimationFrame that runs only when the test says so. */
function fakeRaf() {
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();
  const cancelled: number[] = [];
  return {
    raf(cb: FrameRequestCallback): number {
      const id = nextId++;
      pending.set(id, cb);
      return id;
    },
    caf(id: number): void {
      cancelled.push(id);
      pending.delete(id);
    },
    /** Runs every callback waiting now, at timestamp `now`. */
    fire(now: number): void {
      const due = [...pending.entries()];
      pending.clear();
      for (const [, cb] of due) cb(now);
    },
    get waiting(): number {
      return pending.size;
    },
    cancelled,
  };
}

const newClock = (): FrameClock =>
  createFrameClock(CONFIG.sim.h, LOOP.maxSteps, LOOP.maxFrameSeconds);
const STEP_MS = CONFIG.sim.h * 1000;

describe('app/loop', () => {
  it('asks for one animation frame at a time and gives each the clock ticks and alpha', () => {
    const clock = newClock();
    const twin = newClock();
    const fake = fakeRaf();
    const frames: [number, number][] = [];
    startLoop(
      clock,
      () => false,
      (n, a) => frames.push([n, a]),
      fake.raf,
      fake.caf,
    );
    expect(fake.waiting).toBe(1);
    const times = [1000, 1016.7, 1033.3, 1045.1, 1300, 1310];
    const expected: [number, number][] = [];
    for (const now of times) {
      fake.fire(now);
      expect(fake.waiting).toBe(1);
      const n = frameTicks(twin, now);
      expected.push([n, frameAlpha(twin)]);
    }
    expect(frames).toEqual(expected);
    // The 255 ms gap is capped and then dropped to the step limit.
    expect(frames[4]?.[0]).toBe(LOOP.maxSteps);
  });

  it('runs no ticks while paused, holds the last alpha and does not burst afterwards', () => {
    const clock = newClock();
    const fake = fakeRaf();
    let paused = false;
    const frames: [number, number][] = [];
    startLoop(
      clock,
      () => paused,
      (n, a) => frames.push([n, a]),
      fake.raf,
      fake.caf,
    );
    fake.fire(0);
    fake.fire(STEP_MS * 1.5);
    const held = frames[1]?.[1] ?? Number.NaN;
    expect(held).toBeGreaterThan(0.4);
    expect(held).toBeLessThan(0.6);

    paused = true;
    const pausedFrom = frames.length;
    for (let i = 1; i <= 30; i++) fake.fire(STEP_MS * 1.5 + i * 100);
    expect(frames.slice(pausedFrom)).toEqual(Array.from({ length: 30 }, () => [0, held]));

    paused = false;
    const last = STEP_MS * 1.5 + 30 * 100;
    fake.fire(last + STEP_MS);
    // One step of time since the last paused frame: one tick, not three seconds of them.
    expect(frames.at(-1)?.[0]).toBe(1);
    expect(frames.at(-1)?.[1]).toBeCloseTo(0, 9);
  });

  it('holds alpha 0 when paused before any frame has run', () => {
    const fake = fakeRaf();
    const frames: [number, number][] = [];
    startLoop(
      newClock(),
      () => true,
      (n, a) => frames.push([n, a]),
      fake.raf,
      fake.caf,
    );
    fake.fire(5);
    fake.fire(500);
    expect(frames).toEqual([
      [0, 0],
      [0, 0],
    ]);
  });

  it('never calls frame in manual mode, and keeps asking for frames', () => {
    const fake = fakeRaf();
    let calls = 0;
    const loop = startLoop(
      newClock(),
      () => false,
      () => calls++,
      fake.raf,
      fake.caf,
    );
    expect(loop.manual).toBe(false);
    fake.fire(0);
    expect(calls).toBe(1);
    loop.setManual(true);
    expect(loop.manual).toBe(true);
    for (let i = 1; i <= 10; i++) fake.fire(i * 50);
    expect(calls).toBe(1);
    expect(fake.waiting).toBe(1);
  });

  it('resets the clock when leaving manual mode, so the first frame back runs nothing', () => {
    const clock = newClock();
    const fake = fakeRaf();
    const frames: [number, number][] = [];
    const loop = startLoop(
      clock,
      () => false,
      (n, a) => frames.push([n, a]),
      fake.raf,
      fake.caf,
    );
    fake.fire(0);
    loop.setManual(true);
    fake.fire(100);
    fake.fire(5000);
    loop.setManual(false);
    expect(loop.manual).toBe(false);
    fake.fire(9000);
    expect(frames.at(-1)).toEqual([0, 0]);
    expect(clock.last).toBe(9000);
    fake.fire(9000 + 2 * STEP_MS);
    expect(frames.at(-1)?.[0]).toBe(2);
    expect(clock.dropped).toBe(0);
  });

  it('stop cancels the pending callback and frames stop', () => {
    const fake = fakeRaf();
    let calls = 0;
    const loop = startLoop(
      newClock(),
      () => false,
      () => calls++,
      fake.raf,
      fake.caf,
    );
    fake.fire(0);
    fake.fire(10);
    expect(calls).toBe(2);
    loop.stop();
    expect(fake.cancelled).toEqual([3]);
    expect(fake.waiting).toBe(0);
    loop.stop();
    expect(fake.cancelled).toEqual([3]);
  });

  it('a callback already running when stop is called asks for no more frames', () => {
    const fake = fakeRaf();
    let calls = 0;
    let stopNow = (): void => {};
    const loop = startLoop(
      newClock(),
      () => false,
      () => {
        calls++;
        stopNow();
      },
      fake.raf,
      fake.caf,
    );
    stopNow = () => loop.stop();
    fake.fire(0);
    expect(calls).toBe(1);
    expect(fake.waiting).toBe(0);
    fake.fire(10);
    expect(calls).toBe(1);
  });

  it('keeps running after a frame throws', () => {
    const fake = fakeRaf();
    let calls = 0;
    startLoop(
      newClock(),
      () => false,
      () => {
        calls++;
        if (calls === 1) throw new Error('boom');
      },
      fake.raf,
      fake.caf,
    );
    expect(() => fake.fire(0)).toThrow('boom');
    expect(fake.waiting).toBe(1);
    fake.fire(10);
    expect(calls).toBe(2);
  });
});
