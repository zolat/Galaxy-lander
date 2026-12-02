import { describe, expect, it } from 'vitest';
import { HUD_KEYS, createHudModel } from '../../src/game/hudModel';
import { DEV_KEYS } from '../../src/game/types';
import {
  CHIP_KEYS,
  KNOB_STRINGS,
  SURFACE_STRINGS,
  TOAST_KEYS,
  speed,
  whole,
} from '../../src/ui/format';
import { SURFACE_KEYS } from '../../src/core/types';

describe('the HUD numbers', () => {
  it('writes whole numbers with no minus sign on a zero', () => {
    expect(whole(41.4)).toBe('41');
    expect(whole(-0.3)).toBe('0');
    expect(whole(Number.NaN)).toBe('0');
  });

  it('keeps one decimal under 10, so a near miss reads as one', () => {
    expect(speed(9.96)).toBe('10.0');
    expect(speed(3.14)).toBe('3.1');
    expect(speed(-0.04)).toBe('0.0');
    expect(speed(-4.26)).toBe('-4.3');
    expect(speed(28)).toBe('28');
    expect(speed(Infinity)).toBe('0');
  });
});

describe('the HUD tables', () => {
  it('names every surface, every dev knob and the zoom', () => {
    expect(Object.keys(SURFACE_STRINGS).sort()).toEqual([...SURFACE_KEYS].sort());
    expect(Object.keys(KNOB_STRINGS).sort()).toEqual([...DEV_KEYS, 'zoom'].sort());
  });

  it('has a string for every toast but none, and every chip but none', () => {
    for (const [id, key] of Object.entries(TOAST_KEYS)) expect(key === null).toBe(id === 'none');
    for (const [id, key] of Object.entries(CHIP_KEYS)) expect(key === null).toBe(id === 'none');
  });

  it('lists every field of the HUD model once', () => {
    expect([...HUD_KEYS].sort()).toEqual(Object.keys(createHudModel()).sort());
  });
});
