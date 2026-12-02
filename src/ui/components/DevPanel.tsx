import type { Signal } from '@preact/signals';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import type { Command, KnobDef } from '../../game/types';
import type { HudActions } from '../actions';
import { KNOB_STRINGS } from '../format';
import { t } from '../strings';

/**
 * The Tuning panel (docs/07, Step 1; lifted from Planet Golf's dev panel and cut down): a side
 * sheet with one slider per dev multiplier (gravity, thrust, turn rate, fuel, the landing limits,
 * the coast line's length) and the camera's zoom, and Reset. It never pauses the world. What it
 * shows comes from actions.devSnapshot(), read again when it opens and whenever the game's
 * devVersion moves; what it changes leaves as a command, so the panel holds no game state of its
 * own, only whether it is open.
 *
 * Backquote opens and closes it from anywhere but a text field, and Escape closes it while focus
 * is inside. Closing it, or letting go of a slider dragged by a pointer, leaves focus on the body,
 * so the next key reaches the game.
 */

/** A mouse press would leave focus on the button, and a focused button takes the next Space. */
function keepFocus(e: PointerEvent): void {
  e.preventDefault();
}

function blurFocus(doc: Document): void {
  const active = doc.activeElement;
  if (active instanceof HTMLElement && active !== doc.body) active.blur();
}

/** A number as a slider reads: to three significant figures. */
function shown(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(3)));
}

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.tagName === 'TEXTAREA';
}

function Knob({
  def,
  value,
  send,
}: {
  readonly def: KnobDef;
  readonly value: number;
  readonly send: (cmd: Command) => void;
}) {
  return (
    <label class="dev-knob">
      <span class="dev-knob-head">
        <span>{t(KNOB_STRINGS[def.id])}</span>
        <output>{shown(value)}</output>
      </span>
      <input
        type="range"
        min={def.min}
        max={def.max}
        step={def.step}
        value={value}
        data-knob={def.id}
        // A slider let go of by a pointer gives focus back to the game, so the arrow keys fly the
        // lander and do not move the slider. One reached by Tab keeps focus for its arrows.
        onPointerUp={(e) => e.currentTarget.blur()}
        onPointerCancel={(e) => e.currentTarget.blur()}
        onInput={(e) => {
          const v = Number(e.currentTarget.value);
          if (!Number.isFinite(v)) return;
          if (def.id === 'zoom') send({ kind: 'setZoom', value: v });
          else send({ kind: 'setDev', key: def.id, value: v });
        }}
      />
    </label>
  );
}

export function DevPanel({
  actions,
  devVersion,
  open,
}: {
  readonly actions: HudActions;
  readonly devVersion: Signal<number>;
  readonly open: Signal<boolean>;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  const isOpen = open.value;
  const version = devVersion.value;

  const close = (): void => {
    open.value = false;
    const doc = sheet.current?.ownerDocument;
    if (doc) blurFocus(doc);
  };

  useEffect(() => {
    const win = window;
    const doc = win.document;
    const onKey = (e: KeyboardEvent): void => {
      if (e.code !== 'Backquote' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (typing(e.target)) return;
      e.preventDefault();
      if (open.value) {
        open.value = false;
        blurFocus(doc);
      } else {
        open.value = true;
      }
    };
    win.addEventListener('keydown', onKey);
    return () => win.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    if (isOpen) sheet.current?.focus();
  }, [isOpen]);

  const snap = useMemo(() => (isOpen ? actions.devSnapshot() : null), [isOpen, version, actions]);
  if (!isOpen || snap === null) return null;

  return (
    <div
      ref={sheet}
      class="dev-sheet"
      data-interactive=""
      role="dialog"
      aria-label={t('dev.title')}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        close();
      }}
    >
      <h2 class="dev-title">{t('dev.title')}</h2>
      <fieldset class="dev-choice">
        <legend>{t('dev.scheme')}</legend>
        {(
          [
            ['point', 'dev.schemePoint'],
            ['buttons', 'dev.schemeButtons'],
          ] as const
        ).map(([id, label]) => (
          <label key={id} class="dev-radio">
            <input
              type="radio"
              name="dev-scheme"
              value={id}
              data-setting={`scheme-${id}`}
              checked={snap.settings.touchScheme === id}
              onChange={(e) => {
                // Focus back to the game, or the arrow keys would pick the other scheme.
                e.currentTarget.blur();
                actions.send({ kind: 'setSettings', patch: { touchScheme: id } });
              }}
            />
            <span>{t(label)}</span>
          </label>
        ))}
      </fieldset>
      <label class="dev-radio">
        <input
          type="checkbox"
          data-setting="point-mouse"
          checked={snap.settings.pointMouse}
          onChange={(e) => {
            const on = e.currentTarget.checked;
            e.currentTarget.blur();
            actions.send({ kind: 'setSettings', patch: { pointMouse: on } });
          }}
        />
        <span>{t('dev.pointMouse')}</span>
      </label>
      <div class="dev-knobs">
        {snap.knobs.map((def) => (
          <Knob key={def.id} def={def} value={snap.values[def.id]} send={actions.send} />
        ))}
      </div>
      <div class="dev-buttons">
        <button
          type="button"
          class="dev-button"
          data-dev="reset"
          onPointerDown={keepFocus}
          onClick={() => actions.send({ kind: 'resetTuning' })}
        >
          {t('dev.reset')}
        </button>
        <button
          type="button"
          class="dev-button"
          data-dev="close"
          onPointerDown={keepFocus}
          onClick={close}
        >
          {t('dev.close')}
        </button>
      </div>
    </div>
  );
}

export const DEV_PANEL_CSS = `
.dev-sheet {
  position: fixed;
  top: 0;
  bottom: 0;
  right: 0;
  z-index: 5;
  width: min(100%, 320px);
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: calc(12px + env(safe-area-inset-top)) calc(16px + env(safe-area-inset-right))
    calc(18px + env(safe-area-inset-bottom)) 16px;
  overflow-y: auto;
  touch-action: pan-y;
  overscroll-behavior: contain;
  background: rgb(16, 9, 32);
  border-left: 1.5px solid var(--line);
  font-size: 11px;
}
.dev-sheet:focus { outline: none; }
@media (max-width: 599.98px) {
  .dev-sheet { width: 100%; border-left: 0; }
}
.dev-title {
  display: flex;
  align-items: center;
  min-height: var(--min-target);
  font-family: var(--font-display);
  font-weight: 400;
  font-size: 22px;
  line-height: 1.1;
}
.dev-knobs { display: flex; flex-direction: column; gap: 6px; }
.dev-choice { display: flex; flex-wrap: wrap; gap: 0 14px; margin: 0; padding: 0; border: 0; }
.dev-choice legend { width: 100%; padding: 0; margin-bottom: 2px; color: var(--fuel); font-size: 10px; font-weight: 600; letter-spacing: 0.14em; text-transform: uppercase; }
.dev-radio { display: inline-flex; align-items: center; gap: 8px; min-height: var(--min-target); cursor: pointer; color: var(--dim); }
#hud .dev-sheet input[type='radio'], #hud .dev-sheet input[type='checkbox'] { width: 20px; height: 20px; margin: 0; accent-color: var(--fuel); }
.dev-knob { display: flex; flex-direction: column; gap: 4px; }
.dev-knob-head { display: flex; justify-content: space-between; gap: 8px; color: var(--dim); }
.dev-knob-head output { color: var(--ink); font-variant-numeric: tabular-nums; }
#hud .dev-sheet input[type='range'] {
  width: 100%;
  min-height: 32px;
  margin: 0;
  accent-color: var(--fuel);
}
#hud .dev-sheet input:focus-visible { outline: 2px solid var(--fuel); outline-offset: 2px; }
.dev-buttons { display: flex; flex-wrap: wrap; gap: 8px; }
#hud .dev-button {
  flex: 1 1 auto;
  padding: 0 14px;
  border: 1.5px solid var(--line);
  border-radius: 12px;
  background: var(--panel);
  font-size: 11px;
  letter-spacing: 0.08em;
}
@media (hover: hover) {
  #hud .dev-button:hover { border-color: var(--ink); }
}
`;
