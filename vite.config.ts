import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const ROOT = import.meta.dirname;

/**
 * Vite keeps a lock in its cache folder and refuses a second dev server, or a second preview
 * server, for the project while the lock is held. A server started on a port of its own (the e2e
 * servers in playwright.config.ts) gets a cache folder of its own here, so it runs beside
 * "npm run dev".
 *
 * Do not reach for Vite's --bypass-lock instead: a server started with it rebuilds the
 * dependency cache that the running server is serving from.
 */
function cachePerPort(): Plugin {
  return {
    name: 'galaxy-lander:cache-per-port',
    apply: 'serve',
    config({ server, preview }) {
      const port = server?.port ?? preview?.port;
      return port === undefined ? null : { cacheDir: `node_modules/.vite-${port}` };
    },
  };
}

/**
 * A content security policy with no 'unsafe-eval', served by "vite preview" only. PixiJS builds
 * its uniform and buffer sync functions with new Function unless pixi.js/unsafe-eval is imported
 * (src/render/stage.ts), so a build that loses the import shows the boot error under it.
 * 'unsafe-inline' for styles is there because index.html adds a <style> element, and the HUD will
 * add its own. Images and workers may come from blob: and data: URLs, as PixiJS's image loading
 * uses them. The dev server sets no policy: Vite's own client is not what ships.
 */
const NO_EVAL_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "worker-src 'self' blob:",
].join('; ');

/** One HTML entry at the repo root: index.html, the game. */
export default defineConfig({
  // Relative asset URLs, so the build also loads from a Capacitor web view.
  base: './',
  plugins: [cachePerPort()],
  // Vite's own Oxc transform compiles JSX to Preact's automatic runtime (preact/jsx-runtime, and
  // preact/jsx-dev-runtime on the dev server), matching "jsxImportSource" in tsconfig.json. No
  // JSX plugin is needed: @preact/preset-vite would add only hot-reload state and devtools.
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  // "vite preview" serves the e2e and build targets of playwright.config.ts, so every spec there
  // runs under a policy that forbids eval, as in a host, frame or web view that sets one.
  preview: { headers: { 'Content-Security-Policy': NO_EVAL_POLICY } },
  build: {
    rolldownOptions: {
      input: {
        main: resolve(ROOT, 'index.html'),
      },
    },
  },
});
