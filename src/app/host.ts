/**
 * What the page plays: the home system compiled and validated, and a game on it with the lander
 * landed on its home pad (`pads[0]`).
 */
import { createGame } from '../game/game';
import type { Game } from '../game/game';
import type { Viewport } from '../game/types';
import type { System } from '../core/types';
import { compileSystemById, HOME_SYSTEM_ID } from './systems';

export interface Host {
  readonly system: System;
  readonly game: Game;
}

/** Loads the home system (throws, naming every error, when it does not load) and starts a game. */
export function createHost(viewport: Viewport, systemId: string = HOME_SYSTEM_ID): Host {
  const system = compileSystemById(systemId);
  const game = createGame({ system, viewport });
  return { system, game };
}
