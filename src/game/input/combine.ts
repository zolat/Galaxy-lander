import { inputThrottle, inputTurn, packInput } from '../../core/lander';

/**
 * The keys beside a touch or mouse scheme: a turn key held wins the turn, and the throttle is the
 * larger of the two. Both inputs are packed (core/lander.ts).
 */
export function combineInputs(keys: number, scheme: number): number {
  const keyTurn = inputTurn(keys);
  const turn = keyTurn !== 0 ? keyTurn : inputTurn(scheme);
  return packInput(turn, Math.max(inputThrottle(keys), inputThrottle(scheme)));
}
