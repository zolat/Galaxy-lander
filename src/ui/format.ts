/**
 * How the HUD writes its numbers and which string each id shows. No words of its own: the words
 * are ui/strings.ts's.
 */
import type { ChipId, SurfaceName, ToastId } from '../game/hudModel';
import type { KnobId } from '../game/types';
import type { StringKey } from './strings';

/** A speed or a height as the HUD shows it: whole units, with no minus sign on a zero. */
export function whole(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const r = Math.round(n);
  return String(r === 0 ? 0 : r);
}

/** A speed into the ground: one decimal under 10, whole above, so the last metres read finely. */
export function speed(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (Math.abs(n) >= 10) return whole(n);
  const r = Math.round(n * 10) / 10;
  return (r === 0 ? 0 : r).toFixed(1);
}

/** The string each toast shows, null for none. */
export const TOAST_KEYS: Readonly<Record<ToastId, StringKey | null>> = Object.freeze({
  none: null,
  landed: 'toast.landed',
  perfect: 'toast.perfect',
  tooFast: 'toast.tooFast',
  sideways: 'toast.sideways',
  tilted: 'toast.tilted',
  spinning: 'toast.spinning',
  steep: 'toast.steep',
  hull: 'toast.hull',
  crashed: 'toast.crashed',
  water: 'toast.water',
  lava: 'toast.lava',
  sun: 'toast.sun',
  blackhole: 'toast.blackhole',
});

/** The toasts that are good news, drawn in mint; the rest are a wreck's, in coral. */
export function goodToast(id: ToastId): boolean {
  return id === 'landed' || id === 'perfect';
}

/** The status chip's string, null for no chip. */
export const CHIP_KEYS: Readonly<Record<ChipId, StringKey | null>> = Object.freeze({
  none: null,
  landed: 'status.landed',
  suborbital: 'status.suborbital',
  orbit: 'status.orbit',
  escaping: 'status.escaping',
});

export const SURFACE_STRINGS: Readonly<Record<SurfaceName, StringKey>> = Object.freeze({
  pad: 'surface.pad',
  rock: 'surface.rock',
  dust: 'surface.dust',
  ice: 'surface.ice',
  rubber: 'surface.rubber',
  water: 'surface.water',
  lava: 'surface.lava',
});

export const KNOB_STRINGS: Readonly<Record<KnobId, StringKey>> = Object.freeze({
  gravity: 'knob.gravity',
  thrust: 'knob.thrust',
  turn: 'knob.turn',
  fuel: 'knob.fuel',
  limits: 'knob.limits',
  preview: 'knob.preview',
  zoom: 'knob.zoom',
});
