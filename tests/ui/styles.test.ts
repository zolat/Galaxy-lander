import { describe, expect, it } from 'vitest';
import { THEME } from '../../src/render/theme';
import { FEEL } from '../../src/core/feel';
import { TOUCH_BOTTOM_PX } from '../../src/ui/touchLayout';
import { COLOURS, COMPACT_BELOW_PX, HUD_CSS } from '../../src/ui/styles';

/* The HUD's palette is the renderer's, written out again because ui may not import render. */

describe('the HUD palette', () => {
  it.each(Object.entries(COLOURS))('--%s is THEME.%s', (name, value) => {
    expect(Object.hasOwn(THEME, name)).toBe(true);
    expect(value).toBe(THEME[name as keyof typeof THEME]);
  });

  it('switches to the compact HUD at the height readViewport switches its reserves', () => {
    expect(COMPACT_BELOW_PX).toBe(FEEL.hud.compactBelowPx);
  });

  it('keeps the camera clear of the big touch button on a tall screen', () => {
    expect(FEEL.hud.touchBottomReservePx).toBeGreaterThanOrEqual(TOUCH_BOTTOM_PX);
  });

  it('writes every colour into the stylesheet as a variable', () => {
    for (const [name, value] of Object.entries(COLOURS)) {
      expect(HUD_CSS).toContain(`--${name}: #${value.toString(16).padStart(6, '0')};`);
    }
  });
});
