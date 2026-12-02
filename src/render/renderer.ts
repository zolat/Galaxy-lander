import { Container, Graphics, Rectangle, SmoothGraphics } from 'pixi.js';
import { FEEL, RENDER } from '../core/feel';
import { BodyKind } from '../core/types';
import type { LookKey, System } from '../core/types';
import { worldToScreen } from '../game/camera';
import type { Game } from '../game/game';
import type { ScreenPoint } from '../game/types';
import { wreckAlpha } from '../game/wreck';
import { createBackground } from './background';
import { createGlowTexture } from './glowTexture';
import { createInterpFrame, interpolate, type InterpFrame } from './interpolate';
import { createLanderView, type LanderView } from './landerView';
import { createOverlayView } from './overlayView';
import { createPadView, type PadView } from './padView';
import { buildPlanetGeometry } from './planetGeometry';
import { createPlanetView, type PlanetView } from './planetView';
import { createPredictionView, type PredictionView } from './predictionView';
import { createStage, type Stage } from './stage';
import { LOOKS, SURFACE_COLOURS, THEME } from './theme';
import { createTrailView, type TrailView } from './trailView';
import { createWreckView, type WreckView } from './wreckView';

/** Numbers per body in a body buffer: x, y, vx, vy (core/bodies.ts). */
const BODY_STRIDE = 4;

/** The dot texture is white, so a sprite's tint is its colour. */
const TINTABLE = 0xffffff;

/** px of empty margin round the dot texture's disc, so its anti-aliased edge is not cut off. */
const DOT_MARGIN_PX = 1;

/** Coast.end for ground: where a ghost of a moving body is worth drawing. */
const END_GROUND = 1;

/** What the scene graph holds, for the tests: every display object, and the loaded system. */
export interface RenderCensus {
  readonly nodes: number;
  readonly systemId: string | null;
}

export interface Renderer {
  readonly stage: Stage;
  /** Builds every static view of the system once, and destroys the previous system's. */
  loadSystem(system: System): void;
  /**
   * Draws `g` `alpha` of the way from its previous tick to its current one, and ends with
   * `app.render()`. Reads the game and writes nothing in it. Throws Error when the game's system
   * is not the one loadSystem built.
   */
  draw(g: Game, alpha: number): void;
  /** The drawn lander's centre on the screen, px, as the last draw placed it. */
  landerScreen(out: ScreenPoint): void;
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
 * The game's scene graph: the sky, then the world as one render group (the planets, the pads,
 * the ghost of a moving body, the trail, the coast line, a wreck's pieces and the lander), drawn
 * interpolated between the last two ticks. The camera moves the world group's one matrix and
 * never touches the shapes inside it.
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
  const ghostLayer = new Container({ label: 'ghost' });
  const trailLayer = new Container({ label: 'trail' });
  const coastLayer = new Container({ label: 'coast' });
  const wreckLayer = new Container({ label: 'wreck' });
  const landerLayer = new Container({ label: 'lander' });
  world.addChild(
    bodiesLayer,
    padsLayer,
    ghostLayer,
    trailLayer,
    coastLayer,
    wreckLayer,
    landerLayer,
  );
  const overlay = createOverlayView();
  app.stage.addChild(background, world, overlay.root);

  // The shared dot texture, built once per app, for the stars and the coast line's dots.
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

  const sky = createBackground(dot);
  background.addChild(sky.root);
  stage.onResize((w, h) => sky.resize(w, h));
  sky.resize(app.screen.width, app.screen.height);

  const coast: PredictionView = createPredictionView(RENDER.maxDots, dot);
  coastLayer.addChild(coast.root);
  const wreck: WreckView = createWreckView(FEEL.wreck.pieces);
  wreckLayer.addChild(wreck.root);

  /** The camera sector's origin in world units. */
  const origin = { x: 0, y: 0 };
  const anchor: ScreenPoint = { x: 0, y: 0 };
  const lander: ScreenPoint = { x: 0, y: 0 };

  let loaded: System | null = null;
  /** A view per body index; null for a body that is not a planet. */
  let planets: (PlanetView | null)[] = [];
  let pads: PadView[] = [];
  /** One ring at the largest moving planet's radius, scaled to the one the line meets. */
  let ghost: SmoothGraphics | null = null;
  let ghostR = 0;
  let frame: InterpFrame = createInterpFrame(0);
  let trail: TrailView | null = null;
  let landerView: LanderView | null = null;

  const unload = (): void => {
    for (const view of planets) view?.destroy();
    planets = [];
    for (const view of pads) view.destroy();
    pads = [];
    ghost?.destroy({ context: true });
    ghost = null;
    ghostR = 0;
    landerView?.destroy();
    landerView = null;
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
      for (const body of system.bodies) {
        if (body.kind === BodyKind.planet && body.moves) ghostR = Math.max(ghostR, body.R);
      }
      if (ghostR > 0) {
        // A pixel line, so the ring keeps its width whatever planet it is scaled to.
        ghost = new SmoothGraphics()
          .circle(0, 0, ghostR)
          .stroke({ width: RENDER.outlinePx, color: THEME.ink, pixelLine: true });
        ghost.label = 'ghost';
        ghost.alpha = RENDER.ghostAlpha;
        ghost.visible = false;
        ghostLayer.addChild(ghost);
      }
      frame = createInterpFrame(system.bodies.length);
      loaded = system;
    },

    draw(g: Game, alpha: number): void {
      const system = loaded;
      if (system === null || g.system !== system) {
        throw new Error(`system "${g.system.id}" is not the loaded system: call loadSystem first`);
      }
      const f = frame;
      interpolate(g, alpha, f);
      const bodies = f.bodies;
      const zoom = f.zoom;
      const ox = origin.x;
      const oy = origin.y;
      const tuning = g.world.tuning;

      for (let i = 0; i < planets.length; i++) {
        planets[i]?.update(bodies[BODY_STRIDE * i] - ox, bodies[BODY_STRIDE * i + 1] - oy);
      }
      for (const view of pads) {
        const k = BODY_STRIDE * view.body;
        view.update(bodies[k] - ox, bodies[k + 1] - oy);
      }
      // The camera point is drawn at the focus, so the origin goes where the camera puts it.
      worldToScreen(ox, oy, f.camX, f.camY, zoom, g.viewport, anchor);
      world.scale.set(zoom);
      world.position.set(anchor.x, anchor.y);
      sky.update(f.camX - ox, f.camY - oy, f.tick);

      const state = g.session.state;
      if (trail === null || trail.capacity !== g.trail.capacity) {
        trail?.destroy();
        trail = createTrailView(g.trail.capacity);
        trailLayer.addChild(trail.root);
      }
      trail.update(g.trail, zoom, ox, oy, state === 'flying', f.x, f.y);

      const c = g.coast;
      if (g.coastValid && c.count > 0) {
        coast.update(c, zoom, ox, oy);
      } else {
        coast.hide();
      }
      if (ghost !== null) {
        const b = c.endBody;
        const show =
          g.coastValid &&
          c.end === END_GROUND &&
          b >= 0 &&
          b < system.bodies.length &&
          system.bodies[b].moves;
        ghost.visible = show;
        if (show) {
          ghost.position.set(c.endBodyX - ox, c.endBodyY - oy);
          ghost.scale.set(system.bodies[b].R / ghostR);
        }
      }

      wreck.update(g.wreck, wreckAlpha(g.wreck, g.feel.wreck), ox, oy);

      if (landerView === null) {
        landerView = createLanderView(tuning);
        landerLayer.addChild(landerView.root);
      }
      if (state === 'wrecked') {
        landerView.hide();
      } else {
        landerView.update(f.x - ox, f.y - oy, f.heading, zoom, g.hud.throttle, f.tick);
      }
      worldToScreen(f.x, f.y, f.camX, f.camY, zoom, g.viewport, lander);
      overlay.update(g.pointView, lander.x, lander.y, tuning.reach * zoom, state !== 'wrecked');
      app.render();
    },

    landerScreen(out: ScreenPoint): void {
      out.x = lander.x;
      out.y = lander.y;
    },

    census(): RenderCensus {
      return Object.freeze({
        nodes: countNodes(app.stage) - 1,
        systemId: loaded === null ? null : loaded.id,
      });
    },

    destroy(): void {
      unload();
      trail?.destroy();
      trail = null;
      coast.destroy();
      wreck.destroy();
      overlay.destroy();
      sky.destroy();
      dot.destroy(true);
      // After the pads, whose glow sprites are gone with them.
      glow.destroy(true);
      stage.destroy();
    },
  };
}
