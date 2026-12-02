import { Container, Graphics } from 'pixi.js';
import { RENDER } from '../core/feel';
import { flameLength } from './landerShape';
import { THEME } from './theme';

/** The inner flame's share of the outer's width and length. */
const CORE_WIDTH = 0.45;
const CORE_LENGTH = 0.6;

/**
 * The engine's flame (docs/05, Fuel: the flame's length is the throttle). Built once in the
 * lander's drawing frame, pointing down from the bell's mouth; a frame changes only its vertical
 * scale and its visibility. The flicker is a hash of the tick, so a screenshot at a given tick is
 * always the same picture.
 */
export interface FlameView {
  readonly root: Container;
  /** `throttle` 0 to 8, as the last tick burnt; `tick` the world tick drawn. */
  update(throttle: number, tick: number): void;
  destroy(): void;
}

export function createFlameView(): FlameView {
  const root = new Container({ label: 'flame' });
  root.position.set(0, RENDER.bellBottomU);
  // Drawn one unit long, so the scale is the length in u.
  const w = RENDER.flameHalfU;
  const outer = new Graphics().poly([-w, 0, w, 0, 0, 1]).fill(THEME.flag);
  const cw = w * CORE_WIDTH;
  const inner = new Graphics().poly([-cw, 0, cw, 0, 0, CORE_LENGTH]).fill(THEME.fuel);
  root.addChild(outer, inner);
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
