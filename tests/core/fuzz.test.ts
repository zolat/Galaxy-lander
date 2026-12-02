import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../src/core/config';
import { Outcome, OUTCOME_KEYS } from '../../src/core/flight';
import { DEFAULT_FUZZ, fuzzCase, fuzzSystem } from '../../src/core/fuzz';
import { compileFile, SYSTEM_FILES } from './helpers';

/*
 * The fuzz (docs/03, "How it is tested"): seeded random inputs for 120 s a case, half from a pad
 * and half from random states in the air, on the home system and both fixtures. Every flight ends
 * landed, wrecked, in a true orbit or escaping, with no NaN and no failsafe recovery.
 */

const CASES = 160;

describe('the fuzz', () => {
  it.each(SYSTEM_FILES)('ends every flight on %s', (file) => {
    const system = compileFile(file);
    const report = fuzzSystem(system, DEFAULT_TUNING, { ...DEFAULT_FUZZ, cases: CASES, seed: 7 });
    const tally = Object.fromEntries(
      [...report.outcomes].flatMap((n, i) => (n > 0 ? [[OUTCOME_KEYS[i], n]] : [])),
    );
    expect(report.flights + report.skipped).toBe(CASES);
    expect(report.skipped).toBe(0);
    expect(report.recoveries).toBe(0);
    expect(report.outcomes[Outcome.nan]).toBe(0);
    expect(report.outcomes[Outcome.timeout], JSON.stringify(tally)).toBe(0);
    expect(report.overspeed).toBe(0);
    expect(report.worst).toEqual([]);
    // The flights do end in more than one way: this is not a fuzz of landers that all crash.
    expect(report.outcomes[Outcome.crashed]).toBeGreaterThan(0);
    expect(report.outcomes[Outcome.escaping]).toBeGreaterThan(0);
  });

  it('makes each case from its index alone', () => {
    const system = compileFile(SYSTEM_FILES[0]);
    const options = { ...DEFAULT_FUZZ, seed: 3 };
    const a = fuzzCase(system, DEFAULT_TUNING, options, 17);
    const b = fuzzCase(system, DEFAULT_TUNING, options, 17);
    const c = fuzzCase(system, DEFAULT_TUNING, options, 18);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });
});
