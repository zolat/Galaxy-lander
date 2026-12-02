import { effect, signal, type Signal } from '@preact/signals';
import { render } from 'preact';
import { HUD_KEYS, type HudModel } from '../game/hudModel';
import type { HudActions } from './actions';
import { DESCENT_CSS, DescentPanel } from './components/DescentPanel';
import { DEV_PANEL_CSS, DevPanel } from './components/DevPanel';
import { FUEL_CSS, FuelBar } from './components/FuelBar';
import { STATUS_CSS, StatusChip } from './components/StatusChip';
import { Toast } from './components/Toast';
import { createSignals, type Signals } from './hudSignals';
import { t } from './strings';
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
  /** Unmounts the tree, stops the effects, removes the stylesheet and the attributes it set. */
  destroy(): void;
}

/** The attributes the root effect writes on #hud, for CSS and for the end-to-end tests. */
const ROOT_ATTRIBUTES = ['data-state', 'data-fuel', 'data-throttle'] as const;

function HudRoot({
  hud,
  actions,
  devVersion,
  devOpen,
}: {
  readonly hud: Signals<HudModel>;
  readonly actions: HudActions;
  readonly devVersion: Signal<number>;
  readonly devOpen: Signal<boolean>;
}) {
  return (
    <>
      <div class="hud-top">
        <StatusChip hud={hud} />
      </div>
      <Toast hud={hud} />
      <div class="hud-bottom">
        {hud.hintOn.value ? <p class="hud-hint">{t('hint.keys')}</p> : null}
        <DescentPanel hud={hud} />
        <FuelBar hud={hud} />
      </div>
      <DevPanel actions={actions} devVersion={devVersion} open={devOpen} />
    </>
  );
}

/**
 * Renders the HUD into `root` (#hud) and injects its stylesheet into the document head. The
 * stylesheet goes in the head, not in `root`, because Preact owns every child of `root`.
 * `initial` is the HUD model as the game derived it before the first frame: its values seed the
 * signals, and the app pushes each frame's values with pushSignals.
 */
export function mountHud(root: HTMLElement, actions: HudActions, initial: HudModel): Hud {
  const doc = root.ownerDocument;
  const style = doc.createElement('style');
  style.textContent = HUD_CSS + STATUS_CSS + FUEL_CSS + DESCENT_CSS + DEV_PANEL_CSS;
  doc.head.append(style);

  const hud = createSignals(initial, HUD_KEYS);
  const devVersion = signal(0);
  const devOpen = signal(false);

  const disposeAttributes = effect(() => {
    root.setAttribute('data-state', hud.state.value);
    root.setAttribute('data-fuel', String(Math.round(hud.fuelPct.value)));
    root.setAttribute('data-throttle', String(hud.throttle.value));
  });

  render(<HudRoot hud={hud} actions={actions} devVersion={devVersion} devOpen={devOpen} />, root);

  let mounted = true;
  return {
    root,
    hud,
    devVersion,
    devOpen,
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
