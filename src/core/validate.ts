/**
 * System validation: whether a parsed system hangs together and keeps the promises the simulation
 * relies on (docs/04, "Validation"). Lifted from Planet Golf's level validator, with its world
 * rules kept and its golf rules (tee, hole, green, bounds, par, the bot, the gate-exit probe)
 * replaced by the pad, thrust and radius rules.
 *
 * Parsing checks each value on its own. This checks the system as a whole, in two stages. Stage 1
 * checks the references between bodies and pads; a system that fails it cannot be compiled, so
 * the result has no system. Stage 2 compiles once and runs every other static rule on the
 * compiled system. Nothing here flies a lander.
 *
 * Where a Planet Golf rule cleared the ball's radius, this clears the lander's reach (docs/03,
 * "The lander").
 *
 * Paths name places in the authored document: a body index is its position in `bodies` as
 * written, not its compiled index.
 *
 * This is build-time code: it runs once per system, in a tool or a test, and may allocate.
 */
import { bodiesAt, createBodies } from './bodies';
import { CONFIG, DEFAULT_DEV, resolveTuning } from './config';
import type { Config, Tuning } from './config';
import { atan2, cos, DEG, PI, sin, TAU } from './maths';
import { parseSystem } from './schema';
import type { BodyDoc, SystemDoc } from './schema';
import { compileSystem, padHalfDeg } from './system';
import { isLiquid, surfaceRadius, zoneOwners } from './terrain';
import type { ZoneSpec } from './terrain';
import { BodyKind, Surface, SURFACE_KEYS } from './types';
import type { Body, Issue, IssueCode, System, Terrain } from './types';

export interface Validation {
  readonly issues: readonly Issue[];
  /** The compiled system, or null when a reference error stopped the compile. */
  readonly system: System | null;
}

export type LoadResult =
  | {
      readonly ok: true;
      readonly doc: SystemDoc;
      readonly system: System;
      readonly issues: readonly Issue[];
    }
  | { readonly ok: false; readonly issues: readonly Issue[] };

type Path = readonly (string | number)[];

function issue(
  severity: Issue['severity'],
  code: IssueCode,
  message: string,
  path: Path,
  time?: number,
): Issue {
  return time === undefined
    ? { severity, code, message, path }
    : { severity, code, message, path, time };
}

/** Numbers in messages, to a tenth. */
const u = (value: number): string => value.toFixed(1);

/** True when any issue is an error. Warnings and info never make a system unplayable. */
export function hasErrors(issues: readonly Issue[]): boolean {
  return issues.some((item) => item.severity === 'error');
}

/* ------------------------------------------------------------------------------------------------
 * Stage 1: references
 * --------------------------------------------------------------------------------------------- */

/** True when a body is placed by exactly one of the two groups of the format. */
function placementIsClear(body: BodyDoc): boolean {
  const fixed = body.x !== undefined && body.y !== undefined;
  const anyFixed = body.x !== undefined || body.y !== undefined;
  const orbiting =
    body.parent !== undefined && body.orbitR !== undefined && body.period !== undefined;
  const anyOrbit =
    body.parent !== undefined ||
    body.orbitR !== undefined ||
    body.period !== undefined ||
    body.phase !== undefined;
  return (fixed && !anyOrbit) || (orbiting && !anyFixed);
}

/**
 * The reference rules. A document from `parseSystem` can break only these; the placement and body
 * count checks are for a document built in code (or a config with fewer `sim.maxBodies`), which
 * `compileSystem` would otherwise throw on.
 */
function checkReferences(doc: SystemDoc, config: Config): Issue[] {
  const issues: Issue[] = [];
  const bodies = doc.bodies;

  if (bodies.length > config.sim.maxBodies) {
    issues.push(
      issue(
        'error',
        'schema',
        `A system holds at most ${config.sim.maxBodies} bodies, and this one has ${bodies.length}`,
        ['bodies'],
      ),
    );
  }

  // The first body with each id. A later one with the same id is the one reported.
  const first = new Map<string, number>();
  bodies.forEach((body, i) => {
    if (!placementIsClear(body)) {
      issues.push(
        issue(
          'error',
          'placement',
          `"${body.id}" must be placed either by x and y, or by parent, orbitR and period`,
          ['bodies', i],
        ),
      );
    }
    const earlier = first.get(body.id);
    if (earlier === undefined) {
      first.set(body.id, i);
    } else {
      issues.push(
        issue(
          'error',
          'duplicate-id',
          `Body ${i} has the id "${body.id}", which body ${earlier} already has`,
          ['bodies', i, 'id'],
        ),
      );
    }
  });

  // Each body's parent by index, -1 for a root or a parent that does not exist.
  const parentOf = bodies.map((body, i) => {
    if (body.parent === undefined) return -1;
    const parent = first.get(body.parent);
    if (parent === undefined) {
      issues.push(
        issue(
          'error',
          'unknown-parent',
          `"${body.id}" orbits "${body.parent}", which is not a body of this system`,
          ['bodies', i, 'parent'],
        ),
      );
      return -1;
    }
    return parent;
  });

  // Walk up from each body. A walk that comes back to a body it has already passed has found a
  // cycle, and the bodies from there on are the ones on it. Bodies that only hang off a cycle
  // are not on it and are not reported: their own parent is fine.
  const onCycle = new Array<boolean>(bodies.length).fill(false);
  const done = new Array<boolean>(bodies.length).fill(false);
  for (let start = 0; start < bodies.length; start++) {
    const walk: number[] = [];
    let at = start;
    while (at >= 0 && !done[at] && !walk.includes(at)) {
      walk.push(at);
      at = parentOf[at];
    }
    if (at >= 0 && !done[at]) {
      for (let k = walk.indexOf(at); k < walk.length; k++) onCycle[walk[k]] = true;
    }
    for (const visited of walk) done[visited] = true;
  }
  bodies.forEach((body, i) => {
    if (!onCycle[i]) return;
    issues.push(
      issue(
        'error',
        'parent-cycle',
        `"${body.id}" is on a loop of parents, so it can never be placed`,
        ['bodies', i, 'parent'],
      ),
    );
  });

  doc.pads.forEach((pad, p) => {
    const index = first.get(pad.body);
    if (index === undefined) {
      issues.push(
        issue(
          'error',
          'unknown-body',
          `Pad ${p} is on "${pad.body}", which is not a body of this system`,
          ['pads', p, 'body'],
        ),
      );
    } else if (bodies[index].kind !== 'planet') {
      issues.push(
        issue(
          'error',
          'pad-not-planet',
          `Pad ${p} is on "${pad.body}", which is a ${bodies[index].kind}, not a planet`,
          ['pads', p, 'body'],
        ),
      );
    }
  });
  return issues;
}

/* ------------------------------------------------------------------------------------------------
 * Orbits: rail speed, rail acceleration and the joint period
 * --------------------------------------------------------------------------------------------- */

/** Bodies from `index` up to its root, the body itself first. */
function chainOf(system: System, index: number): number[] {
  const chain: number[] = [];
  for (let at = index; at >= 0; at = system.bodies[at].parent) chain.push(at);
  return chain;
}

/** The most a body's centre can move per second: the sum of `orbitR * abs(omega)` up its chain. */
function railSpeed(system: System, index: number): number {
  let speed = 0;
  for (const at of chainOf(system, index)) {
    const body = system.bodies[at];
    speed += body.orbitR * Math.abs(body.omega);
  }
  return speed;
}

/**
 * The most two bodies' centres can close on each other per second: the sum of `orbitR * abs(omega)`
 * over the links of the two chains that are not shared. Ancestors the two share move both centres
 * alike, so they drop out, as in `bodyOverlap`.
 */
function relativeRailSpeed(system: System, a: number, b: number): number {
  const chainA = chainOf(system, a);
  const chainB = chainOf(system, b);
  while (
    chainA.length > 0 &&
    chainB.length > 0 &&
    chainA[chainA.length - 1] === chainB[chainB.length - 1]
  ) {
    chainA.pop();
    chainB.pop();
  }
  let speed = 0;
  for (const at of [...chainA, ...chainB]) {
    const body = system.bodies[at];
    speed += body.orbitR * Math.abs(body.omega);
  }
  return speed;
}

/** The most a body's centre can accelerate: the sum of `orbitR * omega^2` up its chain. */
function railAccel(system: System, index: number): number {
  let accel = 0;
  for (const at of chainOf(system, index)) {
    const body = system.bodies[at];
    accel += body.orbitR * body.omega * body.omega;
  }
  return accel;
}

function gcd(a: number, b: number): number {
  let x = a;
  let y = b;
  while (y !== 0) {
    const r = x % y;
    x = y;
    y = r;
  }
  return x;
}

/**
 * The time after which a set of orbits all repeat, in whole `periodStep` units: the least common
 * multiple of their periods. Periods are whole multiples of `periodStep` (the schema holds them
 * to that), so this is exact. Infinity once it passes `cap`, which also keeps the product far
 * from where integers stop being exact.
 */
function jointUnits(units: readonly number[], cap: number): number {
  let joint = 1;
  for (const unit of units) {
    const size = Math.abs(unit);
    joint = (joint / gcd(joint, size)) * size;
    if (joint > cap) return Infinity;
  }
  return joint;
}

/* ------------------------------------------------------------------------------------------------
 * Overlap for all time (E.3, "Overlap, for all time")
 * --------------------------------------------------------------------------------------------- */

/** One rotating vector of a separation: `A e^(i (arg + omega t))`. */
interface Phasor {
  readonly length: number;
  readonly arg: number;
  readonly omega: number;
  /** Signed period in whole `periodStep` units. Vectors with equal units turn together. */
  readonly units: number;
}

interface Overlap {
  /** True when the separation never drops below the need. */
  readonly clear: boolean;
  /**
   * How `distance` was found: `exact` is the true closest approach, `crossing` the first marched
   * instant under the need, `bound` the triangle bound when the orbits repeat too seldom to march.
   */
  readonly found: 'exact' | 'crossing' | 'bound';
  readonly distance: number;
  /** Seconds from tick 0 of the closest approach or the crossing. None on the bound. */
  readonly time: number | undefined;
}

/** One body's contribution to a separation: `sign` is 1 for the first body and -1 for the second. */
interface Term {
  readonly index: number;
  readonly sign: number;
}

/**
 * The rotating vectors of a separation, with equal periods merged as complex amplitudes and any
 * shorter than `eps.phasor` dropped. `units` holds each body's signed period in steps.
 */
function phasorsOf(
  system: System,
  terms: readonly Term[],
  units: readonly number[],
  config: Config,
): Phasor[] {
  const groups = new Map<number, { re: number; im: number; omega: number }>();
  for (const { index, sign } of terms) {
    const body = system.bodies[index];
    const key = units[index];
    const group = groups.get(key) ?? { re: 0, im: 0, omega: body.omega };
    group.re += sign * body.orbitR * cos(body.phase);
    group.im += sign * body.orbitR * sin(body.phase);
    groups.set(key, group);
  }
  const phasors: Phasor[] = [];
  for (const [key, group] of groups) {
    const length = Math.sqrt(group.re * group.re + group.im * group.im);
    if (length < config.eps.phasor) continue;
    phasors.push({ length, arg: atan2(group.im, group.re), omega: group.omega, units: key });
  }
  return phasors;
}

/**
 * The smallest separation `|c + sum of phasors|` over all time, against `need`. Steps 2 to 5 of
 * the overlap rule: exact for no vector or one, a triangle bound for several, and a march over
 * the joint period when the bound does not settle it.
 */
function overlapOf(
  cx: number,
  cy: number,
  phasors: readonly Phasor[],
  need: number,
  config: Config,
): Overlap {
  const c = Math.sqrt(cx * cx + cy * cy);
  const step = config.limits.periodStep;

  if (phasors.length === 0) return { clear: c >= need, found: 'exact', distance: c, time: 0 };

  if (phasors.length === 1) {
    const { length, arg, omega, units } = phasors[0];
    const distance = Math.abs(c - length);
    // Closest when the vector points against c. With c at the centre every time is as close.
    let time = 0;
    if (c >= config.eps.phasor) {
      const period = Math.abs(units) * step;
      const t = (atan2(cy, cx) + PI - arg) / omega;
      time = t - Math.floor(t / period) * period;
    }
    return { clear: distance >= need, found: 'exact', distance, time };
  }

  let longest = c;
  let sum = c;
  let rate = 0;
  for (const phasor of phasors) {
    longest = Math.max(longest, phasor.length);
    sum += phasor.length;
    rate += phasor.length * Math.abs(phasor.omega);
  }
  const bound = Math.max(0, 2 * longest - sum);
  if (bound >= need) return { clear: true, found: 'bound', distance: bound, time: undefined };

  const cap = Math.round(config.validate.maxJointPeriod / step);
  const joint = jointUnits(
    phasors.map((phasor) => phasor.units),
    cap,
  );
  // Past the cap the phases drift through every combination, so the bound is as good as it gets.
  if (joint === Infinity) return { clear: false, found: 'bound', distance: bound, time: undefined };

  // March through one joint period. The separation changes no faster than `rate`, so a step of
  // (d - need) / rate cannot step over a crossing.
  const period = joint * step;
  const minStep = config.validate.marchMinStep;
  let closest = Infinity;
  for (let t = 0; t < period;) {
    let x = cx;
    let y = cy;
    for (const phasor of phasors) {
      const angle = phasor.arg + phasor.omega * t;
      x += phasor.length * cos(angle);
      y += phasor.length * sin(angle);
    }
    const d = Math.sqrt(x * x + y * y);
    if (d < need) return { clear: false, found: 'crossing', distance: d, time: t };
    closest = Math.min(closest, d);
    t += Math.max((d - need) / rate, minStep);
  }
  return { clear: true, found: 'crossing', distance: closest, time: undefined };
}

/** Where a body's root is, and the orbiting bodies of its chain below the root. */
function rootAndOrbits(system: System, index: number): { root: number; orbits: number[] } {
  const chain = chainOf(system, index);
  return { root: chain[chain.length - 1], orbits: chain.slice(0, -1) };
}

/** The smallest separation of two bodies' centres, for all time. */
function bodyOverlap(
  system: System,
  a: number,
  b: number,
  need: number,
  units: readonly number[],
  config: Config,
): Overlap {
  const chainA = chainOf(system, a);
  const chainB = chainOf(system, b);
  // Ancestors the two share move both centres alike, so they drop out of the separation.
  while (
    chainA.length > 0 &&
    chainB.length > 0 &&
    chainA[chainA.length - 1] === chainB[chainB.length - 1]
  ) {
    chainA.pop();
    chainB.pop();
  }
  const terms: Term[] = [];
  let cx = 0;
  let cy = 0;
  const add = (chain: readonly number[], sign: number): void => {
    for (const index of chain) {
      const body = system.bodies[index];
      if (body.parent < 0) {
        // The root of a chain that shares nothing with the other: a fixed offset.
        cx += sign * body.x;
        cy += sign * body.y;
      } else {
        terms.push({ index, sign });
      }
    }
  };
  add(chainA, 1);
  add(chainB, -1);
  return overlapOf(cx, cy, phasorsOf(system, terms, units, config), need, config);
}

/** The smallest separation of a body's centre from a fixed point, for all time. */
function pointOverlap(
  system: System,
  index: number,
  px: number,
  py: number,
  need: number,
  units: readonly number[],
  config: Config,
): Overlap {
  const { root, orbits } = rootAndOrbits(system, index);
  const terms = orbits.map((at): Term => ({ index: at, sign: 1 }));
  const rootBody = system.bodies[root];
  return overlapOf(
    rootBody.x - px,
    rootBody.y - py,
    phasorsOf(system, terms, units, config),
    need,
    config,
  );
}

/* ------------------------------------------------------------------------------------------------
 * Speed bound
 * --------------------------------------------------------------------------------------------- */

/**
 * An upper bound on a lander's speed in a system, u/s (docs/04, `speed-bound`): what falling to
 * the lowest point of every well can add, plus the speed a full tank can add
 * (`lander.thrust * lander.fuel`), plus one gravity assist off the fastest body. A lander starts
 * on a pad, so there is no launch speed. Dev multipliers are ignored.
 *
 * The fall is from infinitely far, which is more than a fall from the edge of the system, so the
 * bound holds for both. A flying lander's centre stays at least the hull's radius from the ground,
 * since the hull touching ground ends the flight. For static bodies this is a true bound. It is
 * not proved for repeated gravity assists or for rubber; the fuzz reports how close flights come.
 */
export function speedBound(system: System, config: Config): number {
  const dv = config.lander.thrust * config.lander.fuel;
  let well = 0;
  let rail = 0;
  system.bodies.forEach((body, i) => {
    if (body.kind === BodyKind.anchor) return;
    if (body.mu > 0) {
      const lowest =
        body.terrain === null ? body.killR : body.terrain.minR + config.lander.hullRadius;
      well += (2 * body.mu) / lowest;
    }
    rail = Math.max(rail, railSpeed(system, i));
  });
  return Math.sqrt(well) + dv + 2 * rail;
}

/* ------------------------------------------------------------------------------------------------
 * Stage 2: the compiled system
 * --------------------------------------------------------------------------------------------- */

/** Everything the stage 2 rules share. */
interface Context {
  readonly doc: SystemDoc;
  readonly system: System;
  readonly config: Config;
  readonly tuning: Tuning;
  /** Authored index of each compiled body. */
  readonly authored: readonly number[];
  /** Signed period of each compiled body in whole `periodStep` units, 0 for a root. */
  readonly units: readonly number[];
  readonly issues: Issue[];
}

function nameOf(body: Body): string {
  return body.name === '' ? `"${body.id}"` : body.name;
}

/** How close a failed overlap comes, in words that say how it was found. */
function approach(found: Overlap): string {
  if (found.found === 'exact') return `comes within ${u(found.distance)} u of`;
  if (found.found === 'crossing') return 'comes too close to';
  return `may come within ${u(found.distance)} u of (the orbits repeat too seldom to check each instant)`;
}

function checkOverlaps(ctx: Context): void {
  const { system, config, authored, units } = ctx;
  const gap = config.validate.bodyGap;
  // Pairs in authored order, so the later body of the two is the one reported.
  const byAuthored = authored
    .map((at, index) => ({ at, index }))
    .sort((p, q) => p.at - q.at)
    .map((entry) => entry.index);
  for (let p = 0; p < byAuthored.length; p++) {
    const a = byAuthored[p];
    const bodyA = system.bodies[a];
    if (bodyA.kind === BodyKind.anchor) continue;
    for (let q = p + 1; q < byAuthored.length; q++) {
      const b = byAuthored[q];
      const bodyB = system.bodies[b];
      if (bodyB.kind === BodyKind.anchor) continue;
      const need = bodyA.maxR + bodyB.maxR + gap;
      const found = bodyOverlap(system, a, b, need, units, config);
      if (found.clear) continue;
      ctx.issues.push(
        issue(
          'error',
          'bodies-overlap',
          `${nameOf(bodyB)} ${approach(found)} ${nameOf(bodyA)}. Their centres need to stay ${u(need)} u apart, to keep ${gap} u between their surfaces`,
          ['bodies', authored[b]],
          found.time,
        ),
      );
    }
  }
}

/**
 * `radius-exceeded`: everything a body ever sweeps, with a lander standing on it, and every gate,
 * must fit inside the system's `radius` about its centre.
 *
 * OPEN: docs/04 also counts each body's gravity range in, which arrives with the galaxy (step 3).
 * Gravity has no range yet, so only the swept paths and the gates are held to the radius.
 */
function checkRadius(ctx: Context): void {
  const { system, authored, tuning } = ctx;
  system.bodies.forEach((body, i) => {
    if (body.kind === BodyKind.anchor) return;
    const { root } = rootAndOrbits(system, i);
    const rootBody = system.bodies[root];
    let reach = Math.sqrt(rootBody.x * rootBody.x + rootBody.y * rootBody.y);
    for (const at of chainOf(system, i)) reach += system.bodies[at].orbitR;
    reach += body.maxR + tuning.reach;
    if (reach > system.radius) {
      ctx.issues.push(
        issue(
          'error',
          'radius-exceeded',
          `A lander on ${nameOf(body)} can be ${u(reach)} u from the system's centre, past its radius of ${u(system.radius)} u`,
          ['bodies', authored[i]],
        ),
      );
    }
  });
  const radius = ctx.config.wormhole.radius;
  system.gates.forEach((gate, g) => {
    const reach = Math.sqrt(gate.x * gate.x + gate.y * gate.y) + radius;
    if (reach > system.radius) {
      ctx.issues.push(
        issue(
          'error',
          'radius-exceeded',
          `This gate reaches ${u(reach)} u from the system's centre, past its radius of ${u(system.radius)} u`,
          gatePath(g),
        ),
      );
    }
  });
}

/** Path of gate `g` of the compiled list: gates 2k and 2k + 1 are wormhole k's `a` and `b`. */
const gatePath = (g: number): Path => ['wormholes', g >> 1, g % 2 === 0 ? 'a' : 'b'];

function checkGates(ctx: Context): void {
  const { system, config, units, tuning } = ctx;
  const radius = config.wormhole.radius;
  system.gates.forEach((gate, g) => {
    system.bodies.forEach((body, i) => {
      if (body.kind === BodyKind.anchor) return;
      // A disc touches ground within the skin, so a lander anywhere in the gate must be that far
      // off by its reach.
      const need = body.maxR + radius + tuning.reach + config.contact.skin;
      const found = pointOverlap(system, i, gate.x, gate.y, need, units, config);
      if (found.clear) return;
      ctx.issues.push(
        issue(
          'error',
          'gate-in-body',
          `${nameOf(body)} ${approach(found)} this gate. Its centre needs to stay ${u(need)} u from the gate, so a lander in the gate cannot touch it`,
          gatePath(g),
          found.time,
        ),
      );
    });

    // Against every earlier gate, partner included, so the later of the two is reported.
    const need = 2 * radius + config.validate.gateGap;
    for (let e = 0; e < g; e++) {
      const other = system.gates[e];
      const ex = gate.x - other.x;
      const ey = gate.y - other.y;
      const d = Math.sqrt(ex * ex + ey * ey);
      if (d < need) {
        ctx.issues.push(
          issue(
            'error',
            'gates-overlap',
            `This gate is ${u(d)} u from gate ${(e >> 1) + 1}${e % 2 === 0 ? 'a' : 'b'}. Gates need ${u(need)} u between centres`,
            gatePath(g),
          ),
        );
      }
    }
  });
}

/** The authored zones of a planet as the terrain builder reads them. */
function zoneSpecs(doc: BodyDoc): ZoneSpec[] {
  if (doc.kind !== 'planet') return [];
  return (doc.terrain.zones ?? []).map((zone) => ({
    from: zone.from,
    to: zone.to,
    surface: Surface[zone.type],
  }));
}

/** The rules about one planet's surface. */
function checkPlanet(ctx: Context, index: number): void {
  const { system, config, tuning } = ctx;
  const body = system.bodies[index];
  const terrain: Terrain | null = body.terrain;
  if (terrain === null) return;
  const authored = ctx.authored[index];
  const doc = ctx.doc.bodies[authored];
  if (doc.kind !== 'planet') return;
  const terrainPath: Path = ['bodies', authored, 'terrain'];
  const v = config.validate;

  if (terrain.minR < v.minDepthFrac * body.R) {
    ctx.issues.push(
      issue(
        'error',
        'terrain-too-deep',
        `The ground on ${nameOf(body)} dips to ${u(terrain.minR)} u from its centre. It may go no lower than ${u(v.minDepthFrac * body.R)} u`,
        terrainPath,
      ),
    );
  }
  if (terrain.maxConcaveKink > config.contact.maxConcaveKinkDeg * DEG) {
    ctx.issues.push(
      issue(
        'error',
        'terrain-kink',
        `${nameOf(body)} has an inward corner of ${u(terrain.maxConcaveKink / DEG)} degrees. Contact is only safe up to ${config.contact.maxConcaveKinkDeg}`,
        terrainPath,
      ),
    );
  }

  // One step of the strongest surface pull, at the lowest place a lander can stand, must stay
  // under the ceiling. The pull is the step's own, softened.
  // OPEN: the validator judges the planet at dev gravity 1. The Tuning panel's gravity multiplier
  // (up to limits.devMax) can take a valid planet past the ceiling.
  const lowest = terrain.minR + tuning.footY + tuning.footR;
  const pull = (body.mu * tuning.gravity) / Math.max(lowest * lowest, body.soft2);
  if (!(pull * tuning.h < v.gravityStepMax)) {
    ctx.issues.push(
      issue(
        'error',
        'strong-surface-gravity',
        `${nameOf(body)} pulls at ${u(pull)} u/s^2 where its ground is lowest, ${u(pull * tuning.h)} u/s a step, at or above the ${v.gravityStepMax} u/s allowed. Keep it under ${u(v.gravityStepMax / tuning.h)} u/s^2`,
        ['bodies', authored, 'g'],
      ),
    );
  }

  for (const run of terrain.runs) {
    const liquid = isLiquid(run.surface);
    const fewest = liquid
      ? v.liquidMinSegments
      : run.surface === Surface.dust
        ? v.dustMinSegments
        : 0;
    if (run.count >= fewest) continue;
    const key = SURFACE_KEYS[run.surface];
    ctx.issues.push(
      issue(
        'warning',
        'zone-narrow',
        `${nameOf(body)} has a strip of ${key} only ${run.count} segment${run.count === 1 ? '' : 's'} wide (${u((run.count * TAU * body.R) / terrain.n)} u). It needs at least ${fewest} to take its shape`,
        terrainPath,
      ),
    );
  }

  if (terrain.maxDrySlope > v.steepDeg * DEG) {
    ctx.issues.push(
      issue(
        'warning',
        'steep-terrain',
        `${nameOf(body)} has a slope of ${u(terrain.maxDrySlope / DEG)} degrees, steeper than ${v.steepDeg}`,
        terrainPath,
      ),
    );
  }
}

/**
 * The rules about the pads themselves: on a planet (stage 1), not on authored liquid, not too wide
 * for the body, clear of one another, and on a body that does not swing too hard along its rail.
 */
function checkPads(ctx: Context): void {
  const { system, config, doc } = ctx;
  const v = config.validate;
  const halfWidth = config.pad.halfWidth;

  system.pads.forEach((pad, p) => {
    const body = system.bodies[pad.body];
    const terrain = body.terrain;
    if (terrain === null) return;
    const bodyDoc = doc.bodies[ctx.authored[pad.body]];
    const half = padHalfDeg(body.R, config);

    const span = 2 * half;
    if (span > v.padMaxDeg) {
      ctx.issues.push(
        issue(
          'error',
          'pad-too-wide',
          `Pad ${p}'s flat spans ${u(span)} degrees of ${nameOf(body)}, more than ${v.padMaxDeg}. The body is too small for a pad ${u(2 * halfWidth)} u across`,
          ['pads', p],
        ),
      );
    }

    // The authored paint on its own, by the build's own rule, to see what the pad covers.
    if (bodyDoc.kind === 'planet') {
      const zones = zoneSpecs(bodyDoc);
      const owners = zoneOwners(terrain.n, zones);
      const base = bodyDoc.terrain.base;
      const authoredLiquid = (i: number): boolean =>
        owners[i] >= 0
          ? isLiquid(zones[owners[i]].surface)
          : base !== undefined && isLiquid(Surface[base]);
      let cut = 0;
      for (let k = 0; k < pad.run.count; k++) {
        if (authoredLiquid((pad.run.first + k) % terrain.n)) cut += 1;
      }
      if (cut > 0) {
        ctx.issues.push(
          issue(
            'error',
            'pad-on-liquid',
            `Pad ${p} on ${nameOf(body)} paints over ${cut} segment${cut === 1 ? '' : 's'} of water or lava`,
            ['pads', p],
          ),
        );
      }
    }

    // Against every earlier pad on the same body, so the later of the two is reported. Arcs are
    // measured at the nominal radius, as the pad's width is.
    for (let e = 0; e < p; e++) {
      const other = system.pads[e];
      if (other.body !== pad.body) continue;
      let apart = Math.abs(pad.angle - other.angle) % TAU;
      if (apart > PI) apart = TAU - apart;
      const arc = apart * body.R;
      const need = 2 * halfWidth + v.padGap;
      if (arc < need) {
        ctx.issues.push(
          issue(
            'error',
            'pads-overlap',
            `Pad ${p} is ${u(arc)} u of arc from pad ${e} on ${nameOf(body)}. Two pads need ${u(need)} u between their middles`,
            ['pads', p],
          ),
        );
      }
    }

    const accel = railAccel(system, pad.body);
    if (accel > v.padRailAccel) {
      ctx.issues.push(
        issue(
          'warning',
          'rail-accel',
          `${nameOf(body)}, under pad ${p}, accelerates at ${u(accel)} u/s^2 along its orbit, more than ${v.padRailAccel}`,
          ['pads', p],
        ),
      );
    }
  });
}

/** Net gravity at a point along `-dir`, the inward radial of the body the point stands on. */
function inwardGravity(
  system: System,
  tuning: Tuning,
  bodies: Float64Array,
  px: number,
  py: number,
  dirX: number,
  dirY: number,
): number {
  let ax = 0;
  let ay = 0;
  // The step's gravity (docs/03, the step's gravity), softened, at the default multiplier.
  system.bodies.forEach((body, j) => {
    if (body.kind === BodyKind.anchor || body.mu <= 0) return;
    const dx = bodies[4 * j] - px;
    const dy = bodies[4 * j + 1] - py;
    const d2 = Math.max(dx * dx + dy * dy, tuning.epsDist2);
    const d = Math.sqrt(d2);
    const a = (body.mu * tuning.gravity) / Math.max(d2, body.soft2);
    ax += (a * dx) / d;
    ay += (a * dy) / d;
  });
  return -(ax * dirX + ay * dirY);
}

/**
 * `gravity-outward` and `weak-thrust`: net gravity at the centre of a lander standing on each pad,
 * sampled through the orbits. It must point inward at every sampled instant, and full thrust must
 * beat `validate.minThrustToWeight` times it at its worst, so a lander can always leave.
 */
function checkPadGravity(ctx: Context): void {
  const { system, config, units, tuning } = ctx;
  const v = config.validate;
  let span = 0;
  let samples = 1;
  if (system.moving) {
    const step = config.limits.periodStep;
    const cap = Math.round(v.maxJointPeriod / step);
    const moving = units.filter((unit) => unit !== 0).map((unit) => Math.abs(unit));
    const joint = jointUnits(moving, cap);
    const capped = joint === Infinity;
    span = Math.min(joint * step, v.maxJointPeriod);
    // Spaced by the fastest orbit, not by the span: evenly over a long span, a round sample
    // spacing can divide a slow moon's period and show it at a few phases only. A whole number of
    // laps of the fastest orbit when the orbits repeat within the cap, so then this is exact.
    const fastest = Math.min(...moving);
    const laps = (capped ? cap : joint) / fastest;
    samples = Math.min(Math.ceil(v.gravitySamples * laps), v.gravityMaxSamples);
  }

  // A lander standing upright on a pad has its centre the feet's depth above the ground.
  const stand = tuning.footY + tuning.footR;
  const points = system.pads.map((pad) => {
    const terrain = system.bodies[pad.body].terrain;
    const lift = (terrain === null ? 0 : surfaceRadius(terrain, pad.angle)) + stand;
    return {
      pad: pad.index,
      body: pad.body,
      x: pad.nx * lift,
      y: pad.ny * lift,
      dirX: pad.nx,
      dirY: pad.ny,
      outwardAt: -1,
      strongest: 0,
    };
  });

  const bodies = createBodies(system);
  for (let k = 0; k < samples; k++) {
    const tick = Math.round((k * span) / samples / tuning.h);
    const time = tick * tuning.h;
    bodiesAt(system, tuning, tick, bodies);
    for (const point of points) {
      const bx = bodies[4 * point.body];
      const by = bodies[4 * point.body + 1];
      const inward = inwardGravity(
        system,
        tuning,
        bodies,
        bx + point.x,
        by + point.y,
        point.dirX,
        point.dirY,
      );
      if (inward <= 0 && point.outwardAt < 0) point.outwardAt = time;
      point.strongest = Math.max(point.strongest, inward);
    }
  }

  const thrust = config.lander.thrust;
  for (const point of points) {
    const place = `pad ${point.pad} on ${nameOf(system.bodies[point.body])}`;
    if (point.outwardAt >= 0) {
      ctx.issues.push(
        issue(
          'error',
          'gravity-outward',
          `Gravity at ${place} pulls outward, so a lander there can float away`,
          ['pads', point.pad],
          point.outwardAt,
        ),
      );
    }
    // The worst instant for leaving is the one where gravity pulls inward hardest.
    const strongest = point.strongest;
    if (!(thrust >= v.minThrustToWeight * strongest)) {
      ctx.issues.push(
        issue(
          'error',
          'weak-thrust',
          `Gravity at ${place} pulls at up to ${u(strongest)} u/s^2. Full thrust of ${u(thrust)} u/s^2 needs to be at least ${v.minThrustToWeight} times that`,
          ['pads', point.pad],
        ),
      );
    }
  }
}

/** The rules that keep one step's travel inside what the contact code is proved for. */
function checkSpeed(ctx: Context): void {
  const { system, config, authored, tuning } = ctx;
  const bound = speedBound(system, config);
  const travel = config.validate.speedMargin * bound * config.sim.h;
  const limits: { what: string; value: number }[] = [
    {
      what: 'the longest a step can split into',
      value: config.sim.maxSubMoves * tuning.maxTravel,
    },
  ];
  if (system.gates.length > 0)
    limits.push({ what: 'the gate radius', value: config.wormhole.radius });
  for (const star of system.stars) {
    const body = system.bodies[star];
    limits.push({ what: `the kill radius of ${nameOf(body)}`, value: body.killR });
  }
  const broken = limits.filter((limit) => travel > limit.value).sort((p, q) => p.value - q.value);
  if (broken.length > 0) {
    ctx.issues.push(
      issue(
        'error',
        'speed-bound',
        `A lander here could reach ${u(bound)} u/s, so with a margin of ${config.validate.speedMargin} it could move ${u(travel)} u in one step, more than ${broken[0].what} (${u(broken[0].value)} u)`,
        [],
      ),
    );
  }

  // How fast two planets can close on each other is their relative rail speed. A single planet
  // is judged on its own rail speed.
  const planets = system.planets
    .map((index) => ({ index, speed: railSpeed(system, index) }))
    .sort((p, q) => q.speed - p.speed || authored[p.index] - authored[q.index]);
  if (planets.length === 0) return;
  let closing = planets.length === 1 ? planets[0].speed : 0;
  // Reported at the faster planet of the worst pair, which the sort puts first in the pair.
  let fastest = planets[0].index;
  for (let p = 0; p < planets.length; p++) {
    for (let q = p + 1; q < planets.length; q++) {
      const speed = relativeRailSpeed(system, planets[p].index, planets[q].index);
      if (speed > closing) {
        closing = speed;
        fastest = planets[p].index;
      }
    }
  }
  if (closing * config.sim.h > config.contact.railTravelMax) {
    ctx.issues.push(
      issue(
        'error',
        'rail-speed',
        `Planets here can close on each other at ${u(closing)} u/s, ${u(closing * config.sim.h)} u per step. The contact code allows ${config.contact.railTravelMax}`,
        ['bodies', authored[fastest]],
      ),
    );
  }
}

/**
 * Checks a parsed system (docs/04, "Validation"). Stage 1 checks references and, if it finds an
 * error, returns with no system. Stage 2 compiles once with `config` and runs every other rule.
 *
 * Throws RangeError if `config` breaks a tuning invariant (gravity is sampled with its tuning).
 */
export function validateSystem(doc: SystemDoc, config: Config = CONFIG): Validation {
  const references = checkReferences(doc, config);
  if (references.length > 0) return { issues: references, system: null };

  const system = compileSystem(doc, config);
  // Gravity is the step's, at the default dev multipliers: a system is judged as it plays.
  const tuning = resolveTuning(config, DEFAULT_DEV);
  const indexOf = new Map(doc.bodies.map((body, i) => [body.id, i]));
  const authored = system.bodies.map((body) => indexOf.get(body.id) ?? -1);
  const step = config.limits.periodStep;
  const units = authored.map((at) => {
    const period = doc.bodies[at].period;
    return period === undefined ? 0 : Math.sign(period) * Math.round(Math.abs(period) / step);
  });
  const ctx: Context = { doc, system, config, tuning, authored, units, issues: [] };

  checkOverlaps(ctx);
  checkRadius(ctx);
  checkGates(ctx);
  for (const planet of system.planets) checkPlanet(ctx, planet);
  checkPads(ctx);
  checkPadGravity(ctx);
  checkSpeed(ctx);
  return { issues: ctx.issues, system };
}

/** `parseSystem`, then `validateSystem`. Ok when neither found an error. */
export function loadSystem(raw: unknown, config: Config = CONFIG): LoadResult {
  const parsed = parseSystem(raw);
  if (!parsed.ok) return { ok: false, issues: parsed.issues };
  const { issues, system } = validateSystem(parsed.doc, config);
  if (system === null || hasErrors(issues)) return { ok: false, issues };
  return { ok: true, doc: parsed.doc, system, issues };
}
