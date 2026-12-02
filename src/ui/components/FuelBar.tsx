import { effect } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { HudModel } from '../../game/hudModel';
import type { Signals } from '../hudSignals';
import { t } from '../strings';

/** The bar's widest. */
const BAR_MAX_PX = 320;

/**
 * The tank left (docs/05, Fuel): a bar scaled by fuelPct, labelled FUEL, FUEL LOW in amber or
 * FUEL EMPTY in coral, so the word changes with the colour. The fill moves every tick of a burn,
 * so a signals effect writes its transform straight to style, with no re-render.
 */
export function FuelBar({ hud }: { readonly hud: Signals<HudModel> }) {
  const fill = useRef<HTMLSpanElement>(null);
  useEffect(
    () =>
      effect(() => {
        const el = fill.current;
        if (el === null) return;
        const pct = hud.fuelPct.value;
        const f = Number.isFinite(pct) ? Math.min(1, Math.max(0, pct / 100)) : 0;
        el.style.transform = `scaleX(${f})`;
      }),
    [hud],
  );
  const empty = hud.fuelEmpty.value;
  const low = hud.fuelLow.value;
  const cls = empty ? 'hud-fuel is-empty' : low ? 'hud-fuel is-low' : 'hud-fuel';
  return (
    <div class={cls} data-fuel={Math.round(hud.fuelPct.value)}>
      <span class="hud-fuel-label">
        {empty ? t('fuel.empty') : low ? t('fuel.low') : t('fuel.label')}
      </span>
      <span class="hud-fuel-track">
        <span ref={fill} class="hud-fuel-fill" />
      </span>
    </div>
  );
}

export const FUEL_CSS = `
.hud-fuel {
  display: flex;
  align-items: center;
  gap: 8px;
  width: min(100%, ${BAR_MAX_PX}px);
}
.hud-fuel-label {
  flex: 0 0 auto;
  min-width: 7.5em;
  font-size: 9px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: 0.2em;
  color: var(--dim);
  text-shadow: 1px 1px 0 var(--space);
}
.hud-fuel-track {
  flex: 1 1 auto;
  height: 9px;
  border: 1.5px solid var(--line);
  border-radius: 4px;
  background: rgba(24, 14, 46, 0.7);
  overflow: hidden;
}
.hud-fuel-fill {
  display: block;
  height: 100%;
  background: repeating-linear-gradient(90deg, var(--fuel) 0 9px, #e9a92a 9px 11px);
  transform-origin: left;
}
@media (max-height: 519.98px) {
  .hud-fuel { width: min(30vw, 220px); padding-bottom: 6px; }
  .hud-fuel-label { min-width: 0; }
}
.hud-fuel.is-low .hud-fuel-label { color: var(--fuel); }
.hud-fuel.is-empty .hud-fuel-label { color: var(--flag); }
`;
