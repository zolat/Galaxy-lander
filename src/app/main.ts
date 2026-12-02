import { bodiesAt, createBodies } from '../core/bodies';
import { CONFIG, DEFAULT_TUNING } from '../core/config';
import { LOOP } from '../core/feel';
import { createFrameClock, resetClock } from '../game/clock';
import { createRenderer } from '../render/renderer';
import type { Renderer } from '../render/renderer';
import { startLoop } from './loop';
import type { LoopHandle } from './loop';
import { compileSystemById, HOME_SYSTEM_ID } from './systems';

/**
 * The words the boot error starts with. It moves to ui/strings.ts, with every other word the
 * player reads, when the HUD arrives.
 */
const BOOT_ERROR = 'Galaxy Lander could not start.';

function requireElement(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`index.html is missing the #${id} element`);
  }
  return element;
}

/** What boot has built so far, so a failure part way can take it down before it shows the error. */
interface Built {
  renderer: Renderer | null;
  loop: LoopHandle | null;
  /** Set once the page has been taken down: a frame already running stops where it is. */
  down: boolean;
}

/**
 * Boots step 1's smoke: the renderer, the home system compiled and validated, and the frame loop
 * that runs the world's clock and draws the bodies where their rails have them. Then the test hook
 * where the build has one, and the listeners for resize and visibility. The lander, its input and
 * the HUD come with the next builders, who replace this wiring.
 */
async function boot(built: Built): Promise<void> {
  const win = window;
  const stage = requireElement('stage');
  // Before the renderer, so a system that does not load shows its error on a page with no canvas.
  const system = compileSystemById(HOME_SYSTEM_ID);
  const renderer = await createRenderer(stage);
  built.renderer = renderer;
  renderer.loadSystem(system);

  const tuning = DEFAULT_TUNING;
  const bodies = createBodies(system);
  const clock = createFrameClock(CONFIG.sim.h, LOOP.maxSteps, LOOP.maxFrameSeconds);
  let tick = 0;
  let drawn = false;
  const frame = { bodies, tick: 0 };

  const draw = (): void => {
    if (built.down) return;
    bodiesAt(system, tuning, tick, bodies);
    frame.tick = tick;
    renderer.draw(frame);
    drawn = true;
  };

  draw();
  built.loop = startLoop(
    clock,
    () => false,
    (ticks) => {
      tick += ticks;
      draw();
    },
  );

  // On the dev server and in --mode e2e builds only. A normal production build folds the
  // condition to false, and tools/check-bundle.ts proves the module is not in dist.
  if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') {
    void import('./testHook')
      .then((m) =>
        m.installTestHook(win, () => ({
          ready: drawn,
          systemId: system.id,
          bodyCount: system.bodies.length,
        })),
      )
      .catch((error: unknown) => showBootError(built, error));
  }

  // A renderer resize clears the drawing buffer, so the new layout is drawn at once.
  renderer.stage.onResize(() => draw());
  // The clock is reset on return, so the world neither bursts nor runs on while the page is away.
  win.document.addEventListener('visibilitychange', () => {
    if (win.document.visibilityState !== 'hidden') resetClock(clock, win.performance.now());
  });
}

/** Takes down what boot built: the loop, then the renderer. Once only. */
function takeDown(built: Built): void {
  if (built.down) return;
  built.down = true;
  built.loop?.stop();
  built.renderer?.destroy();
}

/**
 * Any failure to boot (a system that fails validation, no WebGL) is shown as plain text in #hud,
 * never a blank page. What boot had built is taken down first.
 */
function showBootError(built: Built, error: unknown): void {
  takeDown(built);
  const message = error instanceof Error ? error.message : String(error);
  const hud = document.getElementById('hud') ?? document.body;
  const text = document.createElement('p');
  text.className = 'boot-error';
  text.textContent = `${BOOT_ERROR} ${message}`;
  hud.replaceChildren(text);
  console.error(error);
}

const built: Built = { renderer: null, loop: null, down: false };
boot(built).catch((error: unknown) => showBootError(built, error));
