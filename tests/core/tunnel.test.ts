import { describe, expect, it } from 'vitest';
import { CONFIG, DEFAULT_TUNING } from '../../src/core/config';
import { ContactKind, createContactQuery, queryTerrain } from '../../src/core/collide';
import { createLander, landerParts, packInput } from '../../src/core/lander';
import { Status } from '../../src/core/types';
import { speedBound } from '../../src/core/validate';
import { advance, createWorld } from '../../src/core/world';
import { createJourney } from '../../src/core/journey';
import { approach, compileFile, SYSTEM_FILES } from './helpers';

/*
 * No lander tunnels (docs/03, "Why it cannot tunnel"). Landers are thrown at every planet of the
 * home and fixture systems from every side, at every heading, spinning either way at the full
 * rate or not at all, from a crawl up to the system's speed bound, straight down and at a slant.
 * After every tick no disc's centre may be under the ground, and the query's radial failsafe,
 * which answers only for a centre under the ground, must never have run.
 */

const ANGLES = 40;
const HEADINGS = 6;
const INCIDENCES = [0, 1.1, -1.1];
const SPINS = [-1, 0, 1];
/** Ticks a throw may fly before it is called finished, whatever it is doing. */
const MAX_TICKS = 300;

describe('no lander tunnels', () => {
  it.each(SYSTEM_FILES)('through any planet of %s', (file) => {
    const tuning = DEFAULT_TUNING;
    const system = compileFile(file);
    const start = createWorld(system, tuning);
    const speeds = [25, 150, 450, speedBound(system, CONFIG)];
    const parts = new Float64Array(6);
    const q = createContactQuery();
    const journey = createJourney();
    let throws = 0;
    let touched = 0;
    for (const p of system.planets) {
      const terrain = system.bodies[p].terrain;
      if (terrain === null) continue;
      for (let a = 0; a < ANGLES; a++) {
        const angle = ((a + 0.37) / ANGLES) * 2 * Math.PI;
        for (const incidence of INCIDENCES) {
          for (const speed of speeds) {
            const from = approach(system, start.bodies, p, {
              angle,
              incidence,
              speed,
              back: tuning.reach + 2,
            });
            for (let hd = 0; hd < HEADINGS; hd++) {
              for (const spin of SPINS) {
                const world = createWorld(system, tuning);
                const lander = createLander();
                Object.assign(lander, from, {
                  heading: (hd / HEADINGS) * 2 * Math.PI - Math.PI,
                  spin: spin * tuning.turnRate,
                });
                const input = packInput(spin * 8, 0);
                throws += 1;
                for (let t = 0; t < MAX_TICKS && lander.status === Status.flying; t++) {
                  advance(world, lander, journey, input, null);
                  // Every disc's centre stays out of the ground, after every tick.
                  landerParts(lander, tuning, parts);
                  const k = 4 * p;
                  for (let d = 0; d < 3; d++) {
                    q.px = parts[2 * d] - world.bodies[k];
                    q.py = parts[2 * d + 1] - world.bodies[k + 1];
                    q.r = d === 0 ? tuning.hullR : tuning.footR;
                    if (queryTerrain(terrain, tuning, q) !== ContactKind.none && q.deep) {
                      throw new Error(
                        `${file}: disc ${d} under the ground of body ${p} at tick ${t} of a throw ` +
                          `at angle ${angle}, incidence ${incidence}, speed ${speed}, heading ` +
                          `${lander.heading}, spin ${spin}`,
                      );
                    }
                  }
                }
                if (lander.body === p) touched += 1;
                if (lander.recoveries !== 0) {
                  throw new Error(`${file}: the failsafe ran on body ${p} at speed ${speed}`);
                }
              }
            }
          }
        }
      }
    }
    expect(throws).toBe(
      system.planets.length * ANGLES * INCIDENCES.length * speeds.length * HEADINGS * SPINS.length,
    );
    // The throws reach the ground: this is not a test of landers that miss.
    expect(touched).toBeGreaterThan(0.9 * throws);
  });
});
