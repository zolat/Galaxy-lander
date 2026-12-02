import { effect, signal, type Signal } from '@preact/signals';
import { render } from 'preact';
import { HUD_KEYS, type HudModel } from '../game/hudModel';
import type { HudActions } from './actions';
import { DESCENT_CSS, DescentPanel } from './components/DescentPanel';
import { DEV_PANEL_CSS, DevPanel } from './components/DevPanel';
import { FUEL_CSS, FuelBar } from './components/FuelBar';
import { STATUS_CSS, StatusChip } from './components/StatusChip';
import { TOUCH_CSS, TouchKeys } from './components/TouchKeys';
import { Toast } from './components/Toast';
import { createSignals, type Signals } from './hudSignals';
import { t } from './strings';
import type { StringKey } from './strings';
import { HUD_CSS } from './styles';

/** Handle on the DOM HUD layer that sits above the canvas. */
export interface Hud {
  /** The safe-area padded element the HUD lives in (#hud in index.html). */
  readonly root: HTMLElement;
  /** One signal per HudModel field. The app pushes game.hud into them once a frame. */
  readonly hud: Signals<HudModel>;
  /** The app sets it from game.devVersion, so the Tuning panel knows to read again. */
  readonly devVersion: Signal<number>;
  /** Whether the Tuning panel is open. */
  readonly devOpen: Signal<boolean>;
  /**
   * Whether the on-screen touch keys show: the app sets it from a coarse primary pointer at boot,
   * and on the first touch it sees.
   */
  readonly touch: Signal<boolean>;
  /** Unmounts the tree, stops the effects, removes the stylesheet and the attributes it set. */
  destroy(): void;
}

/** The attributes the root effect writes on #hud, for CSS and for the end-to-end tests. */
const ROOT_ATTRIBUTES = [
  'data-state',
  'data-fuel',
  'data-throttle',
  'data-touch',
  'data-scheme',
] as const;

/** The hint for how the player is flying: the touch scheme, or the keys with or without the mouse. */
function hintKey(touch: boolean, hud: Signals<HudModel>): StringKey {
  if (touch) return hud.touchScheme.value === 'point' ? 'hint.point' : 'hint.touch';
  return hud.pointMouse.value ? 'hint.keysMouse' : 'hint.keys';
}

function HudRoot({
  hud,
  actions,
  devVersion,
  devOpen,
  touch,
}: {
  readonly hud: Signals<HudModel>;
  readonly actions: HudActions;
  readonly devVersion: Signal<number>;
  readonly devOpen: Signal<boolean>;
  readonly touch: Signal<boolean>;
}) {
  return (
    <>
      <div class="hud-top">
        <StatusChip hud={hud} />
      </div>
      <Toast hud={hud} />
      <div class="hud-bottom">
        {hud.hintOn.value ? <p class="hud-hint">{t(hintKey(touch.value, hud))}</p> : null}
        <DescentPanel hud={hud} />
        <FuelBar hud={hud} />
      </div>
      <DevPanel actions={actions} devVersion={devVersion} open={devOpen} />
      <TouchKeys actions={actions} shown={touch} devOpen={devOpen} hud={hud} />
    </>
  );
}

/**
 * Renders the HUD into `root` (#hud) and injects its stylesheet into the document head. The
 * stylesheet goes in the head, not in `root`, because Preact owns every child of `root`.
 * `initial` is the HUD model as the game derived it before the first frame: its values seed the
 * signals, and the app pushes each frame's values with pushSignals.
 */
export function mountHud(
  root: HTMLElement,
  actions: HudActions,
  initial: HudModel,
  touchAtStart: boolean,
): Hud {
  const doc = root.ownerDocument;
  const style = doc.createElement('style');
  style.textContent = HUD_CSS + STATUS_CSS + FUEL_CSS + DESCENT_CSS + DEV_PANEL_CSS + TOUCH_CSS;
  doc.head.append(style);

  const hud = createSignals(initial, HUD_KEYS);
  const devVersion = signal(0);
  const devOpen = signal(false);
  const touch = signal(touchAtStart);

  const disposeAttributes = effect(() => {
    root.setAttribute('data-state', hud.state.value);
    root.setAttribute('data-fuel', String(Math.round(hud.fuelPct.value)));
    root.setAttribute('data-throttle', String(hud.throttle.value));
    root.setAttribute('data-touch', String(touch.value));
    root.setAttribute('data-scheme', hud.touchScheme.value);
  });

  render(
    <HudRoot hud={hud} actions={actions} devVersion={devVersion} devOpen={devOpen} touch={touch} />,
    root,
  );

  let mounted = true;
  return {
    root,
    hud,
    devVersion,
    devOpen,
    touch,
    destroy(): void {
      if (!mounted) return;
      mounted = false;
      render(null, root);
      disposeAttributes();
      for (const name of ROOT_ATTRIBUTES) root.removeAttribute(name);
      style.remove();
    },
  };
}
