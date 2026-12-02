// Before any renderer starts: PixiJS otherwise builds its uniform and buffer sync functions with
// new Function, and a page whose content security policy forbids eval (most hosts, frames and web
// views that set one, the play link's frame among them) would show only the boot error (I.2).
import 'pixi.js/unsafe-eval';
import { Application } from 'pixi.js';
import { RENDER } from '../core/feel';
import { THEME } from './theme';

/** Handle on the PixiJS application. It holds no gameplay state. */
export interface Stage {
  readonly app: Application;
  /** The canvas PixiJS draws into, already attached to the host element. */
  readonly canvas: HTMLCanvasElement;
  /** Sets the pixel ratio, capped at `RENDER.maxDevicePixelRatio`. Fires the resize listeners. */
  setResolution(dpr: number): void;
  /** Called with the size in CSS px after every renderer resize, which clears the drawing. */
  onResize(listener: (w: number, h: number) => void): void;
  /** Stops listening, frees the renderer and removes the canvas from the host. */
  destroy(): void;
}

/**
 * Creates the PixiJS application inside `host` and keeps its canvas the size of the host (I.2).
 * The host must already have a size (in the game it is the full-bleed #stage element). The
 * ticker never starts: the app loop owns the frame and calls `app.render()` itself.
 */
export async function createStage(host: HTMLElement): Promise<Stage> {
  const app = new Application();
  await app.init({
    resizeTo: host,
    background: THEME.space,
    resolution: Math.min(window.devicePixelRatio, RENDER.maxDevicePixelRatio),
    autoDensity: true,
    antialias: true,
    autoStart: false,
    // Input is the app's own, read from the page, so PixiJS listens to nothing.
    eventMode: 'none',
    eventFeatures: { move: false, globalMove: false, click: false, wheel: false },
  });
  host.appendChild(app.canvas);

  const listeners: ((w: number, h: number) => void)[] = [];
  app.renderer.on('resize', (w: number, h: number) => {
    for (const listener of listeners) listener(w, h);
  });

  // PixiJS resizes on window resize only. This covers the host changing size for any other
  // reason. It also fires once on observe, so the first layout comes through the listeners too.
  const hostObserver = new ResizeObserver(() => app.queueResize());
  hostObserver.observe(host);

  return {
    app,
    canvas: app.canvas,
    setResolution(dpr: number): void {
      app.renderer.resize(
        app.screen.width,
        app.screen.height,
        Math.min(dpr, RENDER.maxDevicePixelRatio),
      );
    },
    onResize(listener: (w: number, h: number) => void): void {
      listeners.push(listener);
    },
    destroy(): void {
      hostObserver.disconnect();
      listeners.length = 0;
      // Texture.WHITE's destroy is a no-op in pixi.js 8.23.0, so the texture flags spare it.
      app.destroy(
        { removeView: true, releaseGlobalResources: true },
        { children: true, texture: true, textureSource: true },
      );
    },
  };
}
