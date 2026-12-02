/**
 * Builds a planet's surface: a closed polyline around the body centre with one surface per segment.
 *
 * The outline starts as a circle. Seeded noise and authored features (hills, craters) give it a
 * natural height, zones paint a surface on each segment, and each painted run then shapes the
 * ground under it: dust lies in a shallow hollow, a pad is levelled, a liquid sits in a basin
 * behind a bank. Shapes derive from the painted runs, not from the authored angles, so a flat is
 * exactly flat and a bank is exactly where the liquid ends.
 *
 * Lifted from Planet Golf. Its tee and green became the one flat surface `pad`, and its sand
 * became dust (docs/03, "Two world changes").
 *
 * This is build-time code: `buildTerrain` runs once per planet when a system is compiled, so it
 * may allocate. The step only reads what it returns.
 */
import { angleDiff, compassToRad, radToCompass } from './angles';
import type { Config } from './config';
import { atan2, clamp, cos, DEG, exp, lerp, PI, pow, sin, smoothstep, TAU } from './maths';
import { createRng, nextFloat } from './rng';
import { Surface } from './types';
import type { F64, SurfaceId, Terrain, TerrainRun } from './types';

/** An authored zone: paints `surface` clockwise from `from` round to `to`, compass degrees. */
export interface ZoneSpec {
  readonly from: number;
  readonly to: number;
  readonly surface: SurfaceId;
}

/** A hill (`h` above 0) or a crater: a bell `h` u tall centred on compass `at`, sigma `w` degrees. */
export interface FeatureSpec {
  readonly at: number;
  readonly w: number;
  readonly h: number;
}

/** A planet's authored terrain with every default already applied by the system compiler. */
export interface TerrainSpec {
  readonly seed: number;
  /** Height of the noise, u. 0 leaves the circle untouched. */
  readonly amp: number;
  readonly base: SurfaceId;
  readonly zones: readonly ZoneSpec[];
  readonly features: readonly FeatureSpec[];
}

/** A pad's zone, which the system places: `halfWidth` either side of `centre`, compass degrees. */
export interface AutoZone {
  readonly surface: SurfaceId;
  readonly centre: number;
  readonly halfWidth: number;
}

/** Compass degrees in a turn. Part of the angle convention, not a tunable. */
const TURN_DEG = 360;

/** A closed outline needs three sides. Fewer would be a line or a point. */
const MIN_SEGMENTS = 3;

/** Water or lava: the surfaces that kill. */
export function isLiquid(surface: SurfaceId): boolean {
  return surface === Surface.water || surface === Surface.lava;
}

/** A pad: the surface that is levelled. */
function isFlat(surface: SurfaceId): boolean {
  return surface === Surface.pad;
}

/**
 * Degrees clockwise from one compass angle round to another, given their difference. The result
 * is 0 to 360. It reaches 360 itself only for a difference a rounding step short of a whole turn,
 * which is the right reading: nearly all the way round.
 */
function clockwise(deg: number): number {
  const rest = deg % TURN_DEG;
  return rest < 0 ? rest + TURN_DEG : rest;
}

/** Compass angle of the middle of segment `i`. A segment takes the surface painted there. */
function midCompass(i: number, n: number): number {
  return radToCompass(((i + 0.5) / n) * TAU);
}

/**
 * Where a polar angle falls along the outline, counted in segments from vertex 0: add a turn to a
 * negative angle, then scale. This is the index rule the contract sets for the contact query
 * (Planet Golf's M1 core contract, C.3 step 2), so that placing a lander and testing its contact
 * name the same segment for the same point. An angle a rounding step below a whole turn can
 * come out as `n` itself, which `segmentOf` reads as the end of the last segment.
 */
function outlinePos(angle: number, invStep: number): number {
  if (!Number.isFinite(angle)) throw new RangeError('terrain angle must be a finite number');
  const rest = angle % TAU;
  // The remainder of a negative whole turn is -0, which would come back as segment -0.
  const turn = rest < 0 ? rest + TAU : rest === 0 ? 0 : rest;
  return turn * invStep;
}

/** The segment holding outline position `f`. */
function segmentOf(f: number, n: number): number {
  const i = Math.floor(f);
  return i >= n ? n - 1 : i;
}

/** `values` (one per vertex, closing vertex repeated) at a polar angle, linear between vertices. */
function interpolate(values: F64, n: number, invStep: number, angle: number): number {
  const f = outlinePos(angle, invStep);
  const i = segmentOf(f, n);
  return values[i] + (values[i + 1] - values[i]) * (f - i);
}

/** The segment under a polar angle in radians. Throws RangeError if the angle is not finite. */
export function segmentAt(t: Terrain, angle: number): number {
  return segmentOf(outlinePos(angle, t.invStep), t.n);
}

/**
 * The surface's distance from the body centre at a polar angle in radians: the vertex radii,
 * linear in angle between vertices. Throws RangeError if the angle is not finite.
 */
export function surfaceRadius(t: Terrain, angle: number): number {
  return interpolate(t.r, t.n, t.invStep, angle);
}

function requireFinite(value: number, what: string): void {
  if (!Number.isFinite(value)) throw new RangeError(`terrain ${what} must be a finite number`);
}

/** A NaN in a zone angle would paint nothing and pass unseen, so it is refused. */
function checkZones(zones: readonly ZoneSpec[]): void {
  zones.forEach((zone, j) => {
    requireFinite(zone.from, `zones[${j}].from`);
    requireFinite(zone.to, `zones[${j}].to`);
  });
}

/**
 * Which authored zone painted each of `n` segments: the index in `zones` of the last zone that
 * covers the segment's middle, or -1 where the base shows through. Later zones win. The pads are
 * painted over this afterwards, so a segment they took still reports the zone under it. It is
 * exported for system validation, which has to find a liquid that a pad paints over, by the same
 * rule the build paints with.
 *
 * Throws RangeError unless `n` is a whole number above 0 and every zone angle is finite.
 */
export function zoneOwners(n: number, zones: readonly ZoneSpec[]): Int16Array {
  if (!(Number.isInteger(n) && n > 0)) {
    throw new RangeError('terrain segment count must be a whole number above 0');
  }
  checkZones(zones);
  const owners = new Int16Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const c = midCompass(i, n);
    for (let j = 0; j < zones.length; j++) {
      const zone = zones[j];
      if (clockwise(c - zone.from) <= clockwise(zone.to - zone.from)) owners[i] = j;
    }
  }
  return owners;
}

/** Arc distance from vertex `v` to a run, in whole segments. 0 for the run's own vertices. */
function stepsToRun(run: TerrainRun, v: number, n: number): number {
  const k = (v - run.first + n) % n;
  return k <= run.count ? 0 : Math.min(k - run.count, n - k);
}

/**
 * Stretches of neighbouring segments with one surface, in order round the outline. The first run
 * starts at the first boundary at or after segment 0, so the last run is the one that wraps.
 */
function findRuns(surf: readonly SurfaceId[]): TerrainRun[] {
  const n = surf.length;
  let start = 0;
  while (start < n && surf[start] === surf[(start + n - 1) % n]) start++;
  if (start === n) return [{ surface: surf[0], first: 0, count: n }];

  const runs: TerrainRun[] = [];
  let first = start;
  let firstStep = 0;
  for (let step = 1; step <= n; step++) {
    const i = (start + step) % n;
    // Step n is back at the start, which is a boundary by the way it was chosen.
    if (step === n || surf[i] !== surf[first]) {
      runs.push({ surface: surf[first], first, count: step - firstStep });
      first = i;
      firstStep = step;
    }
  }
  return runs;
}

/**
 * Every number handed in must be finite. A NaN in a zone angle would otherwise paint nothing and
 * pass unseen, and an infinitely deep crater would be floored like any deep one.
 */
function checkInputs(radius: number, spec: TerrainSpec, auto: readonly AutoZone[]): void {
  if (!(Number.isFinite(radius) && radius > 0)) {
    throw new RangeError('terrain radius must be a finite number above 0');
  }
  requireFinite(spec.seed, 'seed');
  requireFinite(spec.amp, 'amp');
  checkZones(spec.zones);
  spec.features.forEach((feature, j) => {
    requireFinite(feature.at, `features[${j}].at`);
    requireFinite(feature.w, `features[${j}].w`);
    requireFinite(feature.h, `features[${j}].h`);
  });
  auto.forEach((zone, k) => {
    requireFinite(zone.centre, `auto[${k}].centre`);
    requireFinite(zone.halfWidth, `auto[${k}].halfWidth`);
  });
}

/**
 * The natural height of each vertex, as an offset from the nominal radius: seeded noise scaled to
 * `spec.amp`, plus the authored features.
 */
function naturalHeights(n: number, spec: TerrainSpec, config: Config): Float64Array {
  const tc = config.terrain;
  const h = new Float64Array(n);

  // The draw order (frequency, amplitude, phase, per component) fixes every planet's shape for a
  // given seed. Changing it changes every system and every golden.
  const rng = createRng(spec.seed);
  const freq = new Float64Array(tc.noiseComponents);
  const amp = new Float64Array(tc.noiseComponents);
  const phase = new Float64Array(tc.noiseComponents);
  for (let k = 0; k < tc.noiseComponents; k++) {
    const f = tc.noiseFreqMin + Math.floor(nextFloat(rng) * tc.noiseFreqCount);
    freq[k] = f;
    amp[k] = (tc.noiseAmpMin + nextFloat(rng) * tc.noiseAmpSpan) / pow(f, tc.noiseFalloff);
    phase[k] = nextFloat(rng) * TAU;
  }
  // Whole-number frequencies, so the noise closes on itself after one turn.
  let peak = config.eps.noisePeak;
  for (let i = 0; i < n; i++) {
    const theta = (i / n) * TAU;
    let sum = 0;
    for (let k = 0; k < tc.noiseComponents; k++) sum += amp[k] * sin(freq[k] * theta + phase[k]);
    h[i] = sum;
    peak = Math.max(peak, Math.abs(sum));
  }
  // Scaled by the peak, so `amp` is the tallest the noise gets whatever the seed drew.
  for (let i = 0; i < n; i++) h[i] = (h[i] / peak) * spec.amp;

  for (const feature of spec.features) {
    const centre = compassToRad(feature.at);
    const sigma = feature.w * DEG;
    for (let i = 0; i < n; i++) {
      const d = angleDiff((i / n) * TAU, centre);
      h[i] += feature.h * exp((-d * d) / (2 * sigma * sigma));
    }
  }
  return h;
}

/**
 * Shapes the ground under each painted run. `h` holds the natural heights and is changed in
 * place. `natural` is an untouched copy with the closing vertex repeated.
 *
 * The order is fixed: dust hollows, then flats, then liquids. Later shapes are built on earlier ones,
 * and liquids go last so nothing can lift a liquid's bed or lower its bank afterwards.
 */
function shapeRuns(
  h: Float64Array,
  natural: F64,
  seg: number,
  surf: readonly SurfaceId[],
  runs: readonly TerrainRun[],
  auto: readonly AutoZone[],
  autoOwner: Int16Array,
  config: Config,
): void {
  const tc = config.terrain;
  const n = surf.length;
  const invStep = n / TAU;
  const before = (v: number): number => (v + n - 1) % n;

  for (const run of runs) {
    if (run.surface !== Surface.dust) continue;
    // OPEN: a dust hollow's depth is capped so the dip never adds more than dustMaxSlope (rise
    // over run) to the slope of the ground it is cut into. That makes hollows narrower than about
    // 25 u shallower than dustDepth.
    const depth = Math.min(tc.dustDepth, (tc.dustMaxSlope * run.count * seg) / PI);
    for (let k = 1; k < run.count; k++) {
      h[(run.first + k) % n] -= depth * sin((PI * k) / run.count);
    }
  }

  // A vertex belongs to a flat when either segment that meets there is a pad.
  const onFlat = new Uint8Array(n);
  for (let v = 0; v < n; v++) onFlat[v] = isFlat(surf[v]) || isFlat(surf[before(v)]) ? 1 : 0;

  const bankReach = tc.flatBlend + tc.bankBlend;
  for (const run of runs) {
    if (run.surface !== Surface.pad) continue;
    // Level with the natural ground at the middle of the zone the system asked for, even when
    // another zone has painted over part of it. A flat run that no auto zone painted (a pad
    // base, which a system file cannot ask for) is levelled at its own middle.
    const owner = autoOwner[run.first];
    const centre =
      owner >= 0 ? compassToRad(auto[owner].centre) : ((run.first + run.count / 2) / n) * TAU;
    let target = interpolate(natural, n, invStep, centre);

    // Beside a liquid the flat sits at least as high as the bank. Otherwise the bank, which is
    // raised later, would lift the near end of the flat and tilt it.
    const end = (run.first + run.count) % n;
    for (const other of runs) {
      if (!isLiquid(other.surface)) continue;
      const gap = Math.min(stepsToRun(other, run.first, n), stepsToRun(other, end, n)) * seg;
      if (gap <= bankReach) target = Math.max(target, tc.bankHeight);
    }

    for (let v = 0; v < n; v++) {
      const steps = stepsToRun(run, v, n);
      if (steps === 0) {
        h[v] = target;
        continue;
      }
      // The ground eases onto the flat over flatBlend. Another flat's vertices are left alone:
      // easing them towards this one would tilt that one.
      const d = steps * seg;
      if (d < tc.flatBlend && onFlat[v] === 0) {
        h[v] = lerp(h[v], target, smoothstep(1 - d / tc.flatBlend));
      }
    }
  }

  // A vertex is inside a liquid when both segments that meet there belong to the same liquid run.
  // With more than one run on the planet, equal neighbours are always the same run.
  const inLiquid = new Uint8Array(n);
  for (let v = 0; v < n; v++) {
    inLiquid[v] = isLiquid(surf[v]) && surf[v] === surf[before(v)] ? 1 : 0;
  }

  for (const run of runs) {
    if (!isLiquid(run.surface)) continue;
    // The bed reaches full depth liquidBlend in from each shore, or at the middle of a liquid too
    // narrow for that.
    const blend = Math.min(tc.liquidBlend, (run.count * seg) / 2);
    for (let k = 1; k < run.count; k++) {
      const v = (run.first + k) % n;
      const fromShore = Math.min(k, run.count - k) * seg;
      const bed = lerp(h[v], -tc.liquidDepth, smoothstep(clamp(fromShore / blend, 0, 1)));
      // Never shallower than shoreDepth, so the bed is under the liquid's surface everywhere.
      h[v] = Math.min(bed, -tc.shoreDepth);
    }
  }

  for (const run of runs) {
    if (!isLiquid(run.surface)) continue;
    for (let v = 0; v < n; v++) {
      if (inLiquid[v] === 1) continue;
      const steps = stepsToRun(run, v, n);
      const top = Math.max(h[v], tc.bankHeight);
      if (steps === 0) {
        // The rim, set outright: easing by a weight of exactly 1 can land a rounding step short.
        h[v] = top;
        continue;
      }
      const d = steps * seg;
      if (d < tc.bankBlend) h[v] = lerp(h[v], top, smoothstep(1 - d / tc.bankBlend));
    }
  }

  // OPEN: there is no smoothing pass over the finished heights. The proof of concept blurred
  // each vertex with its neighbours, which rounded zone edges but put flats out of level and let
  // banks dip under the liquid. Without it, zone edges are a little crisper.
}

/**
 * Builds the surface of a planet of nominal radius `radius` (Planet Golf's M1 core contract,
 * D.1). `auto` is painted over the authored zones in the order given; the system compiler passes
 * the planet's pads in their authored order.
 *
 * Throws RangeError if `radius` is not above 0, if any number in `radius`, `spec` or `auto` is
 * not finite, if a vertex still comes out non-finite (a feature of width 0 centred on a vertex
 * does that), or if the config leaves no outline to build (fewer than three segments, or a
 * segment of no length). The result is frozen, apart from its typed arrays, which cannot be.
 */
export function buildTerrain(
  radius: number,
  spec: TerrainSpec,
  auto: readonly AutoZone[],
  config: Config,
): Terrain {
  checkInputs(radius, spec, auto);
  const tc = config.terrain;

  const n = Math.max(tc.minSamples, Math.round((TAU * radius) / tc.sampleSpacing));
  if (!(Number.isInteger(n) && n >= MIN_SEGMENTS)) {
    throw new RangeError('terrain needs a whole number of segments, three or more');
  }
  /** Arc length of one segment at the nominal radius. Blend distances are measured in this. */
  const seg = (TAU * radius) / n;

  const h = naturalHeights(n, spec, config);
  const natural = new Float64Array(n + 1);
  natural.set(h);
  natural[n] = natural[0];

  // Paint: the base, then the authored zones, then the auto zones. Later wins.
  const zoneOwner = zoneOwners(n, spec.zones);
  const autoOwner = new Int16Array(n).fill(-1);
  const surf: SurfaceId[] = [];
  for (let i = 0; i < n; i++) {
    let surface = zoneOwner[i] < 0 ? spec.base : spec.zones[zoneOwner[i]].surface;
    const c = midCompass(i, n);
    for (let k = 0; k < auto.length; k++) {
      const zone = auto[k];
      if (clockwise(c - (zone.centre - zone.halfWidth)) <= 2 * zone.halfWidth) {
        surface = zone.surface;
        autoOwner[i] = k;
      }
    }
    surf.push(surface);
  }

  const runs = findRuns(surf);
  // One surface all the way round has no edges to shape against: it stays as the natural ground.
  if (runs.length > 1) shapeRuns(h, natural, seg, surf, runs, auto, autoOwner, config);

  const r = new Float64Array(n + 1);
  const x = new Float64Array(n + 1);
  const y = new Float64Array(n + 1);
  // No vertex sits lower than this. A crater deeper than the planet would otherwise turn the
  // outline inside out while it is being edited. Such a system is still an error, not a playable
  // one: the floor is below validate.minDepthFrac, the deepest a system's terrain may go.
  const floor = tc.floorFrac * radius;
  let minR = Infinity;
  let maxR = -Infinity;
  for (let i = 0; i < n; i++) {
    const ri = Math.max(radius + h[i], floor);
    // The height is checked as well as the radius: the floor would turn -Infinity into a number.
    if (!(Number.isFinite(h[i]) && Number.isFinite(ri))) {
      throw new RangeError(`terrain vertex ${i} is not finite`);
    }
    const theta = (i / n) * TAU;
    r[i] = ri;
    x[i] = cos(theta) * ri;
    y[i] = sin(theta) * ri;
    minR = Math.min(minR, ri);
    maxR = Math.max(maxR, ri);
  }
  // The closing vertex repeats vertex 0 bit for bit, so the last segment needs no wrap.
  r[n] = r[0];
  x[n] = x[0];
  y[n] = y[0];

  const invLen2 = new Float64Array(n);
  let maxConcaveKink = 0;
  let maxDrySlope = 0;
  for (let i = 0; i < n; i++) {
    const ex = x[i + 1] - x[i];
    const ey = y[i + 1] - y[i];
    invLen2[i] = 1 / (ex * ex + ey * ey);
    if (!Number.isFinite(invLen2[i])) throw new RangeError(`terrain segment ${i} has no length`);

    const prev = (i + n - 1) % n;
    const solid = !isLiquid(surf[i]);
    if (solid || !isLiquid(surf[prev])) {
      // The turn from the edge into vertex i to the edge out of it. The outline runs with
      // increasing angle, so a convex corner turns positive and an inward one negative.
      const px = x[i] - x[prev];
      const py = y[i] - y[prev];
      maxConcaveKink = Math.max(maxConcaveKink, -atan2(px * ey - py * ex, px * ex + py * ey));
    }
    if (solid) {
      // Rise over run, with the run measured along the arc at the segment's mean radius.
      const run = (0.5 * (r[i] + r[i + 1]) * TAU) / n;
      maxDrySlope = Math.max(maxDrySlope, atan2(Math.abs(r[i + 1] - r[i]), run));
    }
  }

  // How far round the contact query must look. A surface point within `reach` of a disc's centre
  // that is outside the surface lies within asin(reach / minR) of the disc's own angle, because
  // the disc is at least minR from the centre. Written with atan2, as core has no asin. Sized
  // for the largest of the lander's discs, so the window serves every disc (docs/03, "The
  // lander").
  const largest = Math.max(config.lander.hullRadius, config.lander.footRadius);
  const reach = largest + config.contact.skin;
  const inside = minR * minR - reach * reach;
  // Where the lowest vertex is within the reach of the centre itself the bound does not exist,
  // so look all the way round.
  const window =
    inside > 0 ? Math.ceil(atan2(reach, Math.sqrt(inside)) / (TAU / n)) : Math.floor(n / 2);

  return Object.freeze({
    n,
    invStep: n / TAU,
    r,
    x,
    y,
    invLen2,
    surf: Object.freeze(surf),
    runs: Object.freeze(runs.map((run) => Object.freeze(run))),
    minR,
    maxR,
    // OPEN: a liquid's surface is measured from the nominal radius, not from its bed. Over a
    // deep basin a lander is therefore lost before it reaches the floor.
    liquidR: radius + config.hazard.liquidLevel,
    window,
    maxConcaveKink,
    maxDrySlope,
  });
}
