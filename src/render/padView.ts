import { Container, Graphics, type Texture } from 'pixi.js';
import { RENDER } from '../core/feel';
import type { Pad, Terrain } from '../core/types';
import { THEME } from './theme';
import { createGlowSprite } from './viewParts';

/**
 * One pad: a bright band over its flat and a light at each end (docs/05, "Look", a placeholder
 * until the art pass). Built once per system in the body's own frame, so it rides its planet as
 * the planet's view does: only its root's position changes after.
 */
export interface PadView {
  readonly root: Container;
  /** Index of the planet it is on, whose position `update` takes. */
  readonly body: number;
  /** Moves the pad with its planet, whose centre is at (x, y) in the drawn frame. */
  update(x: number, y: number): void;
  destroy(): void;
}

/** The point at `radius` along vertex j's direction from the body's centre. */
function along(t: Terrain, j: number, radius: number): [number, number] {
  const k = radius / t.r[j];
  return [t.x[j] * k, t.y[j] * k];
}

/**
 * Builds a pad's view from its run of the planet's terrain. The band follows the flat's own
 * vertices out by `RENDER.padBandUpU` and in by `RENDER.padBandDownU`; the lights sit on the two
 * rim vertices, each a solid dot over a soft glow of the shared glow texture.
 */
export function createPadView(pad: Pad, terrain: Terrain, glow: Texture): PadView {
  const root = new Container({ label: `pad ${pad.index}` });
  const { first, count } = pad.run;
  const n = terrain.n;

  const band: number[] = [];
  for (let k = 0; k <= count; k++) {
    const j = (first + k) % n;
    band.push(...along(terrain, j, terrain.r[j] + RENDER.padBandUpU));
  }
  for (let k = count; k >= 0; k--) {
    const j = (first + k) % n;
    band.push(...along(terrain, j, terrain.r[j] - RENDER.padBandDownU));
  }
  const shapes = new Graphics().poly(band).fill(THEME.ink);

  const glows = new Container({ label: 'pad glows' });
  for (const j of [first, (first + count) % n]) {
    const [x, y] = along(terrain, j, terrain.r[j] + RENDER.padBandUpU);
    const halo = createGlowSprite(glow, THEME.fuel, RENDER.padGlowAlpha, RENDER.padGlowU);
    halo.position.set(x, y);
    glows.addChild(halo);
    shapes.circle(x, y, RENDER.padLightU).fill(THEME.fuel);
  }

  root.addChild(glows, shapes);

  return {
    root,
    body: pad.body,
    update(x: number, y: number): void {
      root.position.set(x, y);
    },
    destroy(): void {
      // The glow texture is the renderer's, so the sprites leave it alone. The shapes' context is
      // their own.
      root.destroy({ children: true, context: true });
    },
  };
}
