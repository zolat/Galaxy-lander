import { describe, expect, it } from 'vitest';
import { inputThrottle, inputTurn } from '../../../src/core/lander';
import { createKeyController } from '../../../src/game/input/controller';
import { keyAction } from '../../../src/game/input/keys';
import { createTouchKeyState, TOUCH_KEYS, touchKeyCodes } from '../../../src/game/input/touchKeys';
import type { KeySample } from '../../../src/game/types';

/*
 * The stopgap touch keys: each button is the keys it stands for, one pointer a button, two
 * thumbs at once, a second finger on a held button changes nothing, and the last one off lets go.
 */

function drive(batches: KeySample[][]): { turn: number; throttle: number } {
  const c = createKeyController();
  for (const batch of batches) for (const s of batch) c.sample(s);
  const input = c.input();
  return { turn: inputTurn(input), throttle: inputThrottle(input) };
}

describe('the touch keys', () => {
  it('stand for keys the controller reads, with the action their button names', () => {
    expect(TOUCH_KEYS.map((k) => touchKeyCodes(k).map(keyAction))).toEqual([
      ['left'],
      ['right'],
      ['throttle'],
      ['half', 'throttle'],
    ]);
  });

  it('turn, fire and half fire through the key controller', () => {
    const t = createTouchKeyState();
    expect(drive([t.press(1, 'left')])).toEqual({ turn: -8, throttle: 0 });
    const u = createTouchKeyState();
    expect(drive([u.press(1, 'throttle'), u.press(2, 'right')])).toEqual({ turn: 8, throttle: 8 });
    const v = createTouchKeyState();
    expect(drive([v.press(1, 'half')])).toEqual({ turn: 0, throttle: 4 });
  });

  it('lets go when the pointer that pressed lets go, and only then', () => {
    const t = createTouchKeyState();
    const down = t.press(1, 'throttle');
    expect(t.release(2)).toEqual([]);
    const up = t.release(1);
    expect(up).toEqual([{ kind: 'key', phase: 'up', code: 'ArrowUp', repeat: false }]);
    expect(drive([down, up])).toEqual({ turn: 0, throttle: 0 });
    expect(t.held(1)).toBeNull();
  });

  it('keeps a button held while a second finger is still on it', () => {
    const t = createTouchKeyState();
    const a = t.press(1, 'left');
    expect(t.press(2, 'left')).toEqual([]);
    expect(t.release(1)).toEqual([]);
    expect(drive([a])).toEqual({ turn: -8, throttle: 0 });
    expect(t.release(2).map((s) => s.phase)).toEqual(['up']);
  });

  it('keeps full throttle when the half button is let go of, and the other way round', () => {
    const t = createTouchKeyState();
    const batches = [t.press(1, 'throttle'), t.press(2, 'half')];
    expect(drive(batches)).toEqual({ turn: 0, throttle: 4 });
    batches.push(t.release(2));
    expect(drive(batches)).toEqual({ turn: 0, throttle: 8 });
  });

  it('moves a pointer from one button to another, and lets go of everything at once', () => {
    const t = createTouchKeyState();
    const batches = [t.press(1, 'left'), t.press(1, 'right')];
    expect(drive(batches)).toEqual({ turn: 8, throttle: 0 });
    batches.push(t.press(2, 'throttle'), t.releaseAll());
    expect(drive(batches)).toEqual({ turn: 0, throttle: 0 });
    expect(t.releaseAll()).toEqual([]);
  });
});
