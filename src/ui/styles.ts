/**
 * The HUD's stylesheet, injected once by mountHud (lifted from Planet Golf's, cut to step 1's
 * parts). Each component exports its own CSS beside it, which mountHud appends after this.
 *
 * These layout numbers are named here rather than in feel: they are page layout, a media query
 * cannot read a variable, and ui may not import core.
 */

/** From this width the text gets a little larger. */
export const WIDE_FROM_PX = 600;
/**
 * Screens shorter than this get the compact HUD: the bottom in one row. It is
 * FEEL.hud.compactBelowPx, below which readViewport keeps the compact reserves
 * (tests/ui/styles.test.ts holds the two equal).
 */
export const COMPACT_BELOW_PX = 520;

/**
 * The palette, the same numbers as render/theme.ts THEME (tests/ui/styles.test.ts holds them
 * equal). ui may not import render, so they are written out again.
 */
export const COLOURS: Readonly<Record<string, number>> = Object.freeze({
  space: 0x150c2b,
  ink: 0xf7eddc,
  dim: 0xb6aad2,
  flag: 0xff5b3d,
  fuel: 0xffc640,
  turf: 0x7fe0a0,
});

const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;

const VARS = Object.entries(COLOURS)
  .map(([name, value]) => `  --${name}: ${hex(value)};`)
  .join('\n');

export const HUD_CSS = `
#hud {
${VARS}
  --panel: rgba(24, 14, 46, 0.88);
  --line: rgba(247, 237, 220, 0.18);
  --font-display: 'Arial Rounded MT Bold', 'Trebuchet MS', system-ui, sans-serif;
  --font-hud: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
  --min-target: 44px;
  display: flex;
  flex-direction: column;
  color: var(--ink);
  font-family: var(--font-hud);
  font-size: 12px;
  line-height: 1.5;
}

/* Only real controls take a pointer. Everything else lets it through to the canvas. */
#hud, #hud * { pointer-events: none; }
#hud button, #hud input, #hud select, #hud label, #hud [data-interactive] { pointer-events: auto; }

#hud *, #hud *::before, #hud *::after { box-sizing: border-box; }
#hud h2, #hud p { margin: 0; }

#hud button {
  min-width: var(--min-target);
  min-height: var(--min-target);
  margin: 0;
  padding: 0;
  font: inherit;
  color: inherit;
  background: none;
  border: 0;
  cursor: pointer;
  touch-action: manipulation;
}
#hud button:focus-visible { outline: 2px solid var(--fuel); outline-offset: 2px; }

.hud-top {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 16px 0;
  min-height: 0;
}

.hud-bottom {
  margin-top: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 0 16px 14px;
}

.hud-hint {
  max-width: min(100%, 36em);
  padding: 7px 12px;
  border: 1.5px solid var(--line);
  border-radius: 12px;
  background: var(--panel);
  font-size: 11px;
  line-height: 1.5;
  text-align: center;
  text-wrap: balance;
}

.hud-toast-host {
  position: fixed;
  top: 24%;
  left: 0;
  right: 0;
  display: flex;
  justify-content: center;
  padding: 0 16px;
}
.hud-toast {
  max-width: min(100%, 460px);
  font-family: var(--font-display);
  font-size: clamp(18px, 5.2vw, 26px);
  line-height: 1.15;
  text-align: center;
  text-wrap: balance;
  text-shadow: 2px 2px 0 var(--flag), 0 0 14px rgba(12, 6, 26, 0.95);
  animation: hud-toast-in 0.25s ease-out;
}
.hud-toast.is-good { text-shadow: 2px 2px 0 #2e8a55, 0 0 14px rgba(12, 6, 26, 0.95); }
@keyframes hud-toast-in {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: none; }
}

@media (max-height: ${COMPACT_BELOW_PX - 0.02}px) {
  .hud-top { padding-top: 8px; }
  .hud-bottom { flex-direction: row; justify-content: center; align-items: flex-end; gap: 10px; padding-bottom: 8px; }
  .hud-hint { padding: 5px 10px; line-height: 1.35; max-width: 24em; }
  .hud-toast-host { top: 16%; }
}
@media (min-width: ${WIDE_FROM_PX}px) {
  #hud { font-size: 13px; }
  .hud-hint { font-size: 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .hud-toast { animation: none; }
}
`;
