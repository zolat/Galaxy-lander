import { Container, Graphics } from 'pixi.js';
import { RENDER } from '../core/feel';
import { flameLength } from './landerShape';
import { THEME } from './theme';

/** The pale core's share of the flame's width and length. */
const CORE_WIDTH = 0.5;
const CORE_LENGTH = 0.62;
/** The faint outer glow's share of the width, and its alpha. */
const GLOW_WIDTH = 1.7;
const GLOW_ALPHA = 0.28;

/**
 * The engine's flame (docs/05, Fuel: the flame's length is the throttle): amber, the palette's
 * colour for fuel, with a pale core and a faint wider glow so it reads at a small size. Built once
 * in the lander's drawing frame, pointing down from the bell's mouth at `mouthY`; a frame changes
 * only its vertical scale and its visibility. The flicker is a hash of the tick, so a screenshot
 * at a given tick is always the same picture.
 */
export interface FlameView {
  readonly root: Container;
  /** `throttle` 0 to 8, as the last tick burnt; `tick` the world tick drawn. */
  update(throttle: number, tick: number): void;
  destroy(): void;
}

export function createFlameView(mouthY: number): FlameView {
  const root = new Container({ label: 'flame' });
  root.position.set(0, mouthY);
  // Drawn one unit long, so the scale is the length in u.
  const w = RENDER.flameHalfU;
  const gw = w * GLOW_WIDTH;
  const glow = new Graphics()
    .poly([-gw, 0, gw, 0, 0, 1.1])
    .fill({ color: THEME.fuel, alpha: GLOW_ALPHA });
  const outer = new Graphics().poly([-w, 0, w, 0, 0, 1]).fill(THEME.fuel);
  const cw = w * CORE_WIDTH;
  const inner = new Graphics().poly([-cw, 0, cw, 0, 0, CORE_LENGTH]).fill(THEME.ink);
  root.addChild(glow, outer, inner);
  root.visible = false;
  return {
    root,
    update(throttle: number, tick: number): void {
      const length = flameLength(throttle, tick);
      root.visible = length > 0;
      if (length > 0) root.scale.set(1, length);
    },
    destroy(): void {
      root.destroy({ children: true, context: true });
    },
  };
}
