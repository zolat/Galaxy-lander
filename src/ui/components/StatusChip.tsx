import type { HudModel } from '../../game/hudModel';
import { CHIP_KEYS, SURFACE_STRINGS } from '../format';
import type { Signals } from '../hudSignals';
import { t } from '../strings';

/**
 * The status chip (docs/05, What the screen tells you): LANDED with the surface, or SUBORBITAL,
 * IN ORBIT or ESCAPING with the body the flight state is read against. It only draws.
 */
export function StatusChip({ hud }: { readonly hud: Signals<HudModel> }) {
  const chip = hud.chip.value;
  const key = CHIP_KEYS[chip];
  if (key === null) return null;
  const text = t(key, {
    surface: t(SURFACE_STRINGS[hud.chipSurface.value]),
    body: hud.chipBody.value,
  });
  const cls = chip === 'landed' ? 'hud-status is-good' : 'hud-status';
  return (
    <p class={cls} data-status={chip}>
      {text}
    </p>
  );
}

export const STATUS_CSS = `
#hud .hud-status {
  max-width: calc(100vw - 32px);
  padding: 3px 10px;
  border: 1.5px solid var(--line);
  border-radius: 99px;
  background: var(--panel);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.14em;
  line-height: 1.5;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#hud .hud-status.is-good { border-color: var(--turf); color: var(--turf); }
`;
