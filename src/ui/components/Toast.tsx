import type { HudModel } from '../../game/hudModel';
import { goodToast, speed, TOAST_KEYS, whole } from '../format';
import type { Signals } from '../hudSignals';
import { t } from '../strings';

/**
 * The toast (docs/05, A hop from the player's side): a landing's grade in mint, or a wreck's
 * reason with its numbers in coral, for example TOO FAST: 41 INTO THE GROUND, LIMIT 28. The
 * message is keyed by its serial, so a repeat is a new element and its entrance runs again. The
 * host stays mounted as the live region, so a screen reader hears each new message.
 */
export function Toast({ hud }: { readonly hud: Signals<HudModel> }) {
  const id = hud.toast.value;
  const key = TOAST_KEYS[id];
  const serial = hud.toastSerial.value;
  const value = hud.toastValue.value;
  const limit = hud.toastLimit.value;
  // Speeds keep a decimal under 10 so a near miss reads as one; angles are whole degrees.
  const angle = id === 'tilted' || id === 'steep' || id === 'spinning';
  const v = angle ? whole(value) : speed(value);
  const lim = angle ? whole(limit) : speed(limit);
  return (
    <div class="hud-toast-host" role="status" aria-live="polite">
      {key !== null && (
        <p
          key={serial}
          class={goodToast(id) ? 'hud-toast is-good' : 'hud-toast'}
          data-toast={id}
          data-serial={serial}
        >
          {t(key, { v, limit: lim })}
        </p>
      )}
    </div>
  );
}
