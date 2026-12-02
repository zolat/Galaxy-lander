# Step 1 ("Fly"): build contract

Status: a build contract (2 December 2026). It gives the end state, who owns which files, the types the builders share, and the gates. Once step 1 is built it is a record and is not kept true: the numbered docs are the spec.

## End state

`npm run dev` opens the home system: Pip, the lander landed on the home pad. By keyboard the player lifts off, flies under Pip's gravity, and lands on the second pad or wrecks. A wreck says why, and puts the lander back on the last pad it landed on. The HUD shows fuel, height, speed into the ground and along it, tilt and the flight state. A dotted coast line shows where the lander goes with the engine off. A small Tuning panel changes gravity, thrust, turn rate, the landing limits and zoom while flying.

What it is for: the owner judges scale. Is the world calm enough to land in, is the lander the right size, does a landing feel earned.

Not in step 1: touch controls, more bodies than Pip, distance on the HUD, the arrival readout, hop records, goldens, the save, menus, sectors and the generator.

## Builders and ownership

| Builder | Owns |
|---|---|
| World (done first) | The scaffold, `src/core/` maths, angles, rng, events, types (world part), config, feel, schema, serialise, terrain, system, bodies, collide (the query), validate; `src/systems/`, fixtures, `tools/`; `src/render/` stage, theme, planet, pad and background views; `src/game/clock.ts`; `src/app/` loop |
| Core | `src/core/lander.ts`, `landing.ts`, `step.ts`, `journey.ts`, `world.ts`, `predict.ts`, `orbit.ts`, `strand.ts`, `readout.ts`, `flight.ts`, `fuzz.ts`, and their tests under `tests/core/`. It adds the lander's types to `core/types.ts`, the lander's fields to `Tuning` in `core/config.ts`, and owns the contact invariants in `resolveTuning` from here on |
| Game | Everything else under `src/game/`, `src/render/` (the lander, flame, wreck, trail, coast line, overlay views and `renderer.ts`), `src/ui/`, `src/app/` (`main.ts`, `frame.ts`, `host.ts`, `inputAdapter.ts`, `devStore.ts`, `testHook.ts`), `core/feel.ts` additions, and their tests, with `tests/e2e/` |

Core and Game work side by side in one tree. Neither commits: the closer does. The tree need not build in between. Core writes the shared types and every exported signature below first (bodies may throw), within its first minutes, so Game can typecheck against them.

A builder that needs a change in the other's file asks for it in its report, or makes the smallest change and says so.

## Shared types (Core writes these exactly; Game builds against them)

In `src/core/types.ts`:

```ts
/** Lander status. Everything from `crashed` up is a wreck, which `isWrecked` relies on. */
export const Status = Object.freeze({
  flying: 0, landed: 1, crashed: 2, water: 3, lava: 4, sun: 5, blackhole: 6,
} as const);
export type StatusId = (typeof Status)[keyof typeof Status];
export function isWrecked(status: StatusId): boolean;

/** Bits of `Lander.flags`: what the last step did. */
export const Flag = Object.freeze({
  contact: 1, impact: 2, warped: 4, thrust: 8, fuelOut: 16, atmo: 32, landed: 64, liftoff: 128,
} as const);

/** Which landing limit a touchdown broke first. `hull` is the hull striking the ground. */
export const Fail = Object.freeze({
  none: 0, tooFast: 1, sideways: 2, tilted: 3, spinning: 4, steep: 5, hull: 6,
} as const);
export type FailId = (typeof Fail)[keyof typeof Fail];

export const EventKind = Object.freeze({
  warp: 1, liftoff: 2, landed: 3, wrecked: 4, bounce: 5, banked: 6,
} as const);

export interface Lander {
  x: number; y: number; vx: number; vy: number;
  /** Radians, screen orientation. The way the engine pushes: the lander's "up". */
  heading: number;
  /** Radians per second, clockwise positive. */
  spin: number;
  /** Whole fuel units. One unit is one eighth of full throttle for one tick. */
  fuel: number;
  status: StatusId;
  /** Landed: the body ridden. Otherwise the last body touched, or -1. */
  body: number;
  /** Landed: offset from that body's centre. */
  offX: number; offY: number;
  /** Last contact surface, and the ground normal there (landed: the ground line's normal). */
  surface: SurfaceId; nx: number; ny: number;
  /** Landed: the pad's index in the compiled system, or -1 for open ground. */
  pad: number;
  airTicks: number;
  warpTicks: number;
  /** Body with the largest mu / d^2 at the start of the last flying step, -1 for none. */
  dominant: number;
  flags: number;
  /** Times the radial failsafe ran. Must stay 0. */
  recoveries: number;
}
```

The input, in `src/core/lander.ts`:

```ts
/** One tick's input as one whole number. turn: -8..8 (negative anticlockwise). throttle: 0..8. */
export function packInput(turn: number, throttle: number): number;
export function inputTurn(input: number): number;
export function inputThrottle(input: number): number;
export const INPUT_NONE: number; // turn 0, throttle 0

export function createLander(): Lander;
export function copyLander(to: Lander, from: Lander): void;
// A full tank is `tuning.fuelUnits`.
/** Lander up vector for a heading, and the world positions of its three discs. No allocation. */
export function landerParts(lander: Lander, tuning: Tuning, out: Float64Array /* [hx,hy, lx,ly, rx,ry] */): void;
```

The world, in `src/core/world.ts`:

```ts
export interface World {
  readonly system: System;
  readonly tuning: Tuning;
  tick: number;
  /** [x, y, vx, vy] per body at `tick`. */
  readonly bodies: Float64Array;
}
export function createWorld(system: System, tuning: Tuning): World;
export function copyWorld(to: World, from: World): void;
/** Put the lander on a pad: landed, full tank, riding the body, upright on the pad. */
export function placeOnPad(lander: Lander, world: World, pad: number): void;
/** One tick: add 1 to the tick, move the bodies, step the lander, watch the journey. Clears `events` first. */
export function advance(world: World, lander: Lander, journey: Journey, input: number, events: EventBuffer | null): void;
```

`step(lander, world, input, events)` in `src/core/step.ts` is what `advance` calls, and is exported for tests and the prediction.

The journey, in `src/core/journey.ts`:

```ts
export interface Journey {
  /** Pad index of the checkpoint: the last pad landed on. Starts as pad 0, the home pad. */
  checkpoint: number;
  /** Furthest banked distance from home, in u. */
  best: number;
}
export function createJourney(): Journey;
export function watchJourney(journey: Journey, lander: Lander, world: World, events: EventBuffer | null): void;
/** Back on the checkpoint pad: landed, full tank. The game calls it after `tuning.respawnTicks`. */
export function respawn(lander: Lander, journey: Journey, world: World): void;
/** Straight-line distance from the home pad's body to this pad's body, at their rails' centres. */
export function padDistance(world: World, pad: number): number;
```

Events (`src/core/events.ts`, lifted, with the record widened): each record has `kind`, `x`, `y`, `nx`, `ny`, `body`, `surface`, `pad`, the four landing measures `vn`, `vt`, `tilt` (radians), `spin` (rad/s), `slope` (radians), `fail: FailId`, `perfect: boolean`, and `value` (the distance gained, for `banked`). A `wrecked` event is raised for every wreck (a crash, a liquid, a star), with the status readable from the lander.

The coast line, in `src/core/predict.ts`:

```ts
export interface Coast {
  /** x, y pairs. */
  readonly points: Float64Array;
  count: number;
  /** Point indices where a new run starts (after a warp). */
  readonly breaks: Int32Array; breakCount: number;
  /** How it ended: 0 the horizon, 1 ground, 2 a wreck that is not ground (a star). */
  end: number;
  endBody: number; endSurface: SurfaceId;
  /** Where that body will be at the end tick (to draw a ghost of a moving body). */
  endBodyX: number; endBodyY: number;
  endTick: number;
  /** For ground: the landing measures on arrival with the present heading, and what they would be judged. */
  vn: number; vt: number; tilt: number; fail: FailId;
}
export function createCoast(tuning: Tuning): Coast;
/** Where the lander goes with the engine off, by the real step. Does not disturb `world` or `lander`. */
export function predictCoast(world: World, lander: Lander, coast: Coast): void;
```

The readout, in `src/core/readout.ts` and `src/core/orbit.ts`:

```ts
export interface Descent {
  /** Nearest planet by height, -1 for none in the system. */
  body: number;
  /** Height of the lowest foot above the ground under the lander, u. */
  height: number;
  /** Speed into the ground (positive is closing) and along it, against that body, u/s. */
  vn: number; vt: number;
  /** Angle between the lander's up and the local vertical, radians, signed. */
  tilt: number;
  /** The surface under the lander and its limits. */
  surface: SurfaceId; limitVn: number; limitVt: number; limitTilt: number;
}
export function createDescent(): Descent;
export function readDescent(world: World, lander: Lander, out: Descent): void;

export const FlightState = Object.freeze({ landed: 0, suborbital: 1, orbit: 2, escaping: 3 } as const);
/** Against the dominant body: the two-body estimate Planet Golf's `flightStatus` makes. */
export function flightState(world: World, lander: Lander): number;
```

`Tuning` (in `core/config.ts`) already holds what the game reads: `hullR`, `footR`, `footX`, `footY`, `reach`, `fuelUnits`, `respawnTicks`, and the per-surface limit tables `landVn`, `landVt`, `landTilt`, `landSpin`. `queryTerrain(terrain, tuning, q)` reads the disc radius from `q.r`. Dev multipliers (`DevTuning`): `gravity`, `thrust`, `turn`, `fuel`, `preview`, as the World builder left them. The game makes a new `Tuning` with `resolveTuning(CONFIG, dev)` when the panel changes a multiplier, and a new `World` with it. Landing limits on the panel are multipliers too (`dev.limits`, one number scaling every `vn`, `vt` and `tilt`): Core adds it.

## Physics

`docs/03-physics-spec.md` is the spec: The lander, The input, The tick, The step, Contact and the landing rule, The journey, Prediction, Stranded. Step 1 has one system, plain inverse-square gravity from every body, no gravity range, no active set, no boundary.

## Game

`docs/05-controls-and-ux.md` is the spec for the parts marked step 1, and `docs/02-architecture.md` for the frame and the session. Planet Golf's `src/game/game.ts`, `clock.ts`, `camera.ts`, `hudModel.ts`, `trail.ts`, `tunables.ts`, `input/keys.ts`, `src/ui/`, `src/app/frame.ts`, `host.ts`, `inputAdapter.ts`, `testHook.ts` and `src/render/renderer.ts`, `interpolate.ts`, `trailView.ts`, `predictionView.ts`, `dotLayout.ts` are the worked example: lift what fits, cut what is golf.

The test hook `window.__GL_TEST__` (dev and `--mode e2e` builds only) must let a spec: wait for ready; step the game a given number of ticks with a given input, with real time stopped; read the lander (position, velocity, heading, fuel, status, pad), the tick, the journey and the last wreck's reason; and set a dev multiplier.

## Gates

- `npm run check`
- `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run e2e` on the dev target, and `E2E_TARGET=e2e` and `E2E_TARGET=build` if the scaffold kept them
- `npm run systems`
- Core's tests include: a full burn is exactly the tank and adds exactly `thrust * fuel` in free space; a hover holds height; turn reaches its rate in the stated time; each landing limit just inside lands and just outside wrecks, on every solid surface; an upright landing on a pad of a small moon reads tilt 0; lift-off needs thrust above weight and raises one event; low throttle on a pad burns fuel and does nothing else; a landed lander rides a moving moon bit for bit; rubber bounces and has its stopping rule; no lander tunnels at any heading and spin (the failsafe count stays 0); a respawn lands on the checkpoint; the coast line's points equal a lander flown with the engine off, bit for bit; a fuzz of seeded random inputs for 120 s a case ends every flight landed, wrecked, in a true orbit or escaping, with no NaN and no failsafe recovery.
- The end-to-end suite: the smoke; a scripted flight through the hook that lifts off and lands on the second pad; a scripted wreck that shows its reason and respawns; the Tuning panel changing a multiplier.

## After the gates

The closer commits. A verifier who built none of it reads the step function, contact and the landing rule against `docs/03-physics-spec.md`, then flies the build in a browser by keyboard and reads the screenshots. The step's note goes in `docs/steps/1-fly.md`.
