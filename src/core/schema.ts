/**
 * The system file format (docs/04, "The system format"): what a system document may contain.
 * Lifted from Planet Golf's level format with the golf fields gone and pads in their place.
 *
 * This is the only file that imports zod. Each schema is an unannotated const and the document
 * types are inferred from them, so the checks and the types cannot drift apart. Every object is
 * strict: an unknown key is an error, never ignored. Nothing here fills in a default or changes a
 * value, so a parsed document says exactly what its file says. Defaults are applied in one place,
 * when a system is compiled.
 *
 * Limits come from CONFIG.limits. Angles are compass degrees: 0 is up, clockwise.
 */
import { z } from 'zod';
import { CONFIG } from './config';
import type { Issue, IssueCode, LookKey, SurfaceKey } from './types';

/*
 * zod can speed up object parsing by building a parser from source text with `new Function`, after
 * probing whether the engine lets it. This turns that off, before any schema below is made. System
 * files are small and parsed once, so the speed is worth nothing here, and without it the game
 * never evaluates text as code (so it runs under a content security policy that bans that) and
 * every device parses on the one code path that the tests run.
 */
z.config({ jitless: true });

/** The format version this build writes. `parseSystem` refuses a newer one. */
export const SYSTEM_SCHEMA_VERSION = 1;

const limits = CONFIG.limits;

/** Ids are short lowercase slugs, so they are safe as file names, save keys and URL parts. */
const SLUG = /^[a-z][a-z0-9-]{0,31}$/;
/** A terrain seed feeds a 32-bit generator. A larger number would be cut down to 32 bits. */
const SEED_MAX = 0xffff_ffff;
/** Degrees in a turn: an authored angle is at least 0 and under this. */
const FULL_TURN = 360;
/**
 * How far `period / periodStep` may sit from a whole number. This is a rounding allowance, not a
 * tunable: a decimal such as 44.001 has no exact binary form, so the quotient can land a hair off
 * whole (by about 1e-10 at the longest period). One millionth of a step is far above that error
 * and far below any difference an author could mean.
 */
const PERIOD_STEP_TOLERANCE = 1e-6;

/**
 * The surfaces a system may paint. `pad` is left out on purpose: the compiler lays it at every
 * pad, and an authored one would be a second, conflicting source.
 */
const ZONE_TYPES = [
  'rock',
  'dust',
  'ice',
  'rubber',
  'water',
  'lava',
] as const satisfies readonly Exclude<SurfaceKey, 'pad'>[];

/** Every LookKey. The `satisfies` makes a missing or misspelt look a compile error. */
const LOOKS = {
  terra: 'terra',
  ocean: 'ocean',
  dust: 'dust',
  ice: 'ice',
  moon: 'moon',
  magma: 'magma',
  heavy: 'heavy',
  rubber: 'rubber',
} as const satisfies { readonly [K in LookKey]: K };

/** The issue codes a check in this file can raise itself. Everything else zod finds is `schema`. */
const CUSTOM_CODES = ['placement', 'zone-empty'] as const satisfies readonly IssueCode[];
type CustomCode = (typeof CUSTOM_CODES)[number];

/** Reports a failed check. The code travels in `params`, where `toIssue` picks it up. */
function report(ctx: z.core.$RefinementCtx, message: string, code?: CustomCode): void {
  ctx.addIssue(
    code === undefined
      ? { code: 'custom', message }
      : { code: 'custom', message, params: { code } },
  );
}

const slug = z.string().regex(SLUG);
const angle = z.number().min(0).lt(FULL_TURN);
const coord = z.number().min(-limits.coordMax).max(limits.coordMax);
const name = z.string().min(1).max(limits.nameMax);
const zoneType = z.enum(ZONE_TYPES);
const radius = z.number().min(limits.radiusMin).max(limits.radiusMax);
/** Surface gravity. Zero is allowed and means a massless body. */
const surfaceGravity = z.number().min(0).max(limits.gMax);

/**
 * Seconds per lap. Negative runs the orbit the other way, so the limits apply to its size. Periods
 * are whole multiples of `periodStep`, which lets the validator find the exact time at which a set
 * of orbits repeats.
 */
const period = z.number().superRefine((value, ctx) => {
  const size = Math.abs(value);
  if (!(size >= limits.periodMin && size <= limits.periodMax)) {
    report(
      ctx,
      `A period must be between ${limits.periodMin} and ${limits.periodMax} seconds, in either direction`,
    );
    return;
  }
  const steps = value / limits.periodStep;
  if (!(Math.abs(steps - Math.round(steps)) <= PERIOD_STEP_TOLERANCE)) {
    report(ctx, `A period must be a whole multiple of ${limits.periodStep} seconds`);
  }
});

export const PointSchema = z.strictObject({ x: coord, y: coord });

/** Where a pad is: a planet and a compass angle on it. Every pad refuels. */
export const PadSchema = z.strictObject({ body: slug, at: angle });

export const AtmoSchema = z.strictObject({
  h: z.number().min(limits.atmoHMin).max(limits.atmoHMax),
  drag: z.number().gt(0).max(limits.atmoDragMax),
});

export const ZoneSchema = z
  .strictObject({ from: angle, to: angle, type: zoneType })
  .superRefine((zone, ctx) => {
    // Planet Golf's proof of concept read this as the whole planet. Here it has to be said
    // outright, by setting `base`, so a zone dragged shut in an editor cannot repaint everything.
    if (zone.from === zone.to) {
      report(
        ctx,
        `A zone from ${zone.from} to ${zone.to} covers nothing. To paint the whole planet, set the terrain's base`,
        'zone-empty',
      );
    }
  });

export const FeatureSchema = z.strictObject({
  at: angle,
  w: z.number().min(limits.featureWMin).max(limits.featureWMax),
  h: z.number().min(-limits.featureHMax).max(limits.featureHMax),
});

export const TerrainSchema = z.strictObject({
  seed: z.int().min(0).max(SEED_MAX),
  amp: z.number().min(0).max(limits.ampMax).optional(),
  base: zoneType.optional(),
  zones: z.array(ZoneSchema).max(limits.zonesMax).optional(),
  features: z.array(FeatureSchema).max(limits.featuresMax).optional(),
});

/**
 * The placement keys, shared by every kind of body and spread into each in canonical order. All
 * are optional here because a body uses one group or the other; `BodySchema` checks which.
 */
const placement = {
  x: coord.optional(),
  y: coord.optional(),
  parent: slug.optional(),
  orbitR: z.number().gt(0).max(limits.orbitRMax).optional(),
  period: period.optional(),
  phase: angle.optional(),
};
type PlacementKey = keyof typeof placement;
const PLACEMENT_KEYS = [
  'x',
  'y',
  'parent',
  'orbitR',
  'period',
  'phase',
] as const satisfies readonly PlacementKey[];

export const PlanetSchema = z.strictObject({
  id: slug,
  kind: z.literal('planet'),
  name,
  R: radius,
  g: surfaceGravity,
  ...placement,
  look: z.enum(LOOKS).optional(),
  atmo: AtmoSchema.optional(),
  terrain: TerrainSchema,
});

export const SunSchema = z.strictObject({
  id: slug,
  kind: z.literal('sun'),
  name,
  R: radius,
  g: surfaceGravity,
  ...placement,
});

export const BlackHoleSchema = z.strictObject({
  id: slug,
  kind: z.literal('blackhole'),
  name,
  R: radius,
  g: surfaceGravity,
  ...placement,
});

/** A point with no mass and no surface, for other bodies to orbit. */
export const AnchorSchema = z.strictObject({ id: slug, kind: z.literal('anchor'), ...placement });

export const BodySchema = z
  .discriminatedUnion('kind', [PlanetSchema, SunSchema, BlackHoleSchema, AnchorSchema])
  .superRefine((body, ctx) => {
    const has = (key: PlacementKey): boolean => body[key] !== undefined;
    const fixed = has('x') && has('y');
    const anyFixed = has('x') || has('y');
    const orbiting = has('parent') && has('orbitR') && has('period');
    const anyOrbit = has('parent') || has('orbitR') || has('period') || has('phase');
    if ((fixed && !anyOrbit) || (orbiting && !anyFixed)) return;

    const found = PLACEMENT_KEYS.filter(has).join(', ');
    report(
      ctx,
      'A body is placed either by x and y, or by parent, orbitR and period (phase is optional), ' +
        `and never by both. This one has ${found === '' ? 'none of them' : found}`,
      'placement',
    );
  });

/** One pair of gates. A lander that enters either comes out of the other. */
export const WormholeSchema = z.strictObject({ a: PointSchema, b: PointSchema });

export const SystemSchema = z.strictObject({
  schema: z.literal(SYSTEM_SCHEMA_VERSION),
  id: slug,
  name,
  bodies: z.array(BodySchema).min(1).max(limits.bodiesMax),
  /** The first pad is the system's home pad. */
  pads: z.array(PadSchema).min(1).max(limits.padsMax),
  wormholes: z.array(WormholeSchema).max(limits.wormholesMax).optional(),
  /** The system's whole extent from its centre, u. The validator holds everything inside it. */
  radius: z.number().gt(0).max(limits.systemRMax),
});

export type SystemDoc = z.infer<typeof SystemSchema>;
export type BodyDoc = z.infer<typeof BodySchema>;
export type PlanetDoc = z.infer<typeof PlanetSchema>;
export type TerrainDoc = z.infer<typeof TerrainSchema>;
export type ZoneDoc = z.infer<typeof ZoneSchema>;
export type FeatureDoc = z.infer<typeof FeatureSchema>;
export type PadDoc = z.infer<typeof PadSchema>;

export type KeyOrderName =
  'system' | 'body' | 'terrain' | 'zone' | 'feature' | 'atmo' | 'pad' | 'wormhole' | 'point';

/** One frozen list of keys per object type. */
function frozenLists<K extends string>(
  lists: Record<K, readonly string[]>,
): Readonly<Record<K, readonly string[]>> {
  for (const list of Object.values<readonly string[]>(lists)) Object.freeze(list);
  return Object.freeze(lists);
}

/**
 * The order in which the canonical serialiser writes the keys of each object type. `body` covers
 * all four kinds; a kind simply lacks the keys it does not have. The schemas above declare their
 * keys in this order too, and tests/core/schema.test.ts holds the two together.
 */
export const KEY_ORDER: Readonly<Record<KeyOrderName, readonly string[]>> = frozenLists({
  system: ['schema', 'id', 'name', 'bodies', 'pads', 'wormholes', 'radius'],
  body: [
    'id',
    'kind',
    'name',
    'R',
    'g',
    'x',
    'y',
    'parent',
    'orbitR',
    'period',
    'phase',
    'look',
    'atmo',
    'terrain',
  ],
  terrain: ['seed', 'amp', 'base', 'zones', 'features'],
  zone: ['from', 'to', 'type'],
  feature: ['at', 'w', 'h'],
  atmo: ['h', 'drag'],
  pad: ['body', 'at'],
  wormhole: ['a', 'b'],
  point: ['x', 'y'],
});

export type ParseResult<T> =
  | { readonly ok: true; readonly doc: T }
  | { readonly ok: false; readonly issues: readonly Issue[] };

function schemaIssue(code: IssueCode, message: string, path: readonly string[]): Issue {
  return { severity: 'error', code, message, path };
}

/** A zod issue as one of ours. Only a custom check that names a code gets anything but `schema`. */
function toIssue(issue: z.core.$ZodIssue): Issue {
  const named: unknown = issue.code === 'custom' ? issue.params?.code : undefined;
  const code: IssueCode = CUSTOM_CODES.find((custom) => custom === named) ?? 'schema';
  const path = issue.path.map((key) => (typeof key === 'symbol' ? String(key) : key));
  return { severity: 'error', code, message: issue.message, path };
}

/**
 * What a JSON file's top level must be. An array, or an instance of some class, is not it. The
 * test is on the shape of the prototype chain and not on `Object.prototype` itself, because a
 * document parsed in another realm (an iframe, a Node vm context) has that realm's prototype.
 */
function isPlainObject(value: unknown): value is Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === null || Object.getPrototypeOf(prototype) === null;
}

/** What `parseSystem` does, for any schema. `what` names the document in messages. */
function parseDocument<T>(raw: unknown, schema: z.ZodType<T>, what: string): ParseResult<T> {
  if (!isPlainObject(raw)) {
    return { ok: false, issues: [schemaIssue('schema', `A ${what} must be an object`, [])] };
  }

  // The version is read before anything else, so a file from a newer build gets one clear issue
  // and not a list of keys this build has never heard of.
  const version = raw.schema;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    const message = `A ${what} needs "schema", its format version: a whole number from 1`;
    return { ok: false, issues: [schemaIssue('schema', message, ['schema'])] };
  }
  if (version > SYSTEM_SCHEMA_VERSION) {
    const message = `This ${what} is format version ${version}. This build reads up to version ${SYSTEM_SCHEMA_VERSION}`;
    return { ok: false, issues: [schemaIssue('schema-too-new', message, ['schema'])] };
  }
  // A document older than SYSTEM_SCHEMA_VERSION is migrated here, one version at a time, before
  // it is checked. Version 1 is the first, so nothing is older yet.

  const result = schema.safeParse(raw);
  if (result.success) return { ok: true, doc: result.data };
  return { ok: false, issues: result.error.issues.map(toIssue) };
}

/**
 * Checks a system document, usually straight from `JSON.parse`. The document that comes back is a
 * copy that shares nothing with `raw` and holds exactly the keys `raw` had: no default is filled.
 * This checks each value on its own. Whether the system hangs together (ids, references,
 * overlaps, pads) is `validateSystem`'s job.
 */
export function parseSystem(raw: unknown): ParseResult<SystemDoc> {
  return parseDocument(raw, SystemSchema, 'system');
}

/**
 * The system format as JSON Schema, for an editor and other tools. The checks that JSON Schema
 * cannot express (placement, empty zones, period limits) are left out of it, so a document that
 * passes this can still fail `parseSystem`.
 */
export function systemJsonSchema(): unknown {
  return z.toJSONSchema(SystemSchema, { unrepresentable: 'any' });
}
