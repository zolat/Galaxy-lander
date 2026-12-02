/**
 * The stopgap on-screen keys (docs/05, By touch: stopgap touch keys, step 1). Each button stands
 * for keys the key controller already reads, so a press is a key down and a release a key up, and
 * the controller, the tests and the recorder to come see one kind of input.
 *
 * OPEN: a stopgap so step 1 can be flown on a phone. Step 2 replaces it with the two touch
 * schemes behind the controller interface.
 *
 * Pure: it turns pointers on buttons into key samples and keeps no DOM.
 */
import type { KeyCode, KeySample } from '../types';

/** The flying buttons. Respawn and Tuning are commands, not keys. */
export type TouchKey = 'left' | 'right' | 'throttle' | 'half';
export const TOUCH_KEYS: readonly TouchKey[] = Object.freeze<TouchKey[]>([
  'left',
  'right',
  'throttle',
  'half',
]);

/**
 * The keys each button holds. Half throttle is Shift with a throttle key, on codes of its own
 * (ShiftRight and W), so holding both throttle buttons and letting go of one never lets go of the
 * other's key.
 */
const CODES: Readonly<Record<TouchKey, readonly KeyCode[]>> = Object.freeze({
  left: Object.freeze<KeyCode[]>(['ArrowLeft']),
  right: Object.freeze<KeyCode[]>(['ArrowRight']),
  throttle: Object.freeze<KeyCode[]>(['ArrowUp']),
  half: Object.freeze<KeyCode[]>(['ShiftRight', 'KeyW']),
});

export function touchKeyCodes(key: TouchKey): readonly KeyCode[] {
  return CODES[key];
}

export interface TouchKeyState {
  /**
   * A pointer went down on a button: the samples to push, its keys' downs if no other pointer
   * holds the button, else none. A pointer already down is let go of first.
   */
  press(pointer: number, key: TouchKey): KeySample[];
  /** A pointer let go, was cancelled or slid off its button: its keys' ups if it was the last. */
  release(pointer: number): KeySample[];
  /** Every button let go of. */
  releaseAll(): KeySample[];
  /** The button a pointer holds, or null. */
  held(pointer: number): TouchKey | null;
}

function samples(key: TouchKey, phase: 'down' | 'up'): KeySample[] {
  const codes = CODES[key];
  const out: KeySample[] = [];
  // Shift goes down before its throttle key and comes up after it, as a hand would press them.
  const order = phase === 'down' ? codes : [...codes].reverse();
  for (const code of order) out.push({ kind: 'key', phase, code, repeat: false });
  return out;
}

/** One pointer a button: two thumbs (a turn and the throttle) work at once. */
export function createTouchKeyState(): TouchKeyState {
  const pointers = new Map<number, TouchKey>();
  const count = (key: TouchKey): number => {
    let n = 0;
    for (const k of pointers.values()) if (k === key) n += 1;
    return n;
  };
  const release = (pointer: number): KeySample[] => {
    const key = pointers.get(pointer);
    if (key === undefined) return [];
    pointers.delete(pointer);
    return count(key) === 0 ? samples(key, 'up') : [];
  };
  return {
    press(pointer: number, key: TouchKey): KeySample[] {
      const out = release(pointer);
      const first = count(key) === 0;
      pointers.set(pointer, key);
      if (first) out.push(...samples(key, 'down'));
      return out;
    },
    release,
    releaseAll(): KeySample[] {
      const out: KeySample[] = [];
      for (const pointer of [...pointers.keys()]) out.push(...release(pointer));
      return out;
    },
    held(pointer: number): TouchKey | null {
      return pointers.get(pointer) ?? null;
    },
  };
}
