import { frameAlpha, frameTicks, resetClock, type FrameClock } from '../game/clock';

/**
 * The animation frame loop (lifted from Planet Golf). It turns frame timestamps into ticks
 * through the clock and does nothing else: what a frame does is the caller's `frame`. The
 * renderer's own ticker is never started, so this is the only thing that draws.
 */
export interface LoopHandle {
  stop(): void;
  /** While manual, the loop's frames do nothing and the test hook runs frames itself. */
  setManual(manual: boolean): void;
  readonly manual: boolean;
}

/**
 * Starts the loop. `raf` and `caf` default to the page's requestAnimationFrame and
 * cancelAnimationFrame, looked up when the loop starts and not on import, so a unit test in Node
 * passes fakes and never needs the globals.
 */
export function startLoop(
  clock: FrameClock,
  isPaused: () => boolean,
  frame: (ticks: number, alpha: number) => void,
  raf: (cb: FrameRequestCallback) => number = (cb) => requestAnimationFrame(cb),
  caf: (id: number) => void = (id) => cancelAnimationFrame(id),
): LoopHandle {
  let manual = false;
  let stopped = false;
  // Leaving manual mode resets the clock on the next frame, since only a frame has a timestamp.
  let resetPending = false;
  // A paused frame draws at the alpha of the last frame that ran, so the picture holds still.
  let lastAlpha = frameAlpha(clock);
  let pending = 0;

  const onFrame = (now: number): void => {
    if (stopped) return;
    // Scheduled first, so a frame that throws does not stop the game for good.
    pending = raf(onFrame);
    if (manual) return;
    if (resetPending) {
      resetPending = false;
      resetClock(clock, now);
    }
    if (isPaused()) {
      // Every paused frame restarts the count, so the first frame after the pause cannot burst.
      resetClock(clock, now);
      frame(0, lastAlpha);
      return;
    }
    const ticks = frameTicks(clock, now);
    lastAlpha = frameAlpha(clock);
    frame(ticks, lastAlpha);
  };

  pending = raf(onFrame);

  return {
    stop(): void {
      if (stopped) return;
      stopped = true;
      caf(pending);
    },
    setManual(next: boolean): void {
      if (manual && !next) resetPending = true;
      manual = next;
    },
    get manual(): boolean {
      return manual;
    },
  };
}
