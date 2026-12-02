import { describe, expect, it } from 'vitest';
import {
  CONFIG,
  configHash,
  DEFAULT_DEV,
  DEFAULT_TUNING,
  deriveConfig,
  PHYSICS_STEP_SECONDS,
  resolveTuning,
} from '../../src/core/config';
import type { ConfigPatch, DevTuning, Tuning } from '../../src/core/config';
import { LOOP, RENDER } from '../../src/core/feel';
import { DEG } from '../../src/core/maths';
import { hashString } from '../../src/core/rng';
import { Surface, SURFACE_COUNT, SURFACE_KEYS } from '../../src/core/types';

/** Every object and array reachable from `value`, each with the path that leads to it. */
const containersIn = (value: unknown, path: string): [path: string, container: object][] => {
  if (typeof value !== 'object' || value === null) return [];
  return [
    [path, value],
    ...Object.entries(value).flatMap(([key, child]) => containersIn(child, `${path}.${key}`)),
  ];
};

/** Every value in `value` that is not an object or an array. */
const leavesIn = (value: unknown): unknown[] =>
  typeof value === 'object' && value !== null ? Object.values(value).flatMap(leavesIn) : [value];

/** A patch that sets one key of one group. */
const patchOf = (group: string, key: string, value: unknown): ConfigPatch =>
  ({ [group]: { [key]: value } }) as ConfigPatch;

/** A tuning table as a plain list, or null for a field that is a single value. */
const asList = (value: unknown): unknown[] | null => {
  if (Array.isArray(value)) return value;
  return value instanceof Float64Array ? Array.from(value) : null;
};

const sameValue = (a: unknown, b: unknown): boolean => {
  const listA = asList(a);
  const listB = asList(b);
  if (listA === null || listB === null) return Object.is(a, b);
  return listA.length === listB.length && listA.every((item, i) => Object.is(item, listB[i]));
};

/** The fields of `tuning` that differ from the default tuning, apart from the hash. */
const changedFrom = (tuning: Tuning): string[] => {
  const defaults: Record<string, unknown> = { ...DEFAULT_TUNING };
  return Object.entries(tuning)
    .filter(([field, value]) => field !== 'configHash' && !sameValue(value, defaults[field]))
    .map(([field]) => field)
    .sort();
};

describe('core config', () => {
  it('uses a fixed step of 1/120 s', () => {
    expect(PHYSICS_STEP_SECONDS).toBe(1 / 120);
    expect(PHYSICS_STEP_SECONDS).toBe(CONFIG.sim.h);
  });

  describe('CONFIG', () => {
    it('is deeply frozen', () => {
      const containers = containersIn(CONFIG, 'CONFIG');
      // The 19 groups and the 5 landing rows, so the walk went all the way down.
      expect(containers.length).toBe(1 + 19 + 5);
      for (const [path, container] of containers) {
        expect(Object.isFrozen(container), path).toBe(true);
      }
    });

    it('throws on an attempt to change it, at any depth', () => {
      const writable = CONFIG as unknown as {
        sim: { h: number };
        landing: { ice: { vt: number } };
        extra?: unknown;
      };
      expect(() => {
        writable.sim.h = 1;
      }).toThrow(TypeError);
      expect(() => {
        writable.landing.ice.vt = 2;
      }).toThrow(TypeError);
      expect(() => {
        writable.extra = {};
      }).toThrow(TypeError);
      expect(CONFIG.sim.h).toBe(1 / 120);
      expect(CONFIG.landing.ice.vt).toBe(4);
    });

    it('has its 19 groups in their order, which the config hash depends on', () => {
      expect(Object.keys(CONFIG)).toEqual([
        ...['sim', 'lander', 'landing', 'pad', 'journey', 'gravity', 'contact', 'hazard'],
        ...['wormhole', 'preview', 'orbit', 'stranded', 'events', 'eps', 'terrain', 'view'],
        ...['limits', 'validate', 'dev'],
      ]);
    });

    it('has a landing row for each solid surface and none for the liquids', () => {
      const solid = SURFACE_KEYS.filter((key) => key !== 'water' && key !== 'lava');
      const rows = Object.keys(CONFIG.landing).filter(
        (key) => typeof (CONFIG.landing as Record<string, unknown>)[key] === 'object',
      );
      expect(rows).toEqual(solid);
      for (const key of solid) {
        const row = CONFIG.landing[key as keyof typeof CONFIG.landing];
        expect(Object.keys(row as object)).toEqual(['vn', 'vt', 'tilt', 'spin']);
      }
    });

    it("holds docs/03's first guesses for the lander and the landing rule", () => {
      expect(CONFIG.lander).toEqual({
        hullRadius: 5,
        footRadius: 3,
        footX: 8,
        footY: 9,
        thrust: 150,
        turnRate: 200,
        turnAccel: 2400,
        fuel: 5,
      });
      expect(CONFIG.landing).toEqual({
        pad: { vn: 28, vt: 16, tilt: 14, spin: 90 },
        rock: { vn: 22, vt: 12, tilt: 12, spin: 90 },
        dust: { vn: 36, vt: 20, tilt: 14, spin: 90 },
        ice: { vn: 24, vt: 4, tilt: 12, spin: 90 },
        rubber: { vn: 22, vt: 12, tilt: 12, spin: 90 },
        maxSlope: 20,
        rubberBounce: 0.9,
        rubberMin: 10,
      });
      expect(CONFIG.pad).toEqual({ halfWidth: 22 });
      expect(CONFIG.journey).toEqual({ respawnTicks: 180 });
    });

    it('holds only finite numbers, booleans and strings, so its JSON loses nothing', () => {
      const leaves = leavesIn(CONFIG);
      expect(leaves.length).toBeGreaterThanOrEqual(120);
      for (const leaf of leaves) {
        if (typeof leaf === 'number') expect(Number.isFinite(leaf)).toBe(true);
        else expect(['boolean', 'string']).toContain(typeof leaf);
      }
      expect(JSON.parse(JSON.stringify(CONFIG))).toEqual(CONFIG);
    });

    it('keeps display and loop numbers out, in feel.ts, so they cannot change the config hash', () => {
      expect(RENDER.maxDevicePixelRatio).toBe(2.5);
      expect(Object.isFrozen(RENDER)).toBe(true);
      expect(Object.isFrozen(LOOP)).toBe(true);
      expect(Object.keys(CONFIG)).not.toContain('render');
      expect(JSON.stringify(CONFIG)).not.toContain('maxDevicePixelRatio');
      expect(JSON.stringify(CONFIG)).not.toContain('maxFrameSeconds');
    });
  });

  describe('deriveConfig', () => {
    it('gives a new deep-frozen config with the change, and leaves the base alone', () => {
      const derived = deriveConfig(CONFIG, { lander: { thrust: 200 }, pad: { halfWidth: 30 } });

      expect(derived.lander.thrust).toBe(200);
      expect(derived.pad.halfWidth).toBe(30);
      expect(CONFIG.lander.thrust).toBe(150);
      expect(CONFIG.pad.halfWidth).toBe(22);
      for (const [path, container] of containersIn(derived, 'derived')) {
        expect(Object.isFrozen(container), path).toBe(true);
      }
    });

    it('merges a group one level deep, so the keys a patch does not name keep their values', () => {
      const derived = deriveConfig(CONFIG, { lander: { thrust: 200 }, pad: { halfWidth: 30 } });
      expect(derived).toEqual({
        ...CONFIG,
        lander: { ...CONFIG.lander, thrust: 200 },
        pad: { ...CONFIG.pad, halfWidth: 30 },
      });
      expect(Object.keys(derived)).toEqual(Object.keys(CONFIG));
      expect(Object.keys(derived.lander)).toEqual(Object.keys(CONFIG.lander));
    });

    it('replaces a nested value whole', () => {
      const derived = deriveConfig(CONFIG, {
        landing: { ice: { vn: 30, vt: 5, tilt: 10, spin: 80 } },
      });
      expect(derived.landing.ice).toEqual({ vn: 30, vt: 5, tilt: 10, spin: 80 });
      expect(derived.landing.rock).toEqual(CONFIG.landing.rock);
    });

    it('with an empty patch gives an equal config that shares nothing with the base', () => {
      const copy = deriveConfig(CONFIG, {});
      expect(copy).toEqual(CONFIG);
      expect(copy).not.toBe(CONFIG);
      expect(copy.sim).not.toBe(CONFIG.sim);
      expect(copy.landing.ice).not.toBe(CONFIG.landing.ice);
    });

    it('neither keeps nor freezes what the caller passed', () => {
      const row = { vn: 30, vt: 5, tilt: 10, spin: 80 };
      const derived = deriveConfig(CONFIG, { landing: { ice: row } });

      expect(Object.isFrozen(row)).toBe(false);
      row.vn = 0;
      expect(derived.landing.ice.vn).toBe(30);
    });

    it('derives from a derived config', () => {
      const first = deriveConfig(CONFIG, { sim: { h: 1 / 240 } });
      const second = deriveConfig(first, { sim: { maxSubMoves: 48 } });
      expect(second.sim).toEqual({ h: 1 / 240, maxSubMoves: 48, maxBodies: 16 });
      expect(first.sim.maxSubMoves).toBe(32);
    });

    it('leaves a key set to undefined as it was', () => {
      const derived = deriveConfig(CONFIG, { lander: { thrust: undefined, fuel: 2 } });
      expect(derived.lander).toEqual({ ...CONFIG.lander, fuel: 2 });
    });

    it('refuses a group or a key the config does not have', () => {
      expect(() => deriveConfig(CONFIG, patchOf('landers', 'thrust', 1))).toThrow(RangeError);
      expect(() => deriveConfig(CONFIG, patchOf('lander', 'thurst', 1))).toThrow(RangeError);
      expect(() => deriveConfig(CONFIG, patchOf('lander', 'thurst', 1))).toThrow('thurst');
    });

    it('refuses a group named after something every object inherits, and writes nothing to it', () => {
      // A patch read from JSON can carry "__proto__" as a key of its own. Looking that name up
      // on a plain object finds Object.prototype, and merging into it would change every object.
      const hostile = JSON.parse('{"__proto__": {"toString": 1}}') as ConfigPatch;
      expect(Object.keys(hostile)).toEqual(['__proto__']);
      const toString = Object.prototype.toString;
      try {
        expect(() => deriveConfig(CONFIG, hostile)).toThrow(RangeError);
        expect(Object.prototype.toString).toBe(toString);
      } finally {
        // So a failure here does not take the rest of the run down with it.
        Object.defineProperty(Object.prototype, 'toString', { value: toString });
      }
      for (const group of ['constructor', 'toString', 'hasOwnProperty']) {
        expect(() => deriveConfig(CONFIG, { [group]: {} } as ConfigPatch)).toThrow(RangeError);
      }
    });
  });

  describe('configHash', () => {
    it('is eight lowercase hex digits of hashString(JSON.stringify(config))', () => {
      const hash = configHash(CONFIG);
      expect(hash).toMatch(/^[0-9a-f]{8}$/);
      expect(Number.parseInt(hash, 16)).toBe(hashString(JSON.stringify(CONFIG)));
    });

    it('keeps its leading zeros', () => {
      const hashes = Array.from({ length: 200 }, (_unused, n) =>
        configHash(deriveConfig(CONFIG, { events: { capacity: n } })),
      );
      for (const hash of hashes) expect(hash).toMatch(/^[0-9a-f]{8}$/);
      // About one hash in sixteen starts with a zero, and it has to keep it.
      expect(hashes.filter((hash) => hash.startsWith('0')).length).toBeGreaterThan(0);
    });

    it('is stable: the same values give the same hash, whichever objects hold them', () => {
      expect(configHash(CONFIG)).toBe(configHash(CONFIG));
      expect(configHash(deriveConfig(CONFIG, {}))).toBe(configHash(CONFIG));

      const patch: ConfigPatch = { lander: { thrust: 200 }, landing: { ice: CONFIG.landing.rock } };
      expect(configHash(deriveConfig(CONFIG, patch))).toBe(configHash(deriveConfig(CONFIG, patch)));

      // A change and its undoing lead back to the same hash.
      const there = deriveConfig(CONFIG, { lander: { thrust: 200 } });
      const back = deriveConfig(there, { lander: { thrust: CONFIG.lander.thrust } });
      expect(configHash(back)).toBe(configHash(CONFIG));
    });

    it('changes with any value', () => {
      /** Ways to change one config value: each number, flag, string, list item and row field. */
      const variantsOf = (value: unknown): unknown[] => {
        if (typeof value === 'number') return [value + 1];
        if (typeof value === 'boolean') return [!value];
        if (typeof value === 'string') return [`${value}-changed`];
        if (Array.isArray(value)) {
          const items: unknown[] = value;
          return [
            [...items, 0],
            ...items.flatMap((item, index) =>
              variantsOf(item).map((changed) =>
                items.map((old, i) => (i === index ? changed : old)),
              ),
            ),
          ];
        }
        if (typeof value === 'object' && value !== null) {
          return Object.entries(value).flatMap(([key, item]) =>
            variantsOf(item).map((changed) => ({ ...value, [key]: changed })),
          );
        }
        throw new Error(`unexpected config value ${String(value)}`);
      };

      const base = configHash(CONFIG);
      const unchanged: string[] = [];
      let tried = 0;
      for (const [group, values] of Object.entries(CONFIG)) {
        for (const [key, value] of Object.entries(values)) {
          for (const variant of variantsOf(value)) {
            tried += 1;
            const hash = configHash(deriveConfig(CONFIG, patchOf(group, key, variant)));
            if (hash === base) unchanged.push(`${group}.${key} = ${JSON.stringify(variant)}`);
          }
        }
      }
      // Every leaf of CONFIG was changed once. There are no lists.
      expect(tried).toBe(leavesIn(CONFIG).length);
      expect(unchanged).toEqual([]);
    });
  });

  describe('DEFAULT_DEV', () => {
    it('is every multiplier at 1', () => {
      expect(DEFAULT_DEV).toEqual({
        gravity: 1,
        thrust: 1,
        turn: 1,
        fuel: 1,
        preview: 1,
        limits: 1,
      });
      expect(Object.isFrozen(DEFAULT_DEV)).toBe(true);
    });
  });

  describe('resolveTuning', () => {
    it('turns the default numbers into what the step reads', () => {
      const tuning = resolveTuning();
      // docs/03: a full tank is round(5 * 8 / h) units, 4,800, and 750 u/s of speed change.
      expect(tuning.fuelUnits).toBe(4800);
      expect((tuning.fuelUnits / 8) * tuning.h * tuning.thrust).toBeCloseTo(750, 9);
      expect(tuning.warpSteps).toBe(42);
      expect(tuning.previewSteps).toBe(720);
      expect(tuning.turnRate).toBeCloseTo((200 * Math.PI) / 180, 15);
      expect(tuning.turnAccel).toBeCloseTo((2400 * Math.PI) / 180, 15);
      expect(tuning.maxSlope).toBeCloseTo((20 * Math.PI) / 180, 15);
    });

    it('gives the lander two disc radii, the smallest and largest of them, and its reach', () => {
      const tuning = resolveTuning();
      expect([tuning.hullR, tuning.footR, tuning.footX, tuning.footY]).toEqual([5, 3, 8, 9]);
      expect(tuning.minDiscR).toBe(3);
      expect(tuning.maxDiscR).toBe(5);
      // A foot's centre is hypot(8, 9) u (12.04 u) from the lander's centre, and its edge 3 u
      // beyond. The lander stands 12 u below its centre, 7 u below the hull.
      expect(tuning.reach).toBe(Math.hypot(8, 9) + 3);
      expect(tuning.reach).toBeCloseTo(15.0416, 4);
      expect(tuning.footY + tuning.footR - tuning.hullR).toBe(7);
      // 0.4 of the foot's radius: docs/03's 1.2 u of travel per sub-move.
      expect(tuning.maxTravel).toBeCloseTo(1.2, 15);
    });

    it('takes the reach from the hull when the hull reaches further than the feet', () => {
      // The feet reach 15.04 u, so a hull of 16 u reaches further.
      const tuning = resolveTuning(deriveConfig(CONFIG, { lander: { hullRadius: 16 } }));
      expect(tuning.reach).toBe(16);
      expect(tuning.maxDiscR).toBe(16);
    });

    it('rounds a time to the nearest whole step', () => {
      const warpSteps = (cooldown: number): number =>
        resolveTuning(deriveConfig(CONFIG, { wormhole: { cooldown } })).warpSteps;
      // 36.48 and 35.52 steps of 1/120 s.
      expect(warpSteps(0.304)).toBe(36);
      expect(warpSteps(0.296)).toBe(36);
      expect(warpSteps(0.31)).toBe(37);
    });

    it('defaults to CONFIG and DEFAULT_DEV', () => {
      expect(resolveTuning()).toEqual(DEFAULT_TUNING);
      expect(resolveTuning(CONFIG)).toEqual(DEFAULT_TUNING);
      expect(resolveTuning(CONFIG, DEFAULT_DEV)).toEqual(DEFAULT_TUNING);
    });

    it('is frozen', () => {
      const tuning = resolveTuning();
      expect(Object.isFrozen(tuning)).toBe(true);
      expect(() => {
        (tuning as { gravity: number }).gravity = 2;
      }).toThrow(TypeError);
    });

    it('carries the hash of the config, whatever the dev tuning', () => {
      const config = deriveConfig(CONFIG, { lander: { thrust: 200 } });
      expect(DEFAULT_TUNING.configHash).toBe(configHash(CONFIG));
      expect(resolveTuning(config).configHash).toBe(configHash(config));
      expect(resolveTuning(config).configHash).not.toBe(configHash(CONFIG));
      expect(resolveTuning(CONFIG, { ...DEFAULT_DEV, gravity: 0 }).configHash).toBe(
        configHash(CONFIG),
      );
    });

    /*
     * One row per config key the tuning reads: a patch, and every tuning field that then differs
     * from the default, with its new value. A key wired to the wrong field, or to one field too
     * many, fails its row.
     */
    const WIRING: readonly (readonly [patch: ConfigPatch, changed: Partial<Tuning>])[] = [
      [{ sim: { h: 1 / 240 } }, { h: 1 / 240, fuelUnits: 9600, warpSteps: 84, previewSteps: 1440 }],
      [{ sim: { maxSubMoves: 48 } }, { maxSubMoves: 48 }],
      [{ lander: { hullRadius: 7 } }, { hullR: 7, maxDiscR: 7 }],
      [
        { lander: { footRadius: 2.5 } },
        { footR: 2.5, minDiscR: 2.5, reach: Math.hypot(8, 9) + 2.5, maxTravel: 1 },
      ],
      [{ lander: { footX: 0 } }, { footX: 0, reach: 12 }],
      [{ lander: { footY: 0 } }, { footY: 0, reach: 11 }],
      [{ lander: { thrust: 120 } }, { thrust: 120 }],
      [{ lander: { turnRate: 90 } }, { turnRate: 90 * DEG }],
      [{ lander: { turnAccel: 900 } }, { turnAccel: 900 * DEG }],
      [{ lander: { fuel: 2 } }, { fuelUnits: 1920 }],
      [{ landing: { maxSlope: 30 } }, { maxSlope: 30 * DEG }],
      [{ landing: { rubberBounce: 0.8 } }, { rubberBounce: 0.8 }],
      [{ landing: { rubberMin: 12 } }, { rubberMin: 12 }],
      [{ pad: { halfWidth: 30 } }, { padHalfWidth: 30 }],
      [{ journey: { respawnTicks: 60 } }, { respawnTicks: 60 }],
      [{ contact: { skin: 0.5 } }, { skin: 0.5 }],
      [{ contact: { broadMargin: 2 } }, { broadMargin: 2 }],
      [{ contact: { nearTravelFactor: 4 } }, { nearTravelFactor: 4 }],
      [{ contact: { maxTravelFrac: 0.3 } }, { maxTravel: 0.3 * 3 }],
      [{ contact: { maxRebound: 500 } }, { maxRebound: 500 }],
      [{ wormhole: { radius: 30 } }, { gateR2: 900 }],
      [{ wormhole: { cooldown: 0.5 } }, { warpSteps: 60 }],
      [{ preview: { horizon: 2 } }, { previewSteps: 240 }],
      [{ preview: { sampleEvery: 3 } }, { sampleEvery: 3 }],
      [{ preview: { maxBreaks: 4 } }, { maxBreaks: 4 }],
      [{ orbit: { clearance: 2 } }, { orbitClearance: 2 }],
      [{ eps: { dist2: 1e-10 } }, { epsDist2: 1e-10 }],
      [{ eps: { normal: 1e-5 } }, { epsNormal: 1e-5 }],
      [{ dev: { gravity: 0.5 } }, { gravity: 0.5 }],
    ];

    it.each(WIRING)('reads %j', (patch, changed) => {
      const tuning = resolveTuning(deriveConfig(CONFIG, patch));
      expect(changedFrom(tuning)).toEqual(Object.keys(changed).sort());
      expect(tuning).toMatchObject(changed);
    });

    it('reads every field from some config key', () => {
      const covered = new Set(WIRING.flatMap(([, changed]) => Object.keys(changed)));
      const tables = ['landVn', 'landVt', 'landTilt', 'landSpin', 'configHash'];
      expect([...covered, ...tables].sort()).toEqual(Object.keys(DEFAULT_TUNING).sort());
    });

    it('reads nothing from the groups the step does not use', () => {
      const config = deriveConfig(CONFIG, {
        gravity: { softFrac: 0.4 },
        hazard: { starKillFrac: 0.9 },
        terrain: { sampleSpacing: 3 },
        validate: { bodyGap: 20 },
        stranded: { airborne: 20 },
      });
      expect(changedFrom(resolveTuning(config))).toEqual([]);
    });

    it('lays the landing rows out by SurfaceId, in radians, with the liquids at 0', () => {
      const { landVn, landVt, landTilt, landSpin } = resolveTuning();
      for (const table of [landVn, landVt, landTilt, landSpin]) {
        expect(table).toBeInstanceOf(Float64Array);
        expect(table).toHaveLength(SURFACE_COUNT);
      }
      for (const key of ['pad', 'rock', 'dust', 'ice', 'rubber'] as const) {
        const row = CONFIG.landing[key];
        const id = Surface[key];
        expect([landVn[id], landVt[id], landTilt[id], landSpin[id]]).toEqual([
          row.vn,
          row.vt,
          row.tilt * DEG,
          row.spin * DEG,
        ]);
      }
      for (const id of [Surface.water, Surface.lava]) {
        expect([landVn[id], landVt[id], landTilt[id], landSpin[id]]).toEqual([0, 0, 0, 0]);
      }
      // Spot checks of known values, so the ids are not all shifted together.
      expect(landVt[Surface.ice]).toBe(4);
      expect(landVn[Surface.dust]).toBe(36);
      expect(landVn[Surface.pad]).toBe(28);
    });

    it('reads a changed landing row into that surface alone', () => {
      const config = deriveConfig(CONFIG, {
        landing: { ice: { vn: 30, vt: 5, tilt: 10, spin: 80 } },
      });
      const tuning = resolveTuning(config);
      expect(changedFrom(tuning)).toEqual(['landSpin', 'landTilt', 'landVn', 'landVt']);
      const tables = [
        [tuning.landVn, DEFAULT_TUNING.landVn, 30],
        [tuning.landVt, DEFAULT_TUNING.landVt, 5],
        [tuning.landTilt, DEFAULT_TUNING.landTilt, 10 * DEG],
        [tuning.landSpin, DEFAULT_TUNING.landSpin, 80 * DEG],
      ] as const;
      for (const [table, defaults, value] of tables) {
        for (let id = 0; id < SURFACE_COUNT; id++) {
          expect(table[id]).toBe(id === Surface.ice ? value : defaults[id]);
        }
      }
    });

    it('builds fresh tables for each tuning', () => {
      // Typed arrays cannot be frozen, so two tunings must not share one.
      const a = resolveTuning();
      const b = resolveTuning();
      expect(a.landVn).not.toBe(b.landVn);
      expect(a.landSpin).not.toBe(DEFAULT_TUNING.landSpin);
    });

    describe('dev tuning', () => {
      const withDev = (dev: Partial<DevTuning>): Tuning =>
        resolveTuning(CONFIG, { ...DEFAULT_DEV, ...dev });

      it.each([
        [{ gravity: 0 }, { gravity: 0 }],
        [{ gravity: 2.5 }, { gravity: 2.5 }],
        [{ thrust: 2 }, { thrust: 300 }],
        [{ turn: 0.5 }, { turnRate: 100 * DEG, turnAccel: 1200 * DEG }],
        [{ fuel: 0.5 }, { fuelUnits: 2400 }],
        [{ fuel: 0 }, { fuelUnits: 0 }],
        [{ preview: 2 }, { previewSteps: 1440 }],
        [{ preview: 4 }, { previewSteps: 2880 }],
      ] as const)('%j changes exactly %j', (dev, changed) => {
        const tuning = withDev(dev);
        expect(changedFrom(tuning)).toEqual(Object.keys(changed).sort());
        expect(tuning).toMatchObject(changed);
      });

      it('defaults to what the given config asks for', () => {
        const config = deriveConfig(CONFIG, { dev: { thrust: 2 } });
        const tuning = resolveTuning(config);
        expect(tuning.thrust).toBe(300);
        // An explicit dev tuning wins over the config's defaults.
        expect(resolveTuning(config, DEFAULT_DEV)).toEqual({
          ...DEFAULT_TUNING,
          configHash: configHash(config),
        });
      });
    });

    describe('invariants', () => {
      /** Each way to break each invariant through deriveConfig. */
      const BROKEN: readonly (readonly [invariant: number, patch: ConfigPatch])[] = [
        [1, { contact: { maxConcaveKinkDeg: 70 } }],
        // Past 90 degrees the cosine is negative, so the ratio alone would pass as a small number.
        [1, { contact: { maxConcaveKinkDeg: 90 } }],
        [1, { contact: { maxConcaveKinkDeg: 120 } }],
        [1, { contact: { maxConcaveKinkDeg: 180 } }],
        [1, { contact: { maxTravelFrac: 0.75 } }],
        [1, { landing: { rubberBounce: 1.8 } }],
        [2, { contact: { railTravelMax: 2.1 } }],
        [2, { contact: { skin: -0.5 } }],
        [2, { lander: { footRadius: 2 } }],
        [3, { limits: { atmoDragMax: 40 } }],
        [3, { sim: { h: 1 / 60 } }],
        [5, { sim: { maxBodies: 31 } }],
        [5, { limits: { bodiesMax: 17 } }],
        [5, { sim: { maxBodies: 7 } }],
        [6, { dev: { gravity: -0.1 } }],
        [6, { dev: { gravity: 4.5 } }],
        [6, { dev: { fuel: -0.1 } }],
        [6, { dev: { fuel: 4.5 } }],
        [6, { dev: { thrust: 0 } }],
        [6, { dev: { thrust: 4.5 } }],
        [6, { dev: { turn: 0 } }],
        [6, { dev: { turn: 4.5 } }],
        [6, { dev: { preview: 0 } }],
        [6, { dev: { preview: 4.5 } }],
        [6, { limits: { devMax: 0.5 } }],
        [7, { sim: { h: 0 } }],
        [7, { sim: { h: -1 / 120 } }],
        [7, { sim: { h: Number.NaN } }],
        [8, { lander: { hullRadius: 0 } }],
        [8, { lander: { footRadius: 0 } }],
        [8, { lander: { footX: -1 } }],
        [8, { lander: { footY: -1 } }],
        [8, { lander: { thrust: 0 } }],
        [8, { lander: { turnRate: 0 } }],
        [8, { lander: { turnAccel: 0 } }],
        [8, { lander: { fuel: -1 } }],
        [8, { lander: { fuel: Number.NaN } }],
        [8, { pad: { halfWidth: 0 } }],
        [8, { journey: { respawnTicks: 1.5 } }],
        [8, { journey: { respawnTicks: -1 } }],
        [9, { validate: { speedMargin: 1 } }],
        [9, { validate: { speedMargin: 0.5 } }],
        [9, { lander: { turnRate: 100_000 } }],
      ];

      it('all hold for CONFIG', () => {
        expect(() => resolveTuning()).not.toThrow();
      });

      it.each(BROKEN)('invariant %d throws for %j', (invariant, patch) => {
        const config = deriveConfig(CONFIG, patch);
        expect(() => resolveTuning(config)).toThrow(RangeError);
        // The message names the invariant, so each case is known to break the one it means to.
        expect(() => resolveTuning(config)).toThrow(new RegExp(`invariant ${invariant} `));
      });

      it('has a case for each of the eight (Planet Golf numbered them, and its cup rule 4 is gone)', () => {
        expect([...new Set(BROKEN.map(([invariant]) => invariant))]).toEqual([
          1, 2, 3, 5, 6, 7, 8, 9,
        ]);
      });

      /*
       * Each limit from both sides: a value just inside it resolves, and one just outside breaks
       * the invariant it belongs to. This pins where each threshold sits, not only that there is
       * one.
       */
      const EDGES: readonly (readonly [
        invariant: number,
        inside: ConfigPatch,
        outside: ConfigPatch,
      ])[] = [
        // 0.4 * 1 / cos(kink) reaches 1 at 66.4 degrees.
        [1, { contact: { maxConcaveKinkDeg: 66 } }, { contact: { maxConcaveKinkDeg: 67 } }],
        // maxTravelFrac / cos(45 degrees) reaches 1 at 0.707, but invariant 2 binds first:
        // 3 * frac + 1.5 reaches 3.25 at 0.583.
        [2, { contact: { maxTravelFrac: 0.58 } }, { contact: { maxTravelFrac: 0.59 } }],
        // A rubber bounce over 1 counts: 0.4 * bounce / cos(45 degrees) reaches 1 at 1.768, but
        // 1.2 * bounce + 1.5 reaches 3.25 at 1.458 first.
        [2, { landing: { rubberBounce: 1.45 } }, { landing: { rubberBounce: 1.46 } }],
        // 1.2 + railTravelMax reaches 3.25 at 2.05.
        [2, { contact: { railTravelMax: 2.04 } }, { contact: { railTravelMax: 2.06 } }],
        // 0.4 * r + 1.5 reaches r + 0.25 at r = 2.083.
        [2, { lander: { footRadius: 2.1 } }, { lander: { footRadius: 2.07 } }],
        // atmoDragMax / 120 reaches 0.25 at 30.
        [3, { limits: { atmoDragMax: 29.9 } }, { limits: { atmoDragMax: 30.1 } }],
        // 20 * h reaches 0.25 at 1/80.
        [3, { sim: { h: 1 / 81 } }, { sim: { h: 1 / 79 } }],
        // The sweep, turnRate * DEG * reach / 120 with a reach of 15.04 u, reaches half of 38.4 u
        // at 8,776.3 degrees/s.
        [9, { lander: { turnRate: 8770 } }, { lander: { turnRate: 8780 } }],
        // The default sweep is 0.4375 u: (1 - 1 / margin) * 38.4 reaches it at a margin of 1.01153.
        [9, { validate: { speedMargin: 1.012 } }, { validate: { speedMargin: 1.011 } }],
      ];

      it.each(EDGES)(
        'invariant %d holds for %j and breaks for %j',
        (invariant, inside, outside) => {
          expect(() => resolveTuning(deriveConfig(CONFIG, inside))).not.toThrow();
          expect(() => resolveTuning(deriveConfig(CONFIG, outside))).toThrow(
            new RegExp(`invariant ${invariant} `),
          );
        },
      );

      it("puts invariant 9's edges where the sweep fills what the speed bound leaves", () => {
        // The edges above, worked out from the tuning, so a change of shape shows here first.
        const t = resolveTuning();
        const split = CONFIG.sim.maxSubMoves * t.maxTravel;
        const share = split * (1 - 1 / CONFIG.validate.speedMargin);
        expect(share / (t.reach * DEG * t.h)).toBeCloseTo(8776.3, 1);
        expect(1 / (1 - (t.turnRate * t.reach * t.h) / split)).toBeCloseTo(1.01153, 5);
      });

      it('holds the bound against the smallest disc, whichever disc that is', () => {
        // With feet larger than the hull, the hull is the smallest disc and the bound is its.
        const big = deriveConfig(CONFIG, { lander: { hullRadius: 2.1, footRadius: 6 } });
        expect(resolveTuning(big).minDiscR).toBe(2.1);
        expect(() =>
          resolveTuning(deriveConfig(CONFIG, { lander: { hullRadius: 2.07, footRadius: 6 } })),
        ).toThrow(/invariant 2 /);
      });

      it.each([
        { gravity: -0.1 },
        { gravity: 4.01 },
        { gravity: Number.NaN },
        { fuel: -0.1 },
        { fuel: 4.01 },
        { thrust: 0 },
        { thrust: 4.01 },
        { turn: 0 },
        { turn: 4.01 },
        { preview: 0 },
        { preview: 4.01 },
        { limits: 0 },
        { limits: 4.01 },
      ])('invariant 6 throws for a dev tuning with %j', (dev) => {
        expect(() => resolveTuning(CONFIG, { ...DEFAULT_DEV, ...dev })).toThrow(/invariant 6 /);
      });

      it('accepts the ends of each allowed range', () => {
        const max = CONFIG.limits.devMax;
        expect(max).toBe(4);
        const allowed: DevTuning[] = [
          { ...DEFAULT_DEV, gravity: 0, fuel: 0 },
          {
            ...DEFAULT_DEV,
            gravity: max,
            fuel: max,
            thrust: max,
            turn: max,
            preview: max,
            limits: max,
          },
        ];
        for (const dev of allowed) expect(() => resolveTuning(CONFIG, dev)).not.toThrow();

        // Thirty bodies still fit in the body mask.
        const thirty = deriveConfig(CONFIG, { sim: { maxBodies: 30 }, limits: { bodiesMax: 30 } });
        expect(() => resolveTuning(thirty)).not.toThrow();
        // An empty tank and a respawn with no delay are allowed.
        const none = deriveConfig(CONFIG, { lander: { fuel: 0 }, journey: { respawnTicks: 0 } });
        expect(() => resolveTuning(none)).not.toThrow();
      });

      it('holds for a fine step', () => {
        const fine = resolveTuning(deriveConfig(CONFIG, { sim: { h: 1 / 7680 } }));
        expect(fine.previewSteps).toBe(46_080);
      });
    });
  });
});
