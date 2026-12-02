import { FEEL } from '../core/feel';
import { isKeyCode, type InputSample, type KeyCode, type PointerSample } from '../game/types';

/** The DOM's input turned into plain samples, drained once a frame (lifted from Planet Golf). */
export interface InputAdapter {
  /** Moves every sample since the last drain into `out`, in arrival order. */
  drain(out: InputSample[]): void;
  /** Appends one sample as if it had arrived: the test hook's way in. */
  push(sample: InputSample): void;
  destroy(): void;
}

/** WheelEvent.deltaMode values. */
const DOM_DELTA_LINE = 1;
const DOM_DELTA_PAGE = 2;

/** The Cmd key (macOS) or the Windows key, by code; older browsers call it OS. */
const META_CODES: ReadonlySet<string> = new Set(['MetaLeft', 'MetaRight', 'OSLeft', 'OSRight']);

/** Elements that take typing themselves (the Tuning panel's sliders), so their keys stay theirs. */
const TEXT_TAGS: ReadonlySet<string> = new Set(['INPUT', 'SELECT', 'TEXTAREA']);

/** The fields the key filter reads from an event target, which may be any node or the window. */
interface TargetLike {
  readonly tagName?: unknown;
  readonly isContentEditable?: unknown;
}

/**
 * The only code that touches DOM input. It reaches no global except through `surface` and `win`
 * and does nothing at module load, so a unit test drives it in Node with EventTargets.
 *
 * Keys are heard on `win` and read by `KeyboardEvent.code`; only the codes the game reads are
 * sampled and prevented. A key on a field, or Space on a button, is the page's. A key
 * whose default something before us prevented (the Tuning panel's Escape) is left alone. A key
 * held down when focus moves to a field still has its release sampled, so nothing stays held.
 * The wheel over `surface` zooms. Losing focus, hiding the page or pressing the Cmd or Windows
 * key (whose key ups the browser may never send) releases every key.
 *
 * Pointers on `surface` (the stage: the play area) become pointer samples in CSS px from its top
 * left, for the point scheme. A press captures its pointer, so its moves and its end come here
 * wherever the finger goes. The HUD's buttons sit over the stage in #hud, so their own pointers
 * never reach it. A mouse moving with no button down is sampled too (the mouse aims as it moves),
 * and one leaving the stage is a `leave`.
 */
export function attachInput(surface: HTMLElement, win: Window): InputAdapter {
  const doc = win.document;
  const wheelLinePx = FEEL.camera.wheelLinePx;
  const queue: InputSample[] = [];
  /** The keys whose press went to the game and whose release has not. */
  const held = new Set<KeyCode>();

  const release = (): void => {
    held.clear();
    queue.push({ kind: 'blur' });
  };

  const sample = (phase: 'down' | 'up', code: KeyCode, repeat: boolean): void => {
    queue.push({ kind: 'key', phase, code, repeat });
  };

  const onKey = (phase: 'down' | 'up', e: KeyboardEvent): void => {
    if (e.isComposing) return;
    if (phase === 'down' && META_CODES.has(e.code)) {
      release();
      return;
    }
    if (phase === 'down' && (e.ctrlKey || e.metaKey || e.altKey)) return;
    if (!isKeyCode(e.code)) return;
    const code = e.code;
    const target = e.target as TargetLike | null;
    const tag = typeof target?.tagName === 'string' ? target.tagName.toUpperCase() : '';
    const theirs =
      e.defaultPrevented ||
      TEXT_TAGS.has(tag) ||
      target?.isContentEditable === true ||
      (tag === 'BUTTON' && code === 'Space');
    if (theirs) {
      if (phase === 'up' && held.delete(code)) sample('up', code, false);
      return;
    }
    e.preventDefault();
    if (phase === 'down') held.add(code);
    else held.delete(code);
    sample(phase, code, e.repeat);
  };
  const onKeyDown = (e: KeyboardEvent): void => onKey('down', e);
  const onKeyUp = (e: KeyboardEvent): void => onKey('up', e);

  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const scale =
      e.deltaMode === DOM_DELTA_LINE
        ? wheelLinePx
        : e.deltaMode === DOM_DELTA_PAGE
          ? surface.getBoundingClientRect().height
          : 1;
    queue.push({ kind: 'wheel', deltaY: e.deltaY * scale });
  };

  const pointer = (phase: PointerSample['phase'], e: PointerEvent, button = -1): void => {
    const r = surface.getBoundingClientRect();
    queue.push({
      kind: 'pointer',
      phase,
      id: e.pointerId,
      device: e.pointerType === 'mouse' ? 'mouse' : 'touch',
      x: e.clientX - r.left,
      y: e.clientY - r.top,
      button,
    });
  };
  /** Pointers pressed on the stage and not yet ended. */
  const pressed = new Set<number>();
  const onPointerDown = (e: PointerEvent): void => {
    e.preventDefault();
    // A focused control (a Tuning slider) would take the next key: the play area takes focus away.
    const active = doc.activeElement as { blur?: () => void } | null;
    if (active !== null && active !== doc.body) active.blur?.();
    try {
      surface.setPointerCapture(e.pointerId);
    } catch {
      // A pointer already gone cannot be captured: its end still comes to the stage.
    }
    pressed.add(e.pointerId);
    pointer('down', e, e.button);
  };
  const onPointerMove = (e: PointerEvent): void => {
    if (pressed.has(e.pointerId) || e.pointerType === 'mouse') pointer('move', e);
  };
  const end = (phase: 'up' | 'cancel', e: PointerEvent): void => {
    if (!pressed.delete(e.pointerId)) return;
    pointer(phase, e);
  };
  const onPointerUp = (e: PointerEvent): void => end('up', e);
  const onPointerCancel = (e: PointerEvent): void => end('cancel', e);
  const onLostCapture = (e: PointerEvent): void => end('cancel', e);
  const onPointerLeave = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && !pressed.has(e.pointerId)) pointer('leave', e);
  };
  const onContextMenu = (e: Event): void => e.preventDefault();

  const onBlur = (): void => {
    pressed.clear();
    release();
  };
  const onVisibility = (): void => {
    if (doc.visibilityState === 'hidden') release();
  };

  win.addEventListener('keydown', onKeyDown);
  win.addEventListener('keyup', onKeyUp);
  win.addEventListener('blur', onBlur);
  doc.addEventListener('visibilitychange', onVisibility);
  surface.addEventListener('wheel', onWheel, { passive: false });
  surface.addEventListener('pointerdown', onPointerDown);
  surface.addEventListener('pointermove', onPointerMove);
  surface.addEventListener('pointerup', onPointerUp);
  surface.addEventListener('pointercancel', onPointerCancel);
  surface.addEventListener('lostpointercapture', onLostCapture);
  surface.addEventListener('pointerleave', onPointerLeave);
  surface.addEventListener('contextmenu', onContextMenu);

  return {
    drain(out: InputSample[]): void {
      for (const s of queue) out.push(s);
      queue.length = 0;
    },
    push(s: InputSample): void {
      queue.push(s);
    },
    destroy(): void {
      win.removeEventListener('keydown', onKeyDown);
      win.removeEventListener('keyup', onKeyUp);
      win.removeEventListener('blur', onBlur);
      doc.removeEventListener('visibilitychange', onVisibility);
      surface.removeEventListener('wheel', onWheel);
      surface.removeEventListener('pointerdown', onPointerDown);
      surface.removeEventListener('pointermove', onPointerMove);
      surface.removeEventListener('pointerup', onPointerUp);
      surface.removeEventListener('pointercancel', onPointerCancel);
      surface.removeEventListener('lostpointercapture', onLostCapture);
      surface.removeEventListener('pointerleave', onPointerLeave);
      surface.removeEventListener('contextmenu', onContextMenu);
      pressed.clear();
      queue.length = 0;
      held.clear();
    },
  };
}
