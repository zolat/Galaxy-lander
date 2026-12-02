/**
 * The stopgap touch keys' layout in px (ui/components/TouchKeys.tsx), apart from the component so
 * the tests read it without JSX. Page layout, so it lives in ui, not in core/feel.ts.
 */

/** The gap from the screen's edge, inside the safe area, and the buttons' sizes. */
export const EDGE_PX = 16;
export const KEY_PX = 64;
export const BIG_PX = 88;
export const SMALL_PX = 56;
export const GAP_PX = 10;

/**
 * The height the big button takes at the bottom, with its gap: FEEL.hud.touchBottomReservePx must
 * be at least this (tests/ui/styles.test.ts holds it).
 */
export const TOUCH_BOTTOM_PX = EDGE_PX + BIG_PX + GAP_PX;
