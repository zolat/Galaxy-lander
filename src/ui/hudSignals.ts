import { batch, signal, type Signal } from '@preact/signals';

/**
 * The only place the HUD model becomes signals (lifted from Planet Golf). The game writes a plain
 * record of primitives once a frame; the app pushes it here, and each component reads only the
 * fields it shows, so a field that did not change re-renders nothing.
 */
export type Signals<T> = { readonly [K in keyof T]: Signal<T[K]> };

/**
 * One signal per key, each starting at `initial[key]`. Throws RangeError for a key that is not
 * an own field of `initial`: a signal of undefined would hide a renamed field until a component
 * printed it.
 */
export function createSignals<T extends object>(
  initial: T,
  keys: readonly (keyof T)[],
): Signals<T> {
  const out: Partial<Record<keyof T, Signal<unknown>>> = {};
  for (const key of keys) {
    if (!Object.hasOwn(initial, key)) {
      throw new RangeError(`createSignals: ${String(key)} is not a field of the initial record`);
    }
    out[key] = signal(initial[key]);
  }
  return Object.freeze(out) as Signals<T>;
}

/**
 * Writes every listed field of `model` into its signal inside one batch, so the components that
 * read several fields run once for the frame. A signal set to an equal primitive does not
 * notify, so an unchanged model costs nothing downstream.
 */
export function pushSignals<T extends object>(
  sig: Signals<T>,
  model: T,
  keys: readonly (keyof T)[],
): void {
  batch(() => {
    for (const key of keys) sig[key].value = model[key];
  });
}
