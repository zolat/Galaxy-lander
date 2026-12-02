import type { Feel } from '../core/feel';
import { gameFrame } from '../game/game';
import type { Command, InputSample, Insets, TouchScheme, Viewport } from '../game/types';
import type { Host } from './host';
import type { InputAdapter } from './inputAdapter';

/** What a frame needs from the app. */
export interface FrameDeps {
  readonly host: Pick<Host, 'game'>;
  readonly input: Pick<InputAdapter, 'drain'>;
  /** The picture and the HUD, `alpha` of the way to the next tick. */
  readonly draw: (alpha: number) => void;
  /** The page has been taken down: nothing more runs. */
  readonly down: () => boolean;
}

export interface FrameRunner {
  /** Onto the command queue: applied at the next frame start, never in a handler. */
  push(cmd: Command): void;
  /** One frame: input and commands, `ticks` ticks, the frame's end, then the picture if `draw`. */
  run(ticks: number, alpha: number, draw: boolean): void;
}

/**
 * The frame (lifted from Planet Golf's createFrameRunner, without its flow): the input and the
 * commands at the frame's start, the ticks, the frame's end, then the picture. The loop and the
 * test hook both run frames through here.
 */
export function createFrameRunner(deps: FrameDeps): FrameRunner {
  const { host, input } = deps;
  // Double-buffered: a frame applies the commands queued before it, and one queued while it runs
  // waits for the next frame rather than being dropped with the batch.
  let queued: Command[] = [];
  let applying: Command[] = [];
  const samples: InputSample[] = [];

  return {
    push(cmd: Command): void {
      queued.push(cmd);
    },
    run(ticks: number, alpha: number, draw: boolean): void {
      if (deps.down()) return;
      const commands = queued;
      queued = applying;
      applying = commands;
      try {
        input.drain(samples);
        gameFrame(host.game, samples, commands, ticks);
      } finally {
        // Emptied even when the frame throws, so no sample or command is applied twice.
        samples.length = 0;
        commands.length = 0;
      }
      if (draw && !deps.down()) deps.draw(alpha);
    },
  };
}

/** The safe areas, px, as #hud's padding has them (index.html pads it by env(safe-area-inset-*)). */
export function readSafe(hudRoot: HTMLElement): Insets {
  const style = hudRoot.ownerDocument.defaultView?.getComputedStyle(hudRoot);
  const px = (v: string | undefined): number => {
    const n = Number.parseFloat(v ?? '');
    return Number.isFinite(n) ? n : 0;
  };
  return {
    top: px(style?.paddingTop),
    right: px(style?.paddingRight),
    bottom: px(style?.paddingBottom),
    left: px(style?.paddingLeft),
  };
}

/**
 * The viewport the camera fits: the stage's size, less the safe areas and the HUD's reserves at
 * the top (the status chip) and the bottom (the hint, the descent panel and the fuel bar). A
 * short screen (a phone on its side) has the compact HUD, one row at the bottom, and smaller
 * reserves to match. With the touch keys on screen (`touch`) the touch reserves apply, smaller at
 * the bottom with the point scheme, which has no buttons there.
 */
export function readViewport(
  stage: HTMLElement,
  hudRoot: HTMLElement,
  feel: Feel,
  touch = false,
  scheme: TouchScheme = 'point',
): Viewport {
  const rect = stage.getBoundingClientRect();
  const safe = readSafe(hudRoot);
  const hud = feel.hud;
  const compact = rect.height < hud.compactBelowPx;
  const touchTop = compact ? hud.compactTouchTopReservePx : hud.touchTopReservePx;
  const touchBottom =
    scheme === 'point'
      ? compact
        ? hud.compactTouchPointBottomReservePx
        : hud.touchPointBottomReservePx
      : compact
        ? hud.compactTouchBottomReservePx
        : hud.touchBottomReservePx;
  return {
    w: rect.width,
    h: rect.height,
    insets: {
      top: safe.top + (touch ? touchTop : compact ? hud.compactTopReservePx : hud.topReservePx),
      right: safe.right,
      bottom:
        safe.bottom +
        (touch ? touchBottom : compact ? hud.compactBottomReservePx : hud.bottomReservePx),
      left: safe.left,
    },
  };
}
