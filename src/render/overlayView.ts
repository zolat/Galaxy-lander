import { Container, SmoothGraphics } from 'pixi.js';
import { RENDER } from '../core/feel';
import type { PointView } from '../game/input/point';
import { THEME } from './theme';

/**
 * The point scheme's aim, drawn over the world in screen px (docs/05, By touch): a faint line from
 * the lander towards the finger or cursor, a ring at it, and a tick outside the lander on the side
 * of the target heading. While firing the ring fills and the line turns amber. Light, so it does
 * not fight the coast line. It reads the controller's view and draws nothing of its own state.
 */
export interface OverlayView {
  readonly root: Container;
  /**
   * Draws `view`, with the lander drawn at (lx, ly) px and `reachPx` its reach on screen. `on` is
   * false while the lander is wrecked.
   */
  update(view: PointView, lx: number, ly: number, reachPx: number, on: boolean): void;
  destroy(): void;
}

export function createOverlayView(): OverlayView {
  const root = new Container({ label: 'overlay' });
  const g = new SmoothGraphics();
  root.addChild(g);
  let drawn = false;

  return {
    root,
    update(view, lx, ly, reachPx, on): void {
      if (!on || !view.aiming) {
        if (drawn) g.clear();
        drawn = false;
        return;
      }
      drawn = true;
      g.clear();
      const colour = view.firing ? THEME.fuel : THEME.ink;
      const ringR = view.device === 'touch' ? RENDER.aimRingTouchPx : RENDER.aimRingMousePx;
      const dx = view.aimX - lx;
      const dy = view.aimY - ly;
      const d = Math.sqrt(dx * dx + dy * dy);
      // The line runs from outside the lander to the ring's edge, where there is room for it.
      const from = reachPx + RENDER.aimTickGapPx;
      if (d > from + ringR) {
        const ux = dx / d;
        const uy = dy / d;
        g.moveTo(lx + ux * from, ly + uy * from)
          .lineTo(view.aimX - ux * ringR, view.aimY - uy * ringR)
          .stroke({ width: 1.5, color: colour, alpha: RENDER.aimLineAlpha });
      }
      g.circle(view.aimX, view.aimY, ringR);
      if (view.firing) g.fill({ color: THEME.fuel, alpha: RENDER.aimFireAlpha });
      g.stroke({ width: 2, color: colour, alpha: RENDER.aimRingAlpha });
      if (view.hasTarget) {
        const tx = Math.cos(view.target);
        const ty = Math.sin(view.target);
        const a = from;
        const b = from + RENDER.aimTickPx;
        g.moveTo(lx + tx * a, ly + ty * a)
          .lineTo(lx + tx * b, ly + ty * b)
          .stroke({ width: 3, color: colour, alpha: 0.9, cap: 'round' });
      }
    },
    destroy(): void {
      root.destroy({ children: true, context: true });
    },
  };
}
