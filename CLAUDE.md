# Galaxy Lander

A lunar lander game set in Planet Golf's world of small planets. You fly a lander by turning it and firing its engine, gravity from every body bends your path, and you set it down softly on a pad. The first mode is a race: take off, fly the route, land on the finish pad, fastest time wins. It can be raced alone against the clock and a ghost, or live against other players.

**Status: planned, not built (1 December 2026).** This repo holds the plan only. The docs below are the spec to build to. From M0 on they are kept true to what is built.

Planet Golf (`zolat/space-golf`, commit `870c50d` on branch `claude/new-project-planning-urixw8`) is the worked example and the source of the world: its bodies on rails, gravity, terrain, atmospheres, wormholes, look and tooling. `docs/08-planet-golf-lineage.md` says what is lifted from it, what is changed and what is left behind.

## Read these first

| Doc | Covers |
|---|---|
| `docs/01-game-design.md` | The game, the race rules, decisions proposed, scope, open questions |
| `docs/02-architecture.md` | Stack, layers, folder structure, loop, state machines |
| `docs/03-physics-spec.md` | The simulation: the world lifted from Planet Golf, the lander, the landing rule, determinism |
| `docs/04-track-format.md` | Track JSON schema, pads, rings, medals, series, validation |
| `docs/05-controls-and-ux.md` | Flying controls, camera, HUD, feedback, look |
| `docs/06-multiplayer.md` | The race room, the protocol, sync, the server, tests, what is trusted |
| `docs/07-build-plan.md` | Milestones, slices, testing, conventions, definition of done |
| `docs/08-planet-golf-lineage.md` | File by file: lift, change, write new or drop |

## Stack

TypeScript (strict), PixiJS v8, Preact with signals for the DOM HUD, Vite, Vitest, Playwright, Capacitor 8 (iOS first, Android second). The same pinned versions as Planet Golf at the lift, recorded in `docs/02-architecture.md` at scaffold time. Multiplayer adds a small WebSocket room server whose logic is pure TypeScript in this repo.

## Hard rules

1. `src/core/` is pure TypeScript. No DOM, no PixiJS, no Capacitor, no `Math.random`, no `Date`. It runs headless in Node, in a browser and in a server worker.
2. The core is bit-identical on every JavaScript engine. `sin`, `cos`, `atan2`, `exp` and `pow` are our own arithmetic in `src/core/maths.ts`, and the engine's versions are banned in `core/`. A recorded run replays to the same bits on a phone, a desktop and the server.
3. One step function moves a lander. Play, the trajectory preview, ghosts replayed from inputs, the autopilot, the fuzz and the server's replay check all call it. Never write a second, cheaper integrator.
4. The world is a formula of the tick. Bodies sit on rails, and a race's clock is the world's tick counted from GO. Nothing in `core/`, `game/` or `net/` reads a wall clock: time is passed in.
5. Landers never touch one another. Every racer flies alone in the same world, and other racers are drawn as ghosts. This is what keeps multiplayer simple and fair, so do not add lander to lander contact without the owner's word.
6. PixiJS imports are allowed only under `src/render/` and `src/editor/view/`. Game state never lives in display objects.
7. Physics numbers live in `src/core/config.ts` (hashed). Feel, display, save and network numbers live in `src/core/feel.ts` (not hashed). No magic numbers in systems.
8. Tracks are data (`src/tracks/*.json`), validated against the schema on load. No track logic in code.
9. `src/net/` is pure: the protocol, the room and the client's sync are state machines fed with messages and times. Sockets live in `src/platform/` and `server/`.
10. Nothing personal is stored or sent: no account, no email, no device id, no free text shown to strangers.
11. The level editor is dev-only and must not ship in store builds.
12. Australian English in all user-facing copy. No em dashes.

## Commands

None exist yet. Each arrives with the milestone named (`docs/07-build-plan.md`).

| Command | From | Does |
|---|---|---|
| `npm run dev` | M0 | Game with hot reload |
| `npm test` | M0 | Vitest: unit, physics properties, fuzz, regression goldens, track validation, net |
| `npm run lint` / `typecheck` / `format:check` / `check` | M0 | As in Planet Golf: layer boundaries, one `tsc` run per tsconfig, Prettier, and all of them with test and build |
| `npm run e2e` | M0 | Playwright: phone viewports by touch, a desktop viewport by mouse and keyboard. In the Claude Code cloud container run it as `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run e2e` and do not run `playwright install` |
| `npm run build` | M0 | Production web build. Fails if editor code or the test hook is in it |
| `npm run tracks` | M1 | Track validator on every track file and every series. `--strict`, `--probe` |
| `npm run autopilot` | M1 | Headless autopilot across every track: time, fuel and outcome per track. Exits 1 if a track is not finished. `--track <id>`, `--seeds N`, `--json` |
| `npm run golden` | M1 | Replays the regression goldens and says what differs. `--write` records them again |
| `npm run replay` | M1 | Replays a run record headless and prints its finish tick and state hash: `-- <file>` |
| `npm run format-track` / `track-check` | M3 | The track kit: canonical form, and one track held to a series track's standard |
| `npm run server` | M4 | The room server on Node for local play and tests |
| `npm run editor` | M5 | Track editor (dev server, desktop browser) |
| `npm run ios` / `npm run android` | M6 | Build, `cap sync`, open the native project |

## Working agreements

These are Planet Golf's, as the owner set them on 1 December 2026, carried over. The owner may change them for this repo.

- Work one milestone at a time (`docs/07-build-plan.md`). Do not start M2 until M1's core tests are green.
- The docs are the spec. Where they are silent, Planet Golf is a sensible default, not a requirement. Where a better design exists, take it and say so in the milestone summary.
- When the build departs from a doc, update the doc in the same change.
- When something is listed under Open questions, do not decide it silently. Build the simplest version, mark it `// OPEN:` and list it in the milestone summary.
- Run `npm test` and `npm run autopilot` before saying a milestone is done.
- Work is cut into slices: a whole feature, layer or removal, about half a day of agent work, set out by its end state, by who owns which files and by its gates. Inside a slice several builders work side by side in one working tree on files that do not overlap. A slice ends with one close and one check by an independent verifier who built none of it.
- Design as lightly as the decision allows: one designer and one critic for ordinary work. Several independent proposals and a judge are for decisions with real alternatives, or where a mistake would be costly and hard to see later.
- A build contract (`docs/design/`) gives the end state, the ownership and the gates of a slice or a milestone. Once built it is a record. The numbered docs are the spec, and they are kept true.
- A milestone closes with one playtest pass and one review, their findings fixed in one batch and checked once.

## Agent models and effort

When work is fanned out to sub-agents or workflows, pick the model and the effort per agent. Most work goes to `opus`. The top tier is kept for coordination and for the few places where a subtle mistake costs the most and tests are least likely to catch it.

| Kind of work | Model | Effort |
|---|---|---|
| Coordination: the main session that plans, launches and checks the work | Top tier | Session setting |
| The step function, contact and the landing rule (`src/core/step.ts`, `collide.ts`, `landing.ts`), and the deterministic maths (`maths.ts`): build | `opus` | xhigh |
| The same: verify | Top tier | high |
| Client sync and the race clock (`src/net/clockSync.ts`, `snapshots.ts`, `src/game/clock.ts`): verify | Top tier | high |
| Other core logic (route rules, run records, prediction, autopilot, fuzz, validator, goldens): build and verify | `opus` | high |
| Net protocol and room, game, render, UI, editor, native, server adapters, tooling: build and verify | `opus` | high |
| Milestone review: one finder for physics and numerics, one for controls and feel, one for multiplayer fairness | Top tier | high |
| Milestone review: every other finder, and all sceptics | `opus` | high |
| Playtest pass before a build is handed to the owner | Top tier | high |
| Design panels and spikes: the independent proposals | `opus` | high |
| Design panels and spikes: judging and the final synthesis | Top tier | high |
| Closing a slice | `opus` | high |
| Verifying a slice as a whole | The tier of the riskiest thing in it | high |
| Docs passes (make the docs match the code) | `sonnet` | medium |

- "Top tier" is the most capable model available, normally the session's own: leave the model unset so the agent inherits it.
- A verifier is never weaker than the builder it checks.
- Escalate on failure, not up front: when an `opus` agent's work fails its independent check, redo that piece on the top tier at high.
- Do not use `max` effort, and do not move any work other than docs passes down to `sonnet`, without the owner's say-so.
