/**
 * Compiles a system document into the record the simulation reads (lifted from Planet Golf's
 * `compileLevel`, with the golf gone and pads in its place).
 *
 * A document says what its author wrote and nothing more. This is the one place where the
 * defaults of the optional fields are applied, compass degrees become radians, ids become
 * indices, each planet gets its surface and each pad its flat. The result is frozen all the way
 * down, apart from typed arrays, which cannot be frozen and are exposed read-only by type.
 *
 * Bodies are stored parents first, so a body's parent always has a lower index and one pass in
 * index order can place every body from its parent (bodies.ts).
 *
 * This is build-time code: it runs once per system and may allocate.
 */
import { compassToRad } from './angles';
import { CONFIG, configHash } from './config';
import type { Config } from './config';
import { cos, DEG, sin, TAU } from './maths';
import type { BodyDoc, PlanetDoc, SystemDoc } from './schema';
import { buildTerrain, segmentAt, surfaceRadius } from './terrain';
import type { AutoZone, TerrainSpec } from './terrain';
import { BodyKind, Surface } from './types';
import type { Body, Gate, LookKey, Pad, System, Terrain, TerrainRun, ViewBox } from './types';

/*
 * What an optional field means when a system leaves it out. These are part of the system format,
 * not tunables: changing one would change what existing system files mean. The one default that
 * is a tunable, the noise height, is `terrain.defaultAmpFrac` in the config.
 */
const DEFAULT_LOOK: LookKey = 'terra';
/** Compass degrees: an orbiting body with no phase starts straight above its parent. */
const DEFAULT_PHASE = 0;
const DEFAULT_BASE = 'rock';

/** Freezes plain data all the way down. Typed arrays cannot be frozen and are left as they are. */
function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || ArrayBuffer.isView(value)) return value;
  Object.freeze(value);
  for (const item of Object.values(value)) deepFreeze(item);
  return value;
}

/**
 * The bodies of a document, parents first: repeatedly the first body in authored order whose
 * parent is absent or already placed. A system whose bodies are already parents first keeps its
 * order. Throws RangeError on a repeated id, a parent that does not exist, or a parent cycle.
 */
function orderBodies(docs: readonly BodyDoc[]): BodyDoc[] {
  const ids = new Set<string>();
  for (const body of docs) {
    if (ids.has(body.id)) throw new RangeError(`two bodies share the id "${body.id}"`);
    ids.add(body.id);
  }
  for (const body of docs) {
    if (body.parent !== undefined && !ids.has(body.parent)) {
      throw new RangeError(
        `body "${body.id}" orbits "${body.parent}", which is not a body of this system`,
      );
    }
  }

  const pending = [...docs];
  const placed = new Set<string>();
  const ordered: BodyDoc[] = [];
  while (pending.length > 0) {
    const next = pending.findIndex((body) => body.parent === undefined || placed.has(body.parent));
    if (next < 0) {
      // Every parent exists, so what is left can only be waiting on itself.
      const stuck = pending.map((body) => `"${body.id}"`).join(', ');
      throw new RangeError(`the parents of ${stuck} form a cycle, so none of them can be placed`);
    }
    const body = pending[next];
    pending.splice(next, 1);
    placed.add(body.id);
    ordered.push(body);
  }
  return ordered;
}

/** Index of the planet pad `p` sits on. Throws RangeError if there is none. */
function padBodyIndex(ordered: readonly BodyDoc[], id: string, p: number): number {
  const index = ordered.findIndex((body) => body.id === id);
  if (index < 0) {
    throw new RangeError(`pad ${p} is on "${id}", which is not a body of this system`);
  }
  if (ordered[index].kind !== 'planet') {
    throw new RangeError(`pad ${p} is on "${id}", which is not a planet`);
  }
  return index;
}

/** A planet's authored terrain with every default applied. Shares nothing with the document. */
function terrainSpec(planet: PlanetDoc, config: Config): TerrainSpec {
  const authored = planet.terrain;
  return {
    seed: authored.seed,
    amp: authored.amp ?? config.terrain.defaultAmpFrac * planet.R,
    base: Surface[authored.base ?? DEFAULT_BASE],
    zones: (authored.zones ?? []).map((zone) => ({
      from: zone.from,
      to: zone.to,
      surface: Surface[zone.type],
    })),
    features: (authored.features ?? []).map((feature) => ({
      at: feature.at,
      w: feature.w,
      h: feature.h,
    })),
  };
}

/** Where a body is: fixed in space, or on a circle round its parent. */
interface Placement {
  readonly x: number;
  readonly y: number;
  readonly orbitR: number;
  readonly omega: number;
  readonly phase: number;
}

/**
 * Reads a body's placement. A parsed document always has exactly one of the two groups; a
 * document built in code might not, and guessing which was meant would hide the mistake.
 */
function placementOf(doc: BodyDoc): Placement {
  const fixed = doc.x !== undefined || doc.y !== undefined;
  const orbiting =
    doc.parent !== undefined ||
    doc.orbitR !== undefined ||
    doc.period !== undefined ||
    doc.phase !== undefined;
  if (doc.x !== undefined && doc.y !== undefined && !orbiting) {
    return { x: doc.x, y: doc.y, orbitR: 0, omega: 0, phase: 0 };
  }
  if (doc.orbitR !== undefined && doc.period !== undefined && doc.parent !== undefined && !fixed) {
    return {
      x: 0,
      y: 0,
      orbitR: doc.orbitR,
      // Signed: a negative period runs the orbit the other way.
      omega: TAU / doc.period,
      phase: compassToRad(doc.phase ?? DEFAULT_PHASE),
    };
  }
  throw new RangeError(
    `body "${doc.id}" must be placed either by x and y, or by parent, orbitR and period`,
  );
}

function compileBody(
  doc: BodyDoc,
  parent: number,
  auto: readonly AutoZone[],
  config: Config,
): Body {
  const placement = placementOf(doc);
  // An anchor keeps these: no mass, no surface, no size, only a centre for other bodies to orbit.
  let name = '';
  let look = '';
  let R = 0;
  let mu = 0;
  let soft2 = 0;
  let killR = 0;
  let maxR = 0;
  let atmoTop = 0;
  let atmoInvH = 0;
  let atmoDrag = 0;
  let terrain: Terrain | null = null;

  if (doc.kind !== 'anchor') {
    name = doc.name;
    R = doc.R;
    mu = doc.g * R * R;
    const soft = config.gravity.softFrac * R;
    soft2 = soft * soft;
    if (doc.kind === 'planet') {
      look = doc.look ?? DEFAULT_LOOK;
      terrain = buildTerrain(R, terrainSpec(doc, config), auto, config);
      maxR = terrain.maxR;
      if (doc.atmo !== undefined) {
        atmoTop = R + doc.atmo.h;
        atmoInvH = 1 / doc.atmo.h;
        atmoDrag = doc.atmo.drag;
      }
    } else {
      killR = config.hazard.starKillFrac * R;
      maxR = R;
    }
  }

  // One literal for every kind of body, so they all have the same layout in memory and the
  // step's loops over the bodies read each field the same way whatever the kind.
  return {
    id: doc.id,
    name,
    kind: BodyKind[doc.kind],
    look,
    parent,
    x: placement.x,
    y: placement.y,
    orbitR: placement.orbitR,
    omega: placement.omega,
    phase: placement.phase,
    // A body with a parent orbits it, and so does everything that orbits that body in turn.
    moves: parent >= 0,
    R,
    mu,
    soft2,
    killR,
    maxR,
    atmoTop,
    atmoInvH,
    atmoDrag,
    terrain,
  };
}

/**
 * The overview box: everything the bodies ever sweep through, plus the gates, each with its
 * padding. Worked out from the orbits and not by sampling, so it is right however many periods a
 * system mixes. A body that orbits stays within the sum of the orbit radii up its chain of its
 * fixed root, so its disc is centred there.
 */
function viewBox(
  docs: readonly BodyDoc[],
  bodies: readonly Body[],
  gates: readonly Gate[],
  config: Config,
): ViewBox {
  const view = config.view;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const include = (x: number, y: number, reach: number): void => {
    x0 = Math.min(x0, x - reach);
    y0 = Math.min(y0, y - reach);
    x1 = Math.max(x1, x + reach);
    y1 = Math.max(y1, y + reach);
  };

  docs.forEach((doc, i) => {
    if (doc.kind === 'anchor') return;
    const pad =
      doc.kind === 'planet' && doc.atmo !== undefined ? doc.atmo.h + view.atmoPad : view.bodyPad;
    let reach = doc.R + pad;
    let root = i;
    while (bodies[root].parent >= 0) {
      reach += bodies[root].orbitR;
      root = bodies[root].parent;
    }
    include(bodies[root].x, bodies[root].y, reach);
  });
  for (const gate of gates) include(gate.x, gate.y, view.gatePad);
  return { x0, y0, x1, y1 };
}

/**
 * The pad's zone in compass degrees either side of its angle: `pad.halfWidth` of arc at the
 * planet's nominal radius. Not capped: a pad on a body too small for it is the validator's
 * `pad-too-wide`.
 */
export function padHalfDeg(R: number, config: Config): number {
  return config.pad.halfWidth / R / DEG;
}

/**
 * The run of `pad` segments under a pad's angle: its flat. Two pads closer than the validator's
 * `pads-overlap` allows can share one run, and both then find it. Throws RangeError if the segment
 * under the angle is not a pad, which only a pad zone narrower than half a segment could cause
 * (a config with a tiny `pad.halfWidth`).
 */
function padRun(terrain: Terrain, angle: number, p: number): TerrainRun {
  const seg = segmentAt(terrain, angle);
  if (terrain.surf[seg] !== Surface.pad) {
    throw new RangeError(`pad ${p} found no pad surface under its own angle`);
  }
  for (const run of terrain.runs) {
    const k = (seg - run.first + terrain.n) % terrain.n;
    if (run.surface === Surface.pad && k < run.count) return run;
  }
  // Cannot happen: the runs cover every segment. The throw is here for the compiler.
  throw new RangeError(`pad ${p} lies in no terrain run`);
}

/**
 * Compiles a system document. `doc` should come from `parseSystem`, which checks every value;
 * this trusts the values and checks only how the document hangs together. `config` defaults to
 * CONFIG and must be the config the tuning is resolved from: the system carries its hash and a
 * world refuses a mismatch.
 *
 * It places every pad: the surface point at its angle, the run of terrain segments that is its
 * flat, and its index. It flattens the wormholes into gates, works out the view box, deep-freezes
 * the result and stamps it with the config hash.
 *
 * Throws RangeError on a repeated body id, an unknown parent, a parent cycle, a pad on a body that
 * does not exist or is not a planet, a body with no clear placement, or more bodies than
 * `sim.maxBodies`. `validateSystem` reports the reference problems as issues before it compiles.
 *
 * The result is frozen and shares nothing with `doc`.
 */
export function compileSystem(doc: SystemDoc, config: Config = CONFIG): System {
  // The step keeps a set of bodies as the bits of one integer, so the count is capped here, at
  // the only place a system is made.
  if (doc.bodies.length > config.sim.maxBodies) {
    throw new RangeError(
      `a system holds at most ${config.sim.maxBodies} bodies, and this one has ${doc.bodies.length}`,
    );
  }
  const ordered = orderBodies(doc.bodies);
  const padBodies = doc.pads.map((pad, p) => padBodyIndex(ordered, pad.body, p));

  const bodies = ordered.map((body, i): Body => {
    // A planet's pads in authored order: buildTerrain paints them in this order.
    const auto: AutoZone[] = [];
    if (body.kind === 'planet') {
      doc.pads.forEach((pad, p) => {
        if (padBodies[p] !== i) return;
        auto.push({ surface: Surface.pad, centre: pad.at, halfWidth: padHalfDeg(body.R, config) });
      });
    }
    // orderBodies has checked that every parent exists and comes earlier in the list.
    const parentId = body.parent;
    const parent =
      parentId === undefined ? -1 : ordered.findIndex((other) => other.id === parentId);
    return compileBody(body, parent, auto, config);
  });

  const pads: Pad[] = doc.pads.map((pad, p) => {
    const body = padBodies[p];
    const terrain = bodies[body].terrain;
    // Cannot happen: padBodyIndex has checked that the body is a planet, and every planet has a
    // terrain. The test is here for the compiler.
    if (terrain === null) throw new RangeError(`pad ${p} is on a body with no terrain`);
    const angle = compassToRad(pad.at);
    const r = surfaceRadius(terrain, angle);
    const nx = cos(angle);
    const ny = sin(angle);
    return { index: p, body, angle, x: nx * r, y: ny * r, nx, ny, run: padRun(terrain, angle, p) };
  });

  const gates: Gate[] = [];
  for (const pair of doc.wormholes ?? []) {
    const a = gates.length;
    gates.push({ x: pair.a.x, y: pair.a.y, partner: a + 1 });
    gates.push({ x: pair.b.x, y: pair.b.y, partner: a });
  }

  const indicesOf = (wanted: (body: Body) => boolean): number[] =>
    bodies.flatMap((body, i) => (wanted(body) ? [i] : []));

  return deepFreeze<System>({
    id: doc.id,
    name: doc.name,
    configHash: configHash(config),
    radius: doc.radius,
    bodies,
    planets: indicesOf((body) => body.kind === BodyKind.planet),
    stars: indicesOf((body) => body.kind === BodyKind.sun || body.kind === BodyKind.blackhole),
    pads,
    gates,
    view: viewBox(ordered, bodies, gates, config),
    moving: bodies.some((body) => body.moves),
  });
}

/** Index of the body with this id in the compiled order, or -1 if the system has none. */
export function bodyIndex(system: System, id: string): number {
  return system.bodies.findIndex((body) => body.id === id);
}
