import { describe, expect, it } from 'vitest';
import { inputThrottle, inputTurn, packInput } from '../../../src/core/lander';
import { createKeyController } from '../../../src/game/input/controller';
import { keyAction } from '../../../src/game/input/keys';
import { isKeyCode, KEY_CODES } from '../../../src/game/types';
import type { InputSample, KeyCode } from '../../../src/game/types';

/*
 * The keys (docs/05, On a computer), from synthetic samples: turn, full and half throttle, two
 * keys with one action, repeats, a blur, and what the controller does not take (R).
 */

const down = (code: KeyCode, repeat = false): InputSample => ({
  kind: 'key',
  phase: 'down',
  code,
  repeat,
});
const up = (code: KeyCode): InputSample => ({ kind: 'key', phase: 'up', code, repeat: false });

function feed(...samples: InputSample[]): { turn: number; throttle: number } {
  const c = createKeyController();
  for (const s of samples) c.sample(s);
  const input = c.input();
  return { turn: inputTurn(input), throttle: inputThrottle(input) };
}

describe('the key controller', () => {
  it('sends nothing with no key held', () => {
    expect(createKeyController().input()).toBe(packInput(0, 0));
  });

  it.each<[KeyCode, number]>([
    ['ArrowLeft', -8],
    ['KeyA', -8],
    ['ArrowRight', 8],
    ['KeyD', 8],
  ])('turns with %s at full rate (%d)', (code, turn) => {
    expect(feed(down(code))).toEqual({ turn, throttle: 0 });
  });

  it.each<KeyCode>(['ArrowUp', 'KeyW', 'Space'])('fires at full throttle with %s', (code) => {
    expect(feed(down(code))).toEqual({ turn: 0, throttle: 8 });
  });

  it.each<KeyCode>(['ShiftLeft', 'ShiftRight'])('fires at half throttle with %s held', (shift) => {
    expect(feed(down(shift), down('ArrowUp'))).toEqual({ turn: 0, throttle: 4 });
    // Shift pressed after the throttle key halves it too, and letting go of it gives full again.
    expect(feed(down('Space'), down(shift))).toEqual({ turn: 0, throttle: 4 });
    expect(feed(down('Space'), down(shift), up(shift))).toEqual({ turn: 0, throttle: 8 });
  });

  it('does nothing with Shift alone', () => {
    expect(feed(down('ShiftLeft'))).toEqual({ turn: 0, throttle: 0 });
  });

  it('cancels a turn when both ways are held, and turns and fires together', () => {
    expect(feed(down('ArrowLeft'), down('KeyD'))).toEqual({ turn: 0, throttle: 0 });
    expect(feed(down('KeyA'), down('KeyW'))).toEqual({ turn: -8, throttle: 8 });
  });

  it('keeps an action while a second key with it is still held', () => {
    expect(feed(down('ArrowUp'), down('Space'), up('ArrowUp'))).toEqual({ turn: 0, throttle: 8 });
    expect(feed(down('ArrowUp'), down('Space'), up('ArrowUp'), up('Space'))).toEqual({
      turn: 0,
      throttle: 0,
    });
  });

  it('counts a key repeat as nothing, and a release without a press as nothing', () => {
    expect(feed(down('KeyA'), down('KeyA', true), down('KeyA', true), up('KeyA'))).toEqual({
      turn: 0,
      throttle: 0,
    });
    expect(feed(up('KeyA'), down('KeyD'))).toEqual({ turn: 8, throttle: 0 });
  });

  it('lets go of everything on a blur, and on release', () => {
    expect(feed(down('KeyA'), down('Space'), { kind: 'blur' })).toEqual({ turn: 0, throttle: 0 });
    const c = createKeyController();
    c.sample(down('KeyD'));
    c.sample(down('ArrowUp'));
    c.release();
    expect(c.input()).toBe(packInput(0, 0));
    // A release after the blur finds nothing held, and the next press counts from nothing.
    c.sample(up('KeyD'));
    c.sample(down('KeyD'));
    expect(inputTurn(c.input())).toBe(8);
  });

  it('leaves R and the wheel to the game', () => {
    expect(feed(down('KeyR'), { kind: 'wheel', deltaY: 100 })).toEqual({ turn: 0, throttle: 0 });
  });
});

describe('the key table', () => {
  it('gives every key the game reads an action, and reads no other', () => {
    for (const code of KEY_CODES) expect(isKeyCode(code)).toBe(true);
    expect(isKeyCode('Backquote')).toBe(false);
    expect(isKeyCode('KeyM')).toBe(false);
    expect(KEY_CODES.map(keyAction)).toEqual([
      'left',
      'right',
      'throttle',
      'left',
      'right',
      'throttle',
      'throttle',
      'half',
      'half',
      'respawn',
    ]);
  });
});
