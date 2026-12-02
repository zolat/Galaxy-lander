import { CONFIG } from '../core/config';
import { FEEL, LOOP } from '../core/feel';
import { createFrameClock, resetClock } from '../game/clock';
import { setViewport } from '../game/game';
import { createRenderer } from '../render/renderer';
import type { Renderer } from '../render/renderer';
import { mountHud } from '../ui/hud';
import type { Hud } from '../ui/hud';
import { pushSignals } from '../ui/hudSignals';
import { HUD_KEYS } from '../game/hudModel';
import { t } from '../ui/strings';
import { devSnapshot } from './devStore';
import { createFrameRunner, readViewport } from './frame';
import { createHost } from './host';
import type { Host } from './host';
import { attachInput } from './inputAdapter';
import type { InputAdapter } from './inputAdapter';
import { startLoop } from './loop';
import type { LoopHandle } from './loop';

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
  hud: Hud | null;
  input: InputAdapter | null;
  /** Set once the page has been taken down: a frame already running stops where it is. */
  down: boolean;
}

/**
 * Boots step 1: the home system compiled and validated, a game with the lander on its home pad,
 * the renderer, the DOM HUD, the keys (and on a touch screen the stopgap touch keys), and the frame loop that runs the game's clock and draws it.
 * Then the test hook where the build has one, and the listeners for resize and visibility.
 */
async function boot(built: Built): Promise<void> {
  const win = window;
  const stageEl = requireElement('stage');
  const hudEl = requireElement('hud');
  // Before the renderer, so a system that does not load shows its error on a page with no canvas.
  // A phone or a tablet: its primary pointer is coarse, so the on-screen touch keys show from the
  // start. Otherwise they show at the first touch seen.
  const coarse = win.matchMedia?.('(pointer: coarse)').matches ?? false;
  const host: Host = createHost(readViewport(stageEl, hudEl, FEEL, coarse));
  const renderer = await createRenderer(stageEl);
  built.renderer = renderer;
  renderer.loadSystem(host.system);

  const input = attachInput(stageEl, win);
  built.input = input;
  let drawn = false;

  // The frames are made before the HUD, whose actions push onto their queue.
  const frames = createFrameRunner({
    host,
    input,
    draw: (alpha) => draw(alpha),
    down: () => built.down,
  });
  const hud = mountHud(
    hudEl,
    {
      send: (cmd) => frames.push(cmd),
      key: (sample) => input.push(sample),
      devSnapshot: () => devSnapshot(host.game),
    },
    host.game.hud,
    coarse,
  );
  built.hud = hud;

  let sizedFor = host.game.settings.touchScheme;
  const draw = (alpha: number): void => {
    if (built.down) return;
    const g = host.game;
    // A change of touch scheme changes the HUD's reserves: the camera makes room again.
    if (g.settings.touchScheme !== sizedFor) {
      sizedFor = g.settings.touchScheme;
      resize();
      return;
    }
    renderer.draw(g, alpha);
    pushSignals(hud.hud, g.hud, HUD_KEYS);
    hud.devVersion.value = g.devVersion;
    drawn = true;
  };

  const resize = (): void => {
    setViewport(
      host.game,
      readViewport(stageEl, hudEl, FEEL, hud.touch.value, host.game.settings.touchScheme),
    );
    draw(0);
  };
  // The first touch shows the touch keys, and the camera makes room for them.
  win.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'touch' || hud.touch.value) return;
      hud.touch.value = true;
      resize();
    },
    { capture: true },
  );

  const clock = createFrameClock(CONFIG.sim.h, LOOP.maxSteps, LOOP.maxFrameSeconds);
  resize();
  built.loop = startLoop(
    clock,
    () => false,
    (ticks, alpha) => frames.run(ticks, alpha, true),
  );

  // On the dev server and in --mode e2e builds only. A normal production build folds the
  // condition to false, and tools/check-bundle.ts proves the module is not in dist.
  if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') {
    void import('./testHook')
      .then((m) =>
        m.installTestHook(
          win,
          m.createTestHook({
            game: () => host.game,
            frames,
            loop: () => built.loop,
            ready: () => drawn,
            devOpen: () => hud.devOpen.value,
          }),
        ),
      )
      .catch((error: unknown) => showBootError(built, error));
  }

  // A renderer resize clears the drawing buffer, so the new layout is drawn at once.
  renderer.stage.onResize(() => resize());
  // The clock is reset on return, so the world neither bursts nor runs on while the page is away.
  win.document.addEventListener('visibilitychange', () => {
    if (win.document.visibilityState !== 'hidden') resetClock(clock, win.performance.now());
  });
}

/** Takes down what boot built: the loop, the input, the HUD, then the renderer. Once only. */
function takeDown(built: Built): void {
  if (built.down) return;
  built.down = true;
  built.loop?.stop();
  built.input?.destroy();
  built.hud?.destroy();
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
  text.textContent = `${t('error.boot')} ${message}`;
  hud.replaceChildren(text);
  console.error(error);
}

const built: Built = { renderer: null, loop: null, hud: null, input: null, down: false };
boot(built).catch((error: unknown) => showBootError(built, error));
