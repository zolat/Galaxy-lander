# Galaxy Lander: Architecture

Status: a plan (1 December 2026). Nothing is built. This is Planet Golf's architecture (`space-golf/docs/02-architecture.md`) with a lander at the centre and a network layer beside the game.

## Overview

A deterministic, engine-agnostic simulation at the centre, with rendering, input, UI, network and platform code as replaceable shells around it. Planet Golf proved the shape over four milestones. Galaxy Lander keeps it and leans on it harder: the same pure core runs in the game, in the tools, in a ghost's replay and on the room server.

Three ideas carry the design:

1. **The world is a formula of the tick.** Every client that knows the tick knows where every planet is. Nothing about the world is ever sent over the network.
2. **Landers are independent.** A lander reads the world and its own input, never another lander. So a racer's flight is computed on that racer's device alone and is never corrected by anyone else.
3. **A run is a record of inputs.** With a bit-identical core, the record is the ghost, the golden and the proof.

## Stack and why

| Choice | Reason |
|---|---|
| TypeScript, `strict: true` | As Planet Golf |
| PixiJS v8 | Only a renderer, which keeps the layering honest. The planet, star, black hole, atmosphere and gate views are lifted |
| DOM and CSS as Preact components fed by signals, for the HUD, the Tuning panel, menus and the lobby | Crisp text, accessibility, safe-area CSS |
| Vite, Vitest, Playwright | As Planet Golf. Playwright also drives two and three pages against a local room server, and runs the determinism spec in three engines |
| Capacitor 8 | Native shell for iOS and Android |
| WebSocket, JSON messages | Works in browsers, web views and every host. Small messages at about 12 a second per racer. A binary form is a later change inside one codec file |
| The room server: pure logic in `src/net/room.ts`, a Node adapter (`ws`) for development and tests, a Cloudflare Durable Object adapter for production | The logic is tested headless with no socket. The host is the owner's choice (`06-multiplayer.md`) and changing it is one adapter |

Versions are pinned at M0 to Planet Golf's pins at the lift (`space-golf/package.json` at `870c50d`) and listed here then. `ws`, `wrangler` and Capacitor are added and pinned in the milestone that first needs each.

## Layers

| Layer | Path | May import | Responsibility |
|---|---|---|---|
| Core | `src/core/` | nothing outside `core/`. `zod` in `schema.ts` only | Deterministic maths, RNG, config and tuning, track schema and serialiser, terrain build, track compile, rails, the lander, the step, contact and the landing rule, route rules, the world loop, run records and replay, prediction, orbit analysis, the strand watch, validator, autopilot, fuzz and probes. Pure, headless, the same bits on every engine |
| Net | `src/net/` | `core/` | Message types and codec, the room state machine, the client's connection state machine, clock offset estimate, the snapshot buffer that draws rivals. Pure: messages and times in, messages and state out. No socket, no clock, no DOM |
| Game | `src/game/` | `core/`, `net/` | The race session, the racers (the player, ghosts, rivals), input controllers, the fixed-step clock, camera model, prediction, HUD model, the app-level flow, progress and medals, hints |
| Render | `src/render/` | `core/`, `game/` (read only), PixiJS | Draws state. Owns no gameplay state |
| UI | `src/ui/` | `game/`, Preact | DOM HUD, menus, lobby, results, settings, hints |
| Platform | `src/platform/` | Capacitor, browser APIs | Storage, the WebSocket transport, haptics, audio session, lifecycle. Web fallbacks for each |
| App | `src/app/` | every layer under `src/` except `editor/`, plus `src/tracks/` data | Bootstraps, owns the loop, wires layers together |
| Editor | `src/editor/` | `core/`, `game/`, `render/`, track data, Preact. PixiJS only under `editor/view/` | Dev-only tool, separate Vite entry |
| Server | `server/` | `src/core/`, `src/net/`, Node built-ins, `ws`, the Workers runtime types | The room server's adapters: sockets, timers and the wall clock handed to `net/room.ts` |
| Tools | `tools/` | `core/`, `net/`, track data, Node built-ins, npm packages other than PixiJS and Capacitor | Autopilot CLI, golden generator, track validator CLI, replay CLI, the track kit, bundle check, native build wrapper |

The enforcement is Planet Golf's, lifted: `eslint-plugin-boundaries` with the table held in three places (here, `eslint.config.js`, `tests/lint/boundaries.test.ts`), one `tsc` run per tsconfig so each kind of code is checked against only the globals it has, and the purity lint blocks. Changes:

- `src/net/` gets the pure-game block and a `tsconfig.net.json` with ES2022 globals only, as `core/` and `game/` have. `WebSocket`, `fetch`, timers and `Date` are errors there.
- `core/` bans every function on Planet Golf's engine-maths list (`eslint.config.js`, `ENGINE_DEPENDENT_MATH`: the trigonometric, inverse and hyperbolic functions, `exp`, `expm1`, the logarithms, `pow`, `hypot`, `cbrt`) and `**` everywhere, `maths.ts` included (hard rule 2). Planet Golf excepts `maths.ts`. Galaxy Lander does not.
- `server/` gets `tsconfig.server.json`. A server adapter may read the clock and set timers. The room logic it calls may not.

## Folder structure

```
src/
  core/      maths.ts  angles.ts  rng.ts  types.ts  config.ts  feel.ts  events.ts
             schema.ts  serialise.ts  terrain.ts  track.ts  bodies.ts  collide.ts
             lander.ts  landing.ts  step.ts  route.ts  world.ts  run.ts  predict.ts
             orbit.ts  strand.ts  validate.ts  flight.ts  autopilot.ts  fuzz.ts  probe.ts
  net/       protocol.ts  codec.ts  room.ts  client.ts  clockSync.ts  snapshots.ts
  game/      types.ts  session.ts  racers.ts  rules.ts  clock.ts  events.ts  trail.ts
             game.ts  hud.ts  hudModel.ts  anchors.ts  predictions.ts  camera.ts
             tunables.ts  touchdown.ts  wreck.ts  flowTypes.ts  flow.ts  flowView.ts
             progress.ts  medals.ts  ghosts.ts  hints.ts  lobby.ts
             input/  controller.ts  buttons.ts  stick.ts  keys.ts  gamepad.ts
                     gestures.ts  layout.ts
  render/    stage.ts  renderer.ts  theme.ts  interpolate.ts  planetGeometry.ts
             planetView.ts  levelDecor.ts  background.ts  starView.ts  blackHoleView.ts
             atmosphereView.ts  gateView.ts  padView.ts  ringView.ts  landerView.ts
             flameView.ts  ghostView.ts  wreckView.ts  trailView.ts  predictionView.ts
             overlayView.ts  dotLayout.ts  glowTexture.ts  viewMaths.ts
  ui/        hud.tsx  hudSignals.ts  strings.ts  format.ts  styles.ts
             components/  sheets/
  platform/  storage.ts  socket.ts
  app/       main.ts  loop.ts  frame.ts  host.ts  appFlow.ts  inputAdapter.ts
             params.ts  viewport.ts  tracks.ts  save.ts  persistence.ts  netRunner.ts
             devStore.ts  testHook.ts
  editor/    main.ts
  tracks/    01-hop.json ...  attract.json  series/01-<id>.json
server/      node.ts  worker.ts
tools/       autopilot.ts  golden.ts  validate-tracks.ts  replay.ts  series.ts
             convert-golf-levels.ts  check-bundle.ts  native.ts
             format-track.ts  track-check.ts
tests/       app/  core/  net/  server/  e2e/  e2e-support/  fixtures/tracks/  game/
             golden/  helpers/  tracks/  lint/  platform/  render/  tools/  ui/
```

The files of `src/core/` are listed in dependency order: each imports only from files before it.

## Data flow per frame

Planet Golf's loop (`createFrameRunner`), with two changes: several racers, and a clock that can follow a shared start.

0. The flow runner applies queued flow events (a sheet's buttons, a room message that changes the screen) and loads a track if asked.
1. The net runner (`app/netRunner.ts`) hands every message that arrived since the last frame, with its arrival time, to `net/client.ts`, and sends what the client wants sent.
2. The clock (`game/clock.ts`) says how many ticks this frame runs. Single player: Planet Golf's fixed-step accumulator, at most 8 ticks a frame, backlog dropped. Multiplayer: the tick the shared clock says it is now, minus the tick the world is at, so a slow frame is caught up and never stretches the race (`06-multiplayer.md`, Fairness).
3. Input samples go through the gesture arbiter to the active controller, which writes the tick's packed input.
4. Each tick: `advance(world, events)` moves the bodies, then steps the player's lander with the input and watches its route. The run recorder takes the input. Ghosts replayed from inputs take one `step` each from their own records. The session reacts to the step's events: lift-off, landed, crashed, a ring, a refuel, finished. Trail, camera and the drawn-only touchdown and wreck run one tick.
5. Once a frame, after the ticks: the coast prediction through the core's own step, the flight readout, the rivals' drawn states from the snapshot buffer at the display tick, the HUD model.
6. The net client is given the player's state for the frame and decides whether a snapshot is due.
7. Render draws from a frame interpolated between the last two ticks. The HUD model and the anchors are pushed into signals in one batch.

## State machines

**The race session** (`game/session.ts`), one per loaded track:

| State | Enters when | Leaves when |
|---|---|---|
| `attract` | The title loads. An autopilot run plays behind the title | Never |
| `countdown` | A track loads, a restart, a room's start. The world runs from a negative tick. Input is read but the lander is held | Tick 0 |
| `racing` | Tick 0 | The route is finished, or the room ends the race |
| `wrecked` | A crash, a hazard, the boundary, a respawn press. A sub-state of racing: the clock runs | The respawn delay, then back on the checkpoint pad |
| `finished` | The finish pad is landed with the route complete | A restart, the next track, the room's lobby |

`stranded` is a flag on `racing`, as in Planet Golf.

**The app-level flow** (`game/flow.ts`): Planet Golf's stack of sheets over a track, with the lobby, the countdown and the results added as screens.

**The room** (`net/room.ts`) and **the client's connection** (`net/client.ts`): `06-multiplayer.md`.

## Key patterns

Planet Golf's, kept: one step function; a world; structure-of-arrays for bodies; controllers describe and do not draw; all text is DOM; compiled, frozen tracks stamped with the config hash; events out, not callbacks in; no allocation in the step.

New here:

- **Racers.** `game/racers.ts` holds a list: the player (stepped from live input), ghosts (stepped from a record, or drawn from keyframes), rivals (drawn from the snapshot buffer). The renderer and the HUD read the list and do not care which kind a racer is. Single player is a list of one or two.
- **The input is one integer.** Controllers produce it, the step consumes it, the recorder stores it, the autopilot emits it.
- **Record first.** The recorder runs on every run from M2, before ghosts or multiplayer exist, so every bug report can carry the run that showed it.
- **Pure network logic.** `net/` never opens a socket or reads a clock. A test builds a room and four clients in memory, joins them with a fake network that delays, drops, repeats and reorders, and runs a whole race in milliseconds.
- **Drawn-only aftermath.** A good landing's settle on the legs (`game/touchdown.ts`) and a wreck's tumbling pieces (`game/wreck.ts`) are small physical models in the game layer that never feed the simulation, a preview or a time, as Planet Golf's cup settle is.

## End-to-end tests

Planet Golf's three targets (`dev`, `e2e`, `build`), three projects (phone portrait by touch, desktop by mouse and keyboard, phone landscape smoke) and the test hook that exists only in dev and `--mode e2e` builds. Added:

- `determinism.spec.ts` in Chromium, WebKit and Firefox. The three-engine run is a CI gate: CI installs the two extra browsers. The cloud container has Chromium only, so there the spec runs in one engine and a milestone is not closed on that alone.
- `room.spec.ts`: two and three pages join a room on `npm run server`, race with scripted inputs, lose and regain a socket, and agree on the results.

## Persistence

Planet Golf's one versioned save document behind a `SaveStore`, lifted. It holds settings (only the keys the player changed), progress (best time by series id and track id, with its config hash), ghosts (the run record of each best, with a size cap and oldest-first eviction), the hint memory, the Tuning overrides, and for multiplayer a random room seat token so a player whose socket dropped, or who reloaded, can take their seat back. A run in flight is not saved: a reload in the middle of a room race is out of that race. Nothing personal: no name, no device id, no account.

## Constraints and gotchas

- Everything under Planet Golf's "Constraints and gotchas" still holds: `Float64` in the core, no smoothing of sim state, device pixel ratio capped, no editor code or test hook in a production build, a build that starts under a content security policy with no eval.
- A content security policy now needs `connect-src` for the room server's address.
- A web view that goes to the background stops its timers. In single player the race pauses. In multiplayer the race goes on without you (`06-multiplayer.md`).
- A change to `CONFIG` changes the config hash, which retires every saved ghost and stops players on different builds from sharing a room. Retune on purpose and say so in the release notes.
