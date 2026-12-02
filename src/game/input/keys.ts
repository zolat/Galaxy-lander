import type { KeyCode } from '../types';

/** What a key does (docs/05, On a computer). Shift is a modifier of the throttle keys. */
export type KeyAction = 'left' | 'right' | 'throttle' | 'half' | 'respawn';

/** The action of each key the game reads. */
export function keyAction(code: KeyCode): KeyAction {
  switch (code) {
    case 'ArrowLeft':
    case 'KeyA':
      return 'left';
    case 'ArrowRight':
    case 'KeyD':
      return 'right';
    case 'ArrowUp':
    case 'KeyW':
    case 'Space':
      return 'throttle';
    case 'ShiftLeft':
    case 'ShiftRight':
      return 'half';
    case 'KeyR':
      return 'respawn';
  }
}
