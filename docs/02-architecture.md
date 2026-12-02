# Galaxy Lander: Architecture

Status: the plan after the pivot (2 December 2026). It is Planet Golf's architecture (`space-golf/docs/02-architecture.md`) with a lander at the centre and a generated galaxy round it. Folders and files appear with the step that first needs them.

## Overview

A deterministic, engine-agnostic simulation at the centre, with rendering, input, UI, network and platform code as replaceable shells around it. Planet Golf proved the shape over four milestones.

Three ideas carry the design:

1. **The world is a formula.** What is in a sector is a formula of the seed and the sector's place. Where each body is is a formula of the tick. So nothing about the world is stored beyond a seed and a tick, and nothing about it is ever sent over a network.
2. **Landers are independent.** A lander reads the world and its own input, never another lander.
3. **A hop is a record of inputs.** With a deterministic core, the record is the regression test and the bug report.

## Stack and why

| Choice | Reason |
|---|---|
| TypeScript, `strict: true` | As Planet Golf |
| PixiJS v8 | Only a renderer, which keeps the layering honest. The planet, star, black hole, atmosphere and gate views are lifted |
| DOM and CSS as Preact components fed by signals, for the HUD, the Tuning panel and menus | Crisp text, accessibility, safe-area CSS |
| Vite, Vitest, Playwright | As Planet Golf |
| Capacitor 8 (step 7) | Native shell for iOS and Android |
| WebSocket with JSON messages, and a room server whose logic is pure TypeScript (step 6) | `06-multiplayer.md` |

Versions are pinned to Planet Golf's pins at the lift (`space-golf/package.json` at `870c50d`):

| Package | Version | Kind |
|---|---|---|
| `@preact/signals` | 2.11.4 | dependency |
| `pixi.js` | 8.23.0 | dependency |
| `preact` | 11.2.0 | dependency |
| `zod` | 4.6.7 | dependency |
| `@eslint/js` | 10.0.1 | devDependency |
| `@playwright/test` | 1.65.1 | devDependency |
| `@types/node` | 22.20.7 | devDependency |
| `eslint` | 10.16.0 | devDependency |
| `eslint-config-prettier` | 10.1.9 | devDependency |
| `eslint-import-resolver-typescript` | 4.4.5 | devDependency |
| `eslint-plugin-boundaries` | 7.4.5 | devDependency |
| `globals` | 17.14.0 | devDependency |
| `prettier` | 3.10.1 | devDependency |
| `tsx` | 4.23.15 | devDependency |
| `typescript` | 6.0.3 | devDependency |
| `typescript-eslint` | 8.74.0 | devDependency |
| `vite` | 8.4.0 | devDependency |
| `vitest` | 5.1.2 | devDependency |

Node is 22.13.0 in `.nvmrc`. `ws`, `wrangler` and Capacitor are added and pinned in the step that first needs each.

## Layers

| Layer | Path | May import | Responsibility |
|---|---|---|---|
| Core | `src/core/` | nothing outside `core/`. `zod` in `schema.ts` only | Maths, RNG, config and tuning, the system schema and serialiser, terrain build, compile, rails, the lander, the step, contact and the landing rule, the journey (banking and the checkpoint), the world with its active set, sectors and the generator, hop records, prediction, orbit analysis, the strand watch, validator, autopilot, fuzz. Pure and headless |
| Net (step 6) | `src/net/` | `core/` | Message types and codec, the room state machine, the client's connection state machine, clock offset estimate, the snapshot buffer that draws rivals. Pure: messages and times in, messages and state out |
| Game | `src/game/` | `core/`, `net/` | The session, sector streaming, input controllers, the fixed-step clock, camera model, prediction, the scanner, HUD model, the app-level flow, finds, hints |
| Render | `src/render/` | `core/`, `game/` (read only), PixiJS | Draws state. Owns no gameplay state |
| UI | `src/ui/` | `game/`, Preact | DOM HUD, menus, the map's labels, settings, hints |
| Platform (step 4) | `src/platform/` | Capacitor, browser APIs | Storage, the WebSocket transport, haptics, audio session, lifecycle |
| App | `src/app/` | every layer under `src/`, plus `src/systems/` data | Bootstraps, owns the loop, wires layers together |
| Server (step 6) | `server/` | `src/core/`, `src/net/`, Node built-ins, `ws`, the Workers runtime types | The room server's adapters |
| Tools | `tools/` | `core/`, `net/`, system data, Node built-ins, npm packages other than PixiJS and Capacitor | The galaxy CLI and contact sheet, golden generator, validator CLI, replay CLI, autopilot CLI, bundle check |

The enforcement is Planet Golf's, lifted in step 1: `eslint-plugin-boundaries` with the table held in three places (here, `eslint.config.js`, `tests/lint/boundaries.test.ts`), one `tsc` run per tsconfig so each kind of code is checked against only the globals it has, and the purity lint blocks for `core/` and `game/`. A layer is added to all three when its folder is created: step 1 has `core`, `game`, `render`, `ui`, `app`, `src/systems` (data), `tools` and `tests`. The hot-path files whose functions may not allocate (outside functions named `create*`) are `step.ts`, `collide.ts`, `bodies.ts`, `world.ts`, `predict.ts`, `events.ts`, `lander.ts`, `landing.ts` and `journey.ts` (`tests/lint/core-rules.test.ts`). Engine-dependent `Math` functions and `**` are banned in `core/` outside `maths.ts`.

## Folder structure

As it will stand after step 3. Files marked with a step number come later.

```
src/
  core/      maths.ts  angles.ts  rng.ts  types.ts  config.ts  feel.ts  events.ts
             schema.ts  serialise.ts  terrain.ts  system.ts  bodies.ts  collide.ts
             lander.ts  landing.ts  step.ts  journey.ts  world.ts  predict.ts
             orbit.ts  readout.ts  strand.ts  validate.ts  flight.ts  fuzz.ts
             run.ts (2)  sector.ts (3)  generate.ts (3)  names.ts (3)  autopilot.ts (5)
  game/      types.ts  session.ts  clock.ts  trail.ts  game.ts  hudModel.ts
             camera.ts  tunables.ts  wreck.ts  touchdown.ts (2)  anchors.ts (2)
             streaming.ts (3)  scanner.ts (3)
             flow.ts (4)  finds.ts (4)  mapModel.ts (4)
             input/  controller.ts  keys.ts  buttons.ts (2)  stick.ts (2)  gestures.ts (2)
  render/    stage.ts  renderer.ts  theme.ts  interpolate.ts  planetGeometry.ts
             planetView.ts  background.ts  starView.ts (2)  blackHoleView.ts (2)
             atmosphereView.ts (2)  gateView.ts (2)  padView.ts  landerShape.ts
             landerView.ts  flameView.ts  wreckView.ts  trailView.ts  predictionView.ts
             dotLayout.ts  glowTexture.ts  viewMaths.ts  viewParts.ts
             overlayView.ts (2)  mapView.ts (4)
  ui/        hud.tsx  hudSignals.ts  actions.ts  strings.ts  format.ts  styles.ts
             components/  sheets/ (4)
  platform/  storage.ts (4)  socket.ts (6)
  app/       main.ts  loop.ts  frame.ts  host.ts  inputAdapter.ts  systems.ts
             devStore.ts  testHook.ts
             save.ts (4)  persistence.ts (4)
  net/       (6)
  systems/   home.json  and set pieces (5)
server/      (6)
tools/       validate-systems.ts  check-bundle.ts  golden.ts (2)  replay.ts (2)
             galaxy.ts (3)  autopilot.ts (5)
tests/       core/  game/  app/  render/  ui/  lint/  tools/  systems/  e2e/  helpers/
             fixtures/systems/  golden/ (2)
```

The files of `src/core/` are listed in dependency order: each imports only from files before it.

## Data flow per frame

Planet Golf's loop (`createFrameRunner`), carrying a lander:

1. The clock (`game/clock.ts`) says how many ticks this frame runs: Planet Golf's fixed-step accumulator, at most 8 ticks a frame, backlog dropped. (In a room, step 6, the tick follows the shared clock instead.)
2. Input samples go to the active controller, which writes the tick's packed input.
3. Between ticks, from step 3: if the lander's sector has changed, `game/streaming.ts` rebuilds the world's active set from the sector cache, compiling any sector not yet seen.
4. Each tick: `advance(world, lander, journey, input, events)` moves the bodies, steps the lander with the input and watches the journey. The session reacts to the step's events: lift-off, landed, wrecked (banked from step 2). Trail, camera and the drawn-only wreck run one tick (the touchdown settle comes later). The test hook can give every tick's input in place of the controller's (`Command` `script`).
5. Commands are applied at the frame start, before the ticks (R, the Tuning panel, the test hook). A change on the Tuning panel makes a new `Tuning` with `resolveTuning(CONFIG, dev)` and a new world with it, moved to the old world's tick with core's `seek` (rails do not depend on the tuning); the lander is kept, its fuel cut to a smaller tank, and the coast line's buffer made again for the preview length.
6. Once a frame, after the ticks: the coast prediction through the core's own step (only while flying), the descent readout, the flight state, the scanner's markers (step 3), the HUD model.
7. Render draws from a frame interpolated between the last two ticks, in coordinates relative to the camera's sector. The HUD model (and from step 2 the screen anchors) is pushed into signals in one batch.

## The session (`game/session.ts`)

| State | Enters when | Leaves when |
|---|---|---|
| `landed` | The game loads on the checkpoint pad. A good touchdown. A respawn | Lift-off |
| `flying` | Lift-off | A touchdown or a wreck |
| `wrecked` | A crash, a hazard | The respawn delay (`tuning.respawnTicks`), then `landed` on the checkpoint pad |

R respawns at once from any state: the lander is put on the checkpoint pad and the session is `landed` on the same frame, with no delay (step 1). The session keeps the last wreck's reason (its status, the limit broken first, the measure and the limit) for the toast.

`stranded` is a flag, as in Planet Golf. A sheet over the game pauses the world. There is no game over.

## Key patterns

Planet Golf's, kept: one step function; a world; structure-of-arrays for bodies; controllers describe and do not draw; all text is DOM; compiled, frozen systems stamped with the config hash; events out, not callbacks in; no allocation in the step.

New here:

- **The input is one integer.** Controllers produce it, the step consumes it, the recorder stores it, the autopilot emits it.
- **The active set.** The world holds only the bodies near the lander. The step never knows the galaxy is endless.
- **Generation off the frame.** A sector is compiled when the lander comes within a sector of it, spread over frames or in a worker if a frame would be dropped, so the step and the renderer only ever see finished sectors.
- **Camera-relative drawing.** The simulation uses plain `Float64` coordinates from home. The renderer subtracts the camera sector's origin before anything reaches PixiJS.
- **Drawn-only aftermath.** A good landing's settle on the legs (`game/touchdown.ts`) and a wreck's tumbling pieces (`game/wreck.ts`) never feed the simulation, as Planet Golf's cup settle does not.
- **Pure network logic** (step 6). `net/` never opens a socket or reads a clock.

## End-to-end tests

Planet Golf's three targets (`dev`, `e2e`, `build`), its projects (phone portrait by touch, desktop by mouse and keyboard, phone landscape smoke) and the test hook, `window.__GL_TEST__`, that exists only in dev and `--mode e2e` builds (`tools/check-bundle.ts` fails a production build that holds its name). Step 1 lifts the harness with one smoke spec, and each step adds what it built. CI runs the `e2e` and `build` targets, one job each with no shards; `dev` is a local gate. The ports are Planet Golf's plus 100 (dev 5473, e2e 4573, build 4673). In the cloud container run `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run e2e`.

## Persistence (step 4)

Planet Golf's one versioned save document behind a `SaveStore`, lifted. It holds the galaxy's seed and the hash of the rules it was made under, the tick, the checkpoint pad's identity, the best distance, the finds (compact identities, capped), settings, the hint memory and the Tuning overrides. Nothing personal.

A save made under other rules points into a galaxy that no longer exists. It is kept, and the player starts again from home with their old best shown as a record of the earlier galaxy. `// OPEN:`

## Constraints and gotchas

- Everything under Planet Golf's "Constraints and gotchas" still holds: `Float64` in the core, no smoothing of sim state, device pixel ratio capped, no test hook in a production build, a build that starts under a content security policy with no eval.
- PixiJS vertex positions are 32-bit. Never hand it a world coordinate: far from home two neighbouring vertices would round to the same place.
- A change to `CONFIG` changes the config hash. A change to `CONFIG.galaxy` changes the galaxy for everyone. Make either on purpose and say so in the step's note.
