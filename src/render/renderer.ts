import { Container, Graphics, Rectangle } from 'pixi.js';
import { RENDER } from '../core/feel';
import type { F64, LookKey, System } from '../core/types';
import { createBackground } from './background';
import { createGlowTexture } from './glowTexture';
import { createPadView, type PadView } from './padView';
import { buildPlanetGeometry } from './planetGeometry';
import { createPlanetView, type PlanetView } from './planetView';
import { createStage, type Stage } from './stage';
import { LOOKS, SURFACE_COLOURS } from './theme';
import { createFit, fitBox } from './viewMaths';

/** Numbers per body in a body buffer: x, y, vx, vy (core/bodies.ts). */
const BODY_STRIDE = 4;

/** The dot texture is white, so a sprite's tint is its colour. */
const TINTABLE = 0xffffff;

/** px of empty margin round the dot texture's disc, so its anti-aliased edge is not cut off. */
const DOT_MARGIN_PX = 1;

/** What one frame draws: where the bodies are, and the tick (fractional while interpolating). */
export interface DrawFrame {
  /** The body buffer of the loaded system, four numbers per body (core/bodies.ts). */
  readonly bodies: F64;
  readonly tick: number;
}

/** What the scene graph holds, for the tests: every display object, and the loaded system. */
export interface RenderCensus {
  readonly nodes: number;
  readonly systemId: string | null;
}

export interface Renderer {
  readonly stage: Stage;
  /** Builds every static view of the system once, and destroys the previous system's. */
  loadSystem(system: System): void;
  /** Draws the loaded system as `frame` has its bodies, then renders. */
  draw(frame: DrawFrame): void;
  /** Counts the scene graph by a walk. Test-only cost: never called in the frame path. */
  census(): RenderCensus;
  destroy(): void;
}

/** The display objects in `root`'s subtree, `root` included. */
function countNodes(root: Container): number {
  let n = 1;
  for (const child of root.children) n += countNodes(child);
  return n;
}

/**
 * The step 1 renderer (a smoke, to be replaced by the game's): the sky, and the loaded system's
 * planets and pads drawn with Planet Golf's views, framed by fitting the system's view box to the
 * screen. The world is one render group, so the camera moves one matrix and never touches the
 * tessellated shapes inside it.
 *
 * Hard rule 7: PixiJS is never handed a world coordinate. Everything is drawn relative to the
 * camera's sector, whose origin `origin` is subtracted before a position reaches a view. Step 1
 * has one system in sector (0, 0), so the origin is (0, 0).
 */
export async function createRenderer(host: HTMLElement): Promise<Renderer> {
  const stage = await createStage(host);
  const app = stage.app;

  const background = new Container({ label: 'background' });
  const world = new Container({ label: 'world', isRenderGroup: true });
  const bodiesLayer = new Container({ label: 'bodies' });
  const padsLayer = new Container({ label: 'pads' });
  world.addChild(bodiesLayer, padsLayer);
  app.stage.addChild(background, world);

  // The shared dot texture, built once per app, for the stars. The Graphics is only the stamp.
  const r = RENDER.dotTexturePx;
  const stamp = new Graphics().circle(0, 0, r).fill(TINTABLE);
  const dot = app.renderer.generateTexture({
    target: stamp,
    frame: new Rectangle(
      -r - DOT_MARGIN_PX,
      -r - DOT_MARGIN_PX,
      2 * (r + DOT_MARGIN_PX),
      2 * (r + DOT_MARGIN_PX),
    ),
    antialias: true,
  });
  stamp.destroy();

  // The shared glow texture: every soft glow is a tinted sprite of it.
  const glow = createGlowTexture(app.renderer, RENDER.glowTexturePx);

  // The background is per app, laid out on every renderer resize.
  const sky = createBackground(dot);
  background.addChild(sky.root);
  stage.onResize((w, h) => sky.resize(w, h));
  sky.resize(app.screen.width, app.screen.height);

  /** The camera sector's origin in world units. */
  const origin = { x: 0, y: 0 };
  const fit = createFit();

  let loaded: System | null = null;
  /** A view per body index; null for a body that is not a planet. */
  let planets: (PlanetView | null)[] = [];
  let pads: PadView[] = [];

  const unload = (): void => {
    for (const view of planets) view?.destroy();
    planets = [];
    for (const view of pads) view.destroy();
    pads = [];
    loaded = null;
  };

  return {
    stage,

    loadSystem(system: System): void {
      unload();
      planets = system.bodies.map(() => null);
      for (const i of system.planets) {
        const body = system.bodies[i];
        // The compiler gives every planet a look from the schema's list, so a miss is a bug.
        if (!Object.hasOwn(LOOKS, body.look)) {
          throw new RangeError(`planet "${body.id}" has no look called "${body.look}"`);
        }
        const look = LOOKS[body.look as LookKey];
        const view = createPlanetView(
          body,
          buildPlanetGeometry(body, look, SURFACE_COLOURS, RENDER),
        );
        bodiesLayer.addChild(view.root);
        planets[i] = view;
      }
      pads = system.pads.map((pad) => {
        const terrain = system.bodies[pad.body].terrain;
        if (terrain === null) throw new RangeError(`pad ${pad.index} is not on a planet`);
        const view = createPadView(pad, terrain, glow);
        padsLayer.addChild(view.root);
        return view;
      });
      loaded = system;
    },

    draw(frame: DrawFrame): void {
      const system = loaded;
      if (system === null) throw new Error('no system is loaded: call loadSystem first');
      const bodies = frame.bodies;
      for (let i = 0; i < planets.length; i++) {
        planets[i]?.update(
          bodies[BODY_STRIDE * i] - origin.x,
          bodies[BODY_STRIDE * i + 1] - origin.y,
        );
      }
      for (const view of pads) {
        const k = BODY_STRIDE * view.body;
        view.update(bodies[k] - origin.x, bodies[k + 1] - origin.y);
      }
      // OPEN: the camera. A fixed fit of the whole system for the smoke; the game's camera
      // (lifted from Planet Golf's game/camera.ts) replaces it with the lander.
      const v = system.view;
      fitBox(
        { x0: v.x0 - origin.x, y0: v.y0 - origin.y, x1: v.x1 - origin.x, y1: v.y1 - origin.y },
        app.screen.width,
        app.screen.height,
        RENDER.fitPadPx,
        fit,
      );
      world.scale.set(fit.zoom);
      world.position.set(fit.x, fit.y);
      sky.update(0, 0, frame.tick);
      app.render();
    },

    census(): RenderCensus {
      return Object.freeze({
        nodes: countNodes(app.stage) - 1,
        systemId: loaded === null ? null : loaded.id,
      });
    },

    destroy(): void {
      unload();
      sky.destroy();
      dot.destroy(true);
      // After the pads, whose glow sprites are gone with them.
      glow.destroy(true);
      stage.destroy();
    },
  };
}
