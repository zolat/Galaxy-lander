import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../src/core/config';
import {
  copyLander,
  createLander,
  INPUT_NONE,
  inputThrottle,
  inputTurn,
  landerParts,
  packInput,
} from '../../src/core/lander';
import { Status } from '../../src/core/types';
import { landerDiff } from '../helpers/lander';

describe('the input', () => {
  it('packs every turn and throttle into one whole number and unpacks it again', () => {
    const seen = new Set<number>();
    for (let turn = -8; turn <= 8; turn++) {
      for (let throttle = 0; throttle <= 8; throttle++) {
        const input = packInput(turn, throttle);
        expect(Number.isInteger(input)).toBe(true);
        expect(inputTurn(input)).toBe(turn);
        expect(inputThrottle(input)).toBe(throttle);
        seen.add(input);
      }
    }
    expect(seen.size).toBe(17 * 9);
  });

  it('makes the engine off with no turn 0', () => {
    expect(INPUT_NONE).toBe(0);
    expect(packInput(0, 0)).toBe(INPUT_NONE);
    expect(inputTurn(INPUT_NONE)).toBe(0);
    expect(inputThrottle(INPUT_NONE)).toBe(0);
  });

  it.each([
    [9, 0],
    [-9, 0],
    [0, 9],
    [0, -1],
    [0.5, 0],
    [0, 2.5],
    [Number.NaN, 0],
  ])('refuses a turn of %d with a throttle of %d', (turn, throttle) => {
    expect(() => packInput(turn, throttle)).toThrow(RangeError);
  });

  it('reads an input it could not have made as the nearest it could', () => {
    // A throttle field of 15 and turn fields far past 8 either way.
    expect(inputThrottle(15)).toBe(8);
    expect(inputTurn(40 * 16)).toBe(8);
    expect(inputTurn(-40 * 16)).toBe(-8);
  });
});

describe('the lander record', () => {
  it('starts flying, empty and touching nothing', () => {
    const lander = createLander();
    expect(lander.status).toBe(Status.flying);
    expect(lander.fuel).toBe(0);
    expect(lander.body).toBe(-1);
    expect(lander.pad).toBe(-1);
    expect(lander.dominant).toBe(-1);
    expect(lander.recoveries).toBe(0);
  });

  it('copies every field', () => {
    const from = createLander();
    let n = 1;
    for (const key of Object.keys(from) as (keyof typeof from)[]) {
      (from as unknown as Record<string, number>)[key] = n * 1.5;
      n += 1;
    }
    const to = createLander();
    copyLander(to, from);
    expect(landerDiff(to, from)).toEqual([]);
  });
});

describe('landerParts', () => {
  const tuning = DEFAULT_TUNING;
  const parts = new Float64Array(6);

  it('puts the feet below the centre and either side, upright on screen', () => {
    const lander = createLander();
    lander.x = 100;
    lander.y = 50;
    lander.heading = -Math.PI / 2;
    landerParts(lander, tuning, parts);
    expect(parts[0]).toBe(100);
    expect(parts[1]).toBe(50);
    // Up is -y on screen, so the feet are at +y, the left foot at -x.
    expect(parts[2]).toBeCloseTo(100 - tuning.footX, 12);
    expect(parts[3]).toBeCloseTo(50 + tuning.footY, 12);
    expect(parts[4]).toBeCloseTo(100 + tuning.footX, 12);
    expect(parts[5]).toBeCloseTo(50 + tuning.footY, 12);
  });

  it('turns the feet with the heading, clockwise for a positive angle', () => {
    const lander = createLander();
    // Up along +x: the lander lies on its side with its feet to the left of the centre, the
    // left foot above (at -y) and the right foot below.
    lander.heading = 0;
    landerParts(lander, tuning, parts);
    expect(parts[2]).toBeCloseTo(-tuning.footY, 12);
    expect(parts[3]).toBeCloseTo(-tuning.footX, 12);
    expect(parts[4]).toBeCloseTo(-tuning.footY, 12);
    expect(parts[5]).toBeCloseTo(tuning.footX, 12);
  });

  it('keeps every part within the reach of the centre', () => {
    const lander = createLander();
    for (let k = 0; k < 64; k++) {
      lander.heading = (k / 64) * 2 * Math.PI - Math.PI;
      landerParts(lander, tuning, parts);
      for (const f of [2, 4]) {
        expect(Math.hypot(parts[f], parts[f + 1]) + tuning.footR).toBeLessThanOrEqual(
          tuning.reach + 1e-12,
        );
      }
    }
  });
});
