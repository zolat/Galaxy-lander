/**
 * The Tuning panel's values. In step 1 they live in the game alone, in memory, and go with the
 * page: the save (step 4) keeps them. This reads them for the panel.
 */
import type { Game } from '../game/game';
import { knobDefs } from '../game/tunables';
import type { KnobId } from '../game/types';
import type { DevSnapshot } from '../ui/actions';

/** Each slider's definition and its value now. */
export function devSnapshot(g: Game): DevSnapshot {
  const values: Record<KnobId, number> = {
    gravity: g.dev.gravity,
    thrust: g.dev.thrust,
    turn: g.dev.turn,
    fuel: g.dev.fuel,
    limits: g.dev.limits,
    preview: g.dev.preview,
    zoom: g.camera.manual,
  };
  return Object.freeze({
    knobs: knobDefs(g.feel),
    values: Object.freeze(values),
    settings: g.settings,
  });
}
