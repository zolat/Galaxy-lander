/**
 * The Tuning panel's sliders (docs/05, the Tuning panel; docs/07, Step 1): the dev multipliers
 * and the camera's zoom multiplier, with their ranges. Each multiplier must stay inside the
 * config's `limits.devMax` (4), which `resolveTuning` holds; gravity and fuel may not reach 0 here,
 * since neither is worth flying at 0.
 */
import type { Feel } from '../core/feel';
import type { KnobDef } from './types';

export function knobDefs(feel: Feel): readonly KnobDef[] {
  return Object.freeze<KnobDef[]>([
    { id: 'gravity', min: 0.1, max: 3, step: 0.05 },
    { id: 'thrust', min: 0.25, max: 3, step: 0.05 },
    { id: 'turn', min: 0.25, max: 3, step: 0.05 },
    { id: 'fuel', min: 0.25, max: 4, step: 0.25 },
    { id: 'limits', min: 0.25, max: 3, step: 0.05 },
    { id: 'preview', min: 0.25, max: 4, step: 0.25 },
    { id: 'zoom', min: feel.camera.manualMin, max: feel.camera.manualMax, step: 0.05 },
  ]);
}
