import type { HudModel } from '../../game/hudModel';
import { speed, whole } from '../format';
import type { Signals } from '../hudSignals';
import { t } from '../strings';
import type { StringKey } from '../strings';

/** One readout: its label, its value, and its limit when it has one. */
function Cell({
  name,
  label,
  value,
  limit,
  ok,
}: {
  readonly name: string;
  readonly label: StringKey;
  readonly value: string;
  readonly limit: string | null;
  readonly ok: boolean;
}) {
  const judged = limit !== null;
  const cls = judged ? (ok ? 'hud-cell is-ok' : 'hud-cell is-over') : 'hud-cell';
  return (
    <div class={cls} data-cell={name} data-ok={judged ? String(ok) : undefined}>
      <span class="hud-cell-label">{t(label)}</span>
      <span class="hud-cell-value">{value}</span>
      {judged ? (
        <span class="hud-cell-limit">
          {t('descent.limit', { n: limit })} {ok ? t('descent.ok') : t('descent.over')}
        </span>
      ) : null}
    </div>
  );
}

/**
 * The descent panel (docs/05, What the screen tells you): height above the ground under the
 * lander, speed into it, speed along it and tilt, each but the height mint inside its limit for
 * the surface below and coral outside it, with OK or OVER so the colour is never alone. It shows
 * only within FEEL.hud.descentHeight of ground; when hidden it keeps its place, so the bottom of
 * the screen does not jump.
 */
export function DescentPanel({ hud }: { readonly hud: Signals<HudModel> }) {
  const on = hud.descentOn.value;
  return (
    <div
      class={on ? 'hud-descent' : 'hud-descent is-off'}
      aria-label={t('descent.label')}
      aria-hidden={on ? undefined : 'true'}
    >
      <Cell
        name="height"
        label="descent.height"
        value={whole(hud.height.value)}
        limit={null}
        ok={true}
      />
      <Cell
        name="vn"
        label="descent.vn"
        value={speed(hud.vn.value)}
        limit={speed(hud.limitVn.value)}
        ok={hud.vnOk.value}
      />
      <Cell
        name="vt"
        label="descent.vt"
        value={speed(hud.vt.value)}
        limit={speed(hud.limitVt.value)}
        ok={hud.vtOk.value}
      />
      <Cell
        name="tilt"
        label="descent.tilt"
        value={`${whole(hud.tiltDeg.value)}°`}
        limit={`${whole(hud.limitTiltDeg.value)}°`}
        ok={hud.tiltOk.value}
      />
    </div>
  );
}

export const DESCENT_CSS = `
.hud-descent {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
  width: min(100%, 420px);
}
.hud-descent.is-off { visibility: hidden; }
.hud-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 4px 4px 5px;
  border: 1.5px solid var(--line);
  border-radius: 10px;
  background: var(--panel);
  font-variant-numeric: tabular-nums;
  line-height: 1.15;
}
.hud-cell-label { font-size: 9px; font-weight: 600; letter-spacing: 0.16em; color: var(--dim); }
.hud-cell-value { font-size: 17px; font-weight: 600; }
.hud-cell-limit { font-size: 8.5px; letter-spacing: 0.08em; color: var(--dim); white-space: nowrap; }
.hud-cell.is-ok { border-color: var(--turf); }
.hud-cell.is-ok .hud-cell-value, .hud-cell.is-ok .hud-cell-limit { color: var(--turf); }
.hud-cell.is-over { border-color: var(--flag); }
.hud-cell.is-over .hud-cell-value, .hud-cell.is-over .hud-cell-limit { color: var(--flag); }
@media (max-height: 519.98px) {
  .hud-descent { width: min(52vw, 340px); gap: 4px; }
  .hud-descent.is-off { display: none; }
  .hud-cell { padding: 2px 3px 3px; }
  .hud-cell-value { font-size: 14px; }
  .hud-cell-limit { font-size: 8px; letter-spacing: 0; }
}
@media (min-width: 600px) and (min-height: 520px) {
  .hud-cell-value { font-size: 20px; }
  .hud-cell-limit { font-size: 9.5px; }
}
`;
