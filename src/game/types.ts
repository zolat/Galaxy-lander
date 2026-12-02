/**
 * The game layer's plain shapes: input samples, the viewport, the commands the app and the HUD
 * send, and the Tuning panel's knobs. Types and small tables only.
 */

/**
 * Keys are read by physical position (KeyboardEvent.code), so A and D sit under the left hand on
 * any layout (docs/05, On a computer). Backquote is not here: the Tuning panel takes it itself.
 */
export type KeyCode =
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'ArrowUp'
  | 'KeyA'
  | 'KeyD'
  | 'KeyW'
  | 'Space'
  | 'ShiftLeft'
  | 'ShiftRight'
  | 'KeyR';

/** Every key the game reads. */
export const KEY_CODES: readonly KeyCode[] = Object.freeze<KeyCode[]>([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'KeyA',
  'KeyD',
  'KeyW',
  'Space',
  'ShiftLeft',
  'ShiftRight',
  'KeyR',
]);
const KEY_CODE_SET: ReadonlySet<string> = new Set<string>(KEY_CODES);

/** True for a code the game reads. The adapter samples and prevents only these. */
export function isKeyCode(code: string): code is KeyCode {
  return KEY_CODE_SET.has(code);
}

export interface KeySample {
  readonly kind: 'key';
  readonly phase: 'down' | 'up';
  readonly code: KeyCode;
  readonly repeat: boolean;
}
/** deltaY in px. */
export interface WheelSample {
  readonly kind: 'wheel';
  readonly deltaY: number;
}
/** Focus lost or the page hidden: every key is let go. */
export interface BlurSample {
  readonly kind: 'blur';
}
export type InputSample = KeySample | WheelSample | BlurSample;

/** px the HUD keeps at each edge, the safe areas included. */
export interface Insets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}
/** The stage's size in CSS px, and what the HUD keeps of it. The camera fits the rest. */
export interface Viewport {
  readonly w: number;
  readonly h: number;
  readonly insets: Insets;
}
export interface ScreenPoint {
  x: number;
  y: number;
}

/** The dev multipliers the Tuning panel sets (core's DevTuning). */
export type DevKey = 'gravity' | 'thrust' | 'turn' | 'fuel' | 'limits' | 'preview';
export const DEV_KEYS: readonly DevKey[] = Object.freeze<DevKey[]>([
  'gravity',
  'thrust',
  'turn',
  'fuel',
  'limits',
  'preview',
]);

/** A Tuning panel slider: a dev multiplier, or the camera's zoom multiplier. */
export type KnobId = DevKey | 'zoom';
export interface KnobDef {
  readonly id: KnobId;
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

export type Command =
  /** Back on the checkpoint pad at once: R. */
  | { readonly kind: 'respawn' }
  | { readonly kind: 'setDev'; readonly key: DevKey; readonly value: number }
  /** The camera's zoom multiplier, as the wheel sets it. */
  | { readonly kind: 'setZoom'; readonly value: number }
  /** Every dev multiplier and the zoom back to 1. */
  | { readonly kind: 'resetTuning' }
  /**
   * Every tick's input from now on, in place of the controller's, until a command with null:
   * the test hook's way to fly. The controller keeps hearing the keys meanwhile.
   */
  | { readonly kind: 'script'; readonly input: number | null };
