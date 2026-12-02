import { FEEL } from '../core/feel';
import { isKeyCode, type InputSample, type KeyCode } from '../game/types';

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

  const onBlur = (): void => release();
  const onVisibility = (): void => {
    if (doc.visibilityState === 'hidden') release();
  };

  win.addEventListener('keydown', onKeyDown);
  win.addEventListener('keyup', onKeyUp);
  win.addEventListener('blur', onBlur);
  doc.addEventListener('visibilitychange', onVisibility);
  surface.addEventListener('wheel', onWheel, { passive: false });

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
      queue.length = 0;
      held.clear();
    },
  };
}
