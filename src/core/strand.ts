/**
 * The strand watch (docs/03, "Stranded"): when the player can do nothing more, the game offers the
 * respawn. Planet Golf's watch, changed to read a lander. With the tank empty, a closed orbit for
 * `stranded.closedOrbit` seconds or `stranded.airborne` seconds in the air latches `stranded`. A
 * lander landed with an empty tank anywhere but on a pad, which would have refilled it, is
 * stranded at once. A lander in a closed orbit with fuel left is not stranded: after
 * `stranded.orbitHint` seconds of it, `orbitAdvice` says so, and the HUD can suggest a burn.
 *
 * It lives in core, not in src/game, so tools and tests can count strands. It reads only what the
 * step and the game already keep (the lander and the `OrbitInfo` the game fills each flying tick),
 * and the per-tick function allocates nothing.
 */
import type { Config } from './config';
import type { OrbitInfo } from './orbit';
import { Status } from './types';
import type { Lander } from './types';

/** CONFIG.stranded in ticks of the fixed step. */
export interface StrandLimits {
  readonly closedTicks: number;
  readonly airborneTicks: number;
  readonly orbitHintTicks: number;
}

/** One flight's counters. The game owns one and clears it whenever the lander lands or respawns. */
export interface StrandWatch {
  /** Ticks in a row in a closed orbit with an empty tank. */
  closedTicks: number;
  /** Ticks in a row in the air (no contact) with an empty tank. */
  emptyAirTicks: number;
  /** Ticks in a row in a closed orbit with fuel left. */
  orbitTicks: number;
  // OPEN: stranded latches for the flight, so the offer does not flicker when a moon nudges the
  // orbit; both counters run only while the tank is empty, as in Planet Golf.
  /** Latched until clearStrandWatch. */
  stranded: boolean;
}

/** Seconds to whole ticks, never fewer than one. */
function ticksOf(seconds: number, h: number): number {
  return Math.max(1, Math.round(seconds / h));
}

export function strandLimits(cfg: Config['stranded'], h: number): StrandLimits {
  return Object.freeze({
    closedTicks: ticksOf(cfg.closedOrbit, h),
    airborneTicks: ticksOf(cfg.airborne, h),
    orbitHintTicks: ticksOf(cfg.orbitHint, h),
  });
}

export function createStrandWatch(): StrandWatch {
  return { closedTicks: 0, emptyAirTicks: 0, orbitTicks: 0, stranded: false };
}

export function clearStrandWatch(w: StrandWatch): void {
  w.closedTicks = 0;
  w.emptyAirTicks = 0;
  w.orbitTicks = 0;
  w.stranded = false;
}

/**
 * Advances the watch by one tick and returns true on the one tick the flag latches. Called after
 * the game has filled `orbit` for this tick; `orbitValid` is what `orbitInfo` returned. A wreck
 * is never stranded: it respawns anyway. Allocates nothing.
 */
export function strandTick(
  w: StrandWatch,
  lander: Lander,
  orbit: OrbitInfo,
  orbitValid: boolean,
  lim: StrandLimits,
): boolean {
  const empty = lander.fuel === 0;
  if (lander.status === Status.landed) {
    w.closedTicks = 0;
    w.emptyAirTicks = 0;
    w.orbitTicks = 0;
    if (w.stranded || !empty || lander.pad >= 0) return false;
    w.stranded = true;
    return true;
  }
  if (lander.status !== Status.flying) {
    w.closedTicks = 0;
    w.emptyAirTicks = 0;
    w.orbitTicks = 0;
    return false;
  }
  // Touching the ground is not an orbit, whatever the two-body readout says.
  const airborne = lander.airTicks > 0;
  const closed = orbitValid && orbit.closed && airborne;
  w.closedTicks = closed && empty ? w.closedTicks + 1 : 0;
  w.emptyAirTicks = empty && airborne ? w.emptyAirTicks + 1 : 0;
  w.orbitTicks = closed && !empty ? w.orbitTicks + 1 : 0;
  if (w.stranded) return false;
  if (w.closedTicks >= lim.closedTicks || w.emptyAirTicks >= lim.airborneTicks) {
    w.stranded = true;
    return true;
  }
  return false;
}

/**
 * True while the lander has sat in a closed orbit with fuel left long enough to be told to burn.
 * It does not latch: it goes on the tick a burn (or a moon) opens the orbit.
 */
export function orbitAdvice(w: StrandWatch, lim: StrandLimits): boolean {
  return w.orbitTicks >= lim.orbitHintTicks;
}
