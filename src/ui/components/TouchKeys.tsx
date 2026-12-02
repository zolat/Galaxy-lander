import type { Signal } from '@preact/signals';
import { useEffect, useMemo } from 'preact/hooks';
import { createTouchKeyState } from '../../game/input/touchKeys';
import type { TouchKey } from '../../game/input/touchKeys';
import type { HudModel } from '../../game/hudModel';
import type { HudActions } from '../actions';
import type { Signals } from '../hudSignals';
import { t } from '../strings';
import { BIG_PX, EDGE_PX, GAP_PX, KEY_PX, SMALL_PX } from '../touchLayout';
import type { StringKey } from '../strings';

/**
 * The stopgap on-screen keys (docs/05, By touch: stopgap touch keys, step 1), shown on a coarse
 * pointer or once a touch is seen. Two turn buttons at the bottom left, a large throttle button
 * and a half throttle button at the bottom right, respawn and Tuning at the top right. A flying
 * button is the keys it stands for: a press pushes their downs through the input adapter, and a
 * release, a cancel or a finger sliding off pushes their ups (game/input/touchKeys.ts). Each
 * button holds its own pointer by capture, so two thumbs work at once.
 *
 * OPEN: a stopgap so step 1 can be flown on a phone. Step 2 replaces it with the two touch
 * schemes behind the controller interface.
 */

/** px a finger may stray past a button's edge before it counts as slid off. */
const SLIP_PX = 12;

interface KeyDef {
  readonly key: TouchKey;
  readonly label: StringKey;
  readonly glyph: StringKey;
}

const FLY_KEYS: readonly KeyDef[] = [
  { key: 'left', label: 'touch.left', glyph: 'touch.leftGlyph' },
  { key: 'right', label: 'touch.right', glyph: 'touch.rightGlyph' },
  { key: 'half', label: 'touch.half', glyph: 'touch.halfGlyph' },
  { key: 'throttle', label: 'touch.throttle', glyph: 'touch.throttleGlyph' },
];

function quiet(e: Event): void {
  e.preventDefault();
}

export function TouchKeys({
  actions,
  shown,
  devOpen,
  hud,
}: {
  readonly actions: HudActions;
  readonly shown: Signal<boolean>;
  readonly devOpen: Signal<boolean>;
  readonly hud: Signals<HudModel>;
}) {
  const state = useMemo(() => createTouchKeyState(), []);
  const push = (samples: ReturnType<typeof state.release>): void => {
    for (const s of samples) actions.key(s);
  };

  // Hidden or unmounted with a thumb down: let go, so nothing stays held.
  useEffect(() => () => push(state.releaseAll()), [state]);

  // With the point scheme the play area is the control: only respawn and Tuning show.
  const buttons = hud.touchScheme.value === 'buttons';
  useEffect(() => {
    if (!buttons) push(state.releaseAll());
  }, [buttons, state]);

  if (!shown.value) return null;

  const fly = (def: KeyDef) => (
    <button
      key={def.key}
      type="button"
      class={`touch-key touch-${def.key}`}
      data-touch-key={def.key}
      aria-label={t(def.label)}
      onPointerDown={(e) => {
        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // A pointer that has already gone cannot be captured: its up still comes to us.
        }
        e.currentTarget.classList.add('is-down');
        push(state.press(e.pointerId, def.key));
      }}
      onPointerMove={(e) => {
        if (state.held(e.pointerId) !== def.key) return;
        const r = e.currentTarget.getBoundingClientRect();
        const off =
          e.clientX < r.left - SLIP_PX ||
          e.clientX > r.right + SLIP_PX ||
          e.clientY < r.top - SLIP_PX ||
          e.clientY > r.bottom + SLIP_PX;
        if (!off) return;
        push(state.release(e.pointerId));
        e.currentTarget.classList.remove('is-down');
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      }}
      onPointerUp={(e) => {
        push(state.release(e.pointerId));
        e.currentTarget.classList.remove('is-down');
      }}
      onPointerCancel={(e) => {
        push(state.release(e.pointerId));
        e.currentTarget.classList.remove('is-down');
      }}
      onLostPointerCapture={(e) => {
        push(state.release(e.pointerId));
        e.currentTarget.classList.remove('is-down');
      }}
      onContextMenu={quiet}
    >
      {t(def.glyph)}
    </button>
  );

  return (
    <div class="touch-keys">
      {buttons ? FLY_KEYS.map(fly) : null}
      <button
        type="button"
        class="touch-key touch-small touch-respawn"
        data-touch-key="respawn"
        aria-label={t('touch.respawn')}
        onPointerDown={quiet}
        onClick={() => actions.send({ kind: 'respawn' })}
        onContextMenu={quiet}
      >
        {t('touch.respawnGlyph')}
      </button>
      <button
        type="button"
        class="touch-key touch-small touch-tuning"
        data-touch-key="tuning"
        aria-label={t('touch.tuning')}
        aria-pressed={devOpen.value ? 'true' : 'false'}
        onPointerDown={quiet}
        onClick={() => {
          devOpen.value = !devOpen.value;
        }}
        onContextMenu={quiet}
      >
        {t('touch.tuningGlyph')}
      </button>
    </div>
  );
}

export const TOUCH_CSS = `
#hud .touch-key {
  position: fixed;
  z-index: 6;
  display: grid;
  place-items: center;
  width: ${KEY_PX}px;
  height: ${KEY_PX}px;
  border: 2px solid var(--line);
  border-radius: 18px;
  background: rgba(24, 14, 46, 0.72);
  color: var(--ink);
  font-family: var(--font-display);
  font-size: 24px;
  line-height: 1;
  touch-action: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
  -webkit-tap-highlight-color: transparent;
}
#hud .touch-key.is-down { background: rgba(247, 237, 220, 0.28); border-color: var(--ink); }
#hud .touch-left {
  left: calc(env(safe-area-inset-left, 0px) + ${EDGE_PX}px);
  bottom: calc(env(safe-area-inset-bottom, 0px) + ${EDGE_PX}px);
}
#hud .touch-right {
  left: calc(env(safe-area-inset-left, 0px) + ${EDGE_PX + KEY_PX + GAP_PX}px);
  bottom: calc(env(safe-area-inset-bottom, 0px) + ${EDGE_PX}px);
}
#hud .touch-throttle {
  right: calc(env(safe-area-inset-right, 0px) + ${EDGE_PX}px);
  bottom: calc(env(safe-area-inset-bottom, 0px) + ${EDGE_PX}px);
  width: ${BIG_PX}px;
  height: ${BIG_PX}px;
  border-radius: 24px;
  border-color: var(--fuel);
  color: var(--fuel);
  font-size: 32px;
}
#hud .touch-half {
  right: calc(env(safe-area-inset-right, 0px) + ${EDGE_PX + BIG_PX + GAP_PX}px);
  bottom: calc(env(safe-area-inset-bottom, 0px) + ${EDGE_PX}px);
  width: ${SMALL_PX}px;
  height: ${SMALL_PX}px;
  border-color: var(--fuel);
  color: var(--fuel);
  font-size: 18px;
}
#hud .touch-small {
  top: calc(env(safe-area-inset-top, 0px) + 8px);
  width: ${SMALL_PX}px;
  height: ${SMALL_PX}px;
  font-size: 22px;
}
#hud .touch-tuning { right: calc(env(safe-area-inset-right, 0px) + ${EDGE_PX}px); }
#hud .touch-respawn { right: calc(env(safe-area-inset-right, 0px) + ${EDGE_PX + SMALL_PX + GAP_PX}px); }
#hud .touch-tuning[aria-pressed='true'] { background: var(--ink); color: var(--space); }

/* With the keys on screen the readouts move to the top, under the chip, so both thumbs stay clear
   of them, and the chip keeps clear of the top right buttons. */
#hud[data-touch='true'] .hud-status { max-width: calc(100vw - ${2 * EDGE_PX + 2 * SMALL_PX + GAP_PX + 16}px); }
#hud[data-touch='true'] .hud-top { min-height: ${SMALL_PX + 8}px; padding-top: 14px; }
#hud[data-touch='true'] .hud-bottom { order: 1; margin-top: 4px; padding-bottom: 0; }
#hud[data-touch='true'] .hud-toast-host { top: 30%; }
@media (max-height: 519.98px) {
  /* On a phone on its side: the readouts share the top row, between the chip and the buttons. */
  #hud[data-touch='true'] .hud-status { max-width: 168px; }
  #hud[data-touch='true'] .hud-bottom {
    position: fixed;
    top: calc(env(safe-area-inset-top, 0px) + 8px);
    left: calc(env(safe-area-inset-left, 0px) + 196px);
    right: calc(env(safe-area-inset-right, 0px) + ${2 * EDGE_PX + 2 * SMALL_PX + GAP_PX}px);
    margin: 0;
    justify-content: center;
    align-items: flex-start;
  }
  #hud[data-touch='true'] .hud-toast-host { top: 26%; }
}
`;
