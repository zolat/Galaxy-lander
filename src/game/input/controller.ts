import { packInput } from '../../core/lander';
import type { InputSample, KeyCode } from '../types';
import { keyAction } from './keys';

/**
 * A controller turns a hand's input into one packed input a tick (docs/05, Flying): a turn of -8
 * to 8 and a throttle of 0 to 8. Step 1 has the keys; step 2 adds the touch schemes behind this
 * same interface. A controller describes and does not draw.
 */
export interface FlightController {
  /** Takes one sample. Samples arrive in order, at the start of a frame. */
  sample(s: InputSample): void;
  /** The packed input for the next tick. */
  input(): number;
  /** Lets go of everything, as a blur does. */
  release(): void;
}

/** The input's scale (docs/03, The input): eighths of the full turn rate and of full thrust. */
const FULL = 8;
/** Shift with a throttle key: half throttle (docs/05). */
const HALF = 4;

/**
 * The keys (docs/05, On a computer): left arrow or A turns anticlockwise, right arrow or D
 * clockwise, both cancel; up arrow, W or Space is full throttle, and with Shift held half. Each key
 * is held by its own code, so letting go of one of two keys with the same action keeps it. A key
 * repeat changes nothing.
 */
export function createKeyController(): FlightController {
  const held = new Set<KeyCode>();
  let left = 0;
  let right = 0;
  let throttle = 0;
  let half = 0;

  const count = (code: KeyCode, by: number): void => {
    switch (keyAction(code)) {
      case 'left':
        left += by;
        break;
      case 'right':
        right += by;
        break;
      case 'throttle':
        throttle += by;
        break;
      case 'half':
        half += by;
        break;
      case 'respawn':
        break;
    }
  };

  const release = (): void => {
    held.clear();
    left = 0;
    right = 0;
    throttle = 0;
    half = 0;
  };

  return {
    sample(s: InputSample): void {
      if (s.kind === 'blur') {
        release();
        return;
      }
      if (s.kind !== 'key') return;
      if (s.phase === 'down') {
        if (held.has(s.code)) return;
        held.add(s.code);
        count(s.code, 1);
      } else {
        if (!held.delete(s.code)) return;
        count(s.code, -1);
      }
    },
    input(): number {
      const turn = (right > 0 ? FULL : 0) - (left > 0 ? FULL : 0);
      const thr = throttle > 0 ? (half > 0 ? HALF : FULL) : 0;
      return packInput(turn, thr);
    },
    release,
  };
}
