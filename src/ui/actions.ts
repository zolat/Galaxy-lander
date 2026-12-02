import type { Command, KeySample, KnobDef, KnobId, Settings } from '../game/types';

/** What the Tuning panel shows: each slider and its value now. */
export interface DevSnapshot {
  readonly knobs: readonly KnobDef[];
  readonly values: Readonly<Record<KnobId, number>>;
  readonly settings: Settings;
}

/**
 * What the HUD may do, given by the app: send a command onto the frame's queue (applied at the
 * next frame start, never in a handler), and read the Tuning panel's values.
 */
export interface HudActions {
  send(cmd: Command): void;
  /** A key sample, as if the keyboard had sent it: the on-screen touch keys' way in. */
  key(sample: KeySample): void;
  devSnapshot(): DevSnapshot;
}
