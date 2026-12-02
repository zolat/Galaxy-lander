/**
 * The frame clock: turns frame timestamps into a whole number of fixed steps (lifted from Planet Golf). Real time
 * enters the game only here, as a count of ticks, so the game itself never reads a clock.
 */

/** Added before the floor so a frame exactly one step long is not lost to rounding in acc / stepMs. */
const TICK_EPSILON = 1e-9;
/** Keeps the alpha strictly below 1, so the renderer never draws the next tick before it runs. */
const ALPHA_MAX = 0.999999;

export interface FrameClock {
  readonly stepMs: number;
  readonly maxSteps: number;
  readonly maxFrameMs: number;
  started: boolean;
  /** ms, the timestamp of the last frame counted. */
  last: number;
  /** ms of real time not yet run as ticks. */
  acc: number;
  /** Frames that hit maxSteps and lost their backlog. */
  dropped: number;
}

export function createFrameClock(
  stepSeconds: number,
  maxSteps: number,
  maxFrameSeconds: number,
): FrameClock {
  if (!(Number.isFinite(stepSeconds) && stepSeconds > 0)) {
    throw new RangeError(
      `createFrameClock: stepSeconds must be finite and positive, got ${stepSeconds}`,
    );
  }
  if (!(Number.isInteger(maxSteps) && maxSteps >= 1)) {
    throw new RangeError(
      `createFrameClock: maxSteps must be a whole number of at least 1, got ${maxSteps}`,
    );
  }
  if (!(Number.isFinite(maxFrameSeconds) && maxFrameSeconds > 0)) {
    throw new RangeError(
      `createFrameClock: maxFrameSeconds must be finite and positive, got ${maxFrameSeconds}`,
    );
  }
  return {
    stepMs: stepSeconds * 1000,
    maxSteps,
    maxFrameMs: maxFrameSeconds * 1000,
    started: false,
    last: 0,
    acc: 0,
    dropped: 0,
  };
}

/** Ticks to run this frame, 0 to maxSteps. */
export function frameTicks(c: FrameClock, nowMs: number): number {
  // A bad timestamp must not poison last or acc for every later frame, so it counts as no time.
  if (!Number.isFinite(nowMs)) return 0;
  if (!c.started) {
    resetClock(c, nowMs);
    return 0;
  }
  const gap = nowMs - c.last;
  // A stall, a debugger pause or a throttled tab counts as at most maxFrameMs. A timestamp from
  // before a reset gives a negative gap, which counts as nothing.
  const dt = gap > 0 ? Math.min(gap, c.maxFrameMs) : 0;
  c.last = nowMs;
  c.acc += dt;
  let n = Math.floor(c.acc / c.stepMs + TICK_EPSILON);
  if (n > c.maxSteps) {
    // The backlog is dropped (docs/02): the game slows down rather than jumps.
    n = c.maxSteps;
    c.acc = 0;
    c.dropped += 1;
  } else {
    c.acc = Math.max(0, c.acc - n * c.stepMs);
  }
  return n;
}

/** How far the drawn state sits between the last tick and the next, in [0, 1). */
export function frameAlpha(c: FrameClock): number {
  return Math.min(c.acc / c.stepMs, ALPHA_MAX);
}

/** Starts counting afresh from nowMs, so the next frame cannot burst. */
export function resetClock(c: FrameClock, nowMs: number): void {
  c.started = true;
  c.last = nowMs;
  c.acc = 0;
}

/** A duration from config as a whole number of ticks, never fewer than one. */
export function secondsToTicks(seconds: number, h: number): number {
  return Math.max(1, Math.round(seconds / h));
}
