import { Container, Graphics, SmoothGraphics } from 'pixi.js';
import { RENDER } from '../core/feel';
import type { Body } from '../core/types';
import type { Layer, PlanetGeometry } from './planetGeometry';
import { THEME } from './theme';

/** One planet, tessellated once when the system loads. Only its root's position changes after. */
export interface PlanetView {
  readonly root: Container;
  /** Moves the planet to its centre in world units. */
  update(x: number, y: number): void;
  destroy(): void;
}

/**
 * Builds a planet's view from its geometry (I.4): every fill in one plain `Graphics`, in the
 * order the geometry needs (liquids, crust, strata, bands). The fills share edges, and only plain
 * `Graphics` draws shared edges without the faint seam of two soft `SmoothGraphics` edges. Then
 * the outline as a `SmoothGraphics` pixel line, which keeps its width in screen pixels at every
 * zoom.
 */
export function createPlanetView(body: Body, geo: PlanetGeometry): PlanetView {
  const root = new Container({ label: `planet ${body.id}` });

  const fills = new Graphics();
  const fill = (layer: Layer): void => {
    fills.poly(layer.points.slice()).fill(layer.colour);
  };
  geo.liquids.forEach(fill);
  fill(geo.crust);
  geo.strata.forEach(fill);
  geo.bands.forEach(fill);

  const outline = new SmoothGraphics()
    .poly(geo.outline.slice())
    .stroke({ width: RENDER.outlinePx, color: THEME.dark, pixelLine: true });

  root.addChild(fills, outline);

  return {
    root,
    update(x: number, y: number): void {
      root.position.set(x, y);
    },
    destroy(): void {
      // Each Graphics built its own context, and an options object keeps contexts alive.
      root.destroy({ children: true, context: true });
    },
  };
}
