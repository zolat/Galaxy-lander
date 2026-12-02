# Galaxy Lander: Lineage from Planet Golf

Status: written on 1 December 2026 for the race plan, and still the list to lift by after the pivot of 2 December, with three changes of reading:

- **Lift on demand.** Files come over when a step needs them (`07-build-plan.md`), not all in one go. The "Lifted so far" table at the end is the record.
- **Names.** Where this list says track, read system (`src/systems/`, `core/system.ts`). `route.ts` is `journey.ts`. Series, medals and rings are gone. `sector.ts`, `generate.ts` and `names.ts` are new.
- **Maths.** `maths.ts` is lifted as it is (engine aliases) in step 1 and rewritten in plain arithmetic in step 5.

## The source

Planet Golf is the repo `zolat/space-golf`. Everything here refers to commit `870c50d` ("Docs: M4 as built") on branch `claude/new-project-planning-urixw8`. That repo's `main` held only an initial commit on 1 December 2026, so lift from the commit, not from `main`.

At that commit Planet Golf has M0 to M4 built and green: about 8,000 lines of core, 14,000 of game, render and app, a full test suite, and its build paused on the owner's word.

## Why lift and not share

The plan copies files into this repo. It does not make a shared package, a submodule or a monorepo.

- The two cores will differ where it matters most: the step, contact, the surfaces, the config and so the config hash, and the maths under all of it. A shared package would hold little more than rails and terrain, and would tie the two games' goldens together.
- Planet Golf's build is paused and its goldens are recorded. Pulling its core out from under it is risk with no gain for it.
- A copy with a recorded source is easy to reason about: this file says which commit, and each file below says what happened to it.

If a third game comes, or the two cores turn out to stay close, a shared `world` package is worth another look. `// OPEN:` for the owner.

## What "lift" means

Copy the file and its tests, rename golf words (level to track where it is the file format, course to series), point the maths at the new `maths.ts`, and get its tests green. Behaviour is not changed in the same step. A file marked "change" is lifted first and changed after, in its own commit, so the diff shows what Galaxy Lander did to it.

## Core (`src/core/`)

| Planet Golf file | Fate | Notes |
|---|---|---|
| `maths.ts` | Write new | The same exports, implemented in arithmetic. Hard rule 2 |
| `angles.ts`, `rng.ts`, `events.ts` | Lift | |
| `types.ts` | Change | Keep `BodyKind`, `Terrain`, `Body`, `F64`, flags. New `Surface` set. Drop `Ball`, `Club`, `Launch`, `BoostFrame`. Add `Lander`, the input, route and run types |
| `config.ts` | Change | Keep the pattern (`frozenCopy`, `deriveConfig`, `resolveTuning` with invariants, `configHash`) and the world groups (`sim`, `gravity`, `hazard`, `wormhole`, `terrain`, `view`, `limits`, `validate`, `eps`, `events`, `orbit`, `stranded`). New groups: `lander`, `landing`, `pad`, `route`, `autopilot`. The groups that are not hashed move to a new `feel.ts` |
| `schema.ts`, `serialise.ts` | Change | Body, terrain, atmosphere, wormhole and bounds as they are. Track fields in place of `par`, `tee`, `hole`, `flyHint` |
| `terrain.ts` | Change | The build is kept. The paint and flat rules serve pads in place of the tee and the green, and the surface set changes |
| `level.ts` | Change, as `track.ts` | Compile pads, rings and the track hash |
| `bodies.ts` | Lift | It is already a formula of the tick and works at a negative one, which the countdown uses. The angle is reduced to one turn before `sin` and `cos` |
| `collide.ts` | Change | Keep `queryTerrain` and its guarantees. It reads `tuning.ballR` today: it takes the disc's radius as an argument, and each terrain's search window is built from the largest disc. The response (bounce, scrub, roll) goes: contact is judged by `landing.ts` |
| `ball.ts` | Write new, as `lander.ts` | Place on a pad, lift off. Respawn is in `route.ts`, with the checkpoint |
| `boost.ts` | Drop | Thrust is along the heading |
| `step.ts` | Write new | On Planet Golf's order: gravity and air, thrust, kick, drift with sub-moves, stars, gates, bounds |
| (none) | Write new | `landing.ts`, `route.ts`, `run.ts` |
| `world.ts` | Change | A world holds the track, the tuning, the tick and the body buffer. Landers are passed in. `createWorld` and `seek` refuse a negative tick today and must allow one |
| `predict.ts` | Change | The coast line from `predictFlight`. `predictShot` goes |
| `orbit.ts`, `strand.ts` | Change | Both take a `Ball` and read its grace count. They take a lander, and the closed-orbit floor uses the lander's reach, not a disc's radius |
| `validate.ts` | Change | World rules kept. Golf rules replaced by pad, ring, thrust and medal rules |
| `flight.ts` | Change | The runner flies an input list and counts what happened |
| `bot.ts` | Write new, as `autopilot.ts` | Planet Golf's seeded search is the model for the search, not for the plan |
| `fuzz.ts`, `probe.ts` | Change | Random inputs in place of random shots |

## Game (`src/game/`)

| Planet Golf file | Fate | Notes |
|---|---|---|
| `clock.ts` | Change | Add the room mode that follows a shared clock |
| `camera.ts` | Change | Keep the model, easing, map, zoom and pan. New boxes for descent |
| `flow.ts`, `flowTypes.ts`, `flowView.ts` | Change | Keep the sheet stack. New screens |
| `game.ts`, `events.ts`, `anchors.ts`, `tunables.ts`, `trail.ts`, `predictions.ts`, `hud.ts`, `hudModel.ts`, `hints.ts`, `hintMemory.ts` | Change | The frame's shape is kept. What it carries is a lander's |
| `input/gestures.ts`, `input/layout.ts`, `input/keys.ts` | Lift, then change | The arbiter that owns every pointer is kept as it is |
| `input/controller.ts` | Change | The interface. A controller writes the tick's input |
| `input/drag.ts`, `input/thrust.ts` | Drop | Replaced by `buttons.ts`, `stick.ts`, `gamepad.ts` |
| `session.ts`, `rules.ts` | Write new | The race session |
| `progress.ts`, `scoring.ts` | Write new, as `progress.ts`, `medals.ts` | Times in place of strokes. The save's shape is the model |
| `record.ts` | Drop | The run record is `core/run.ts` |
| `cupSettle.ts` | Drop | Its idea, a drawn-only physical settle, is the model for `touchdown.ts` and `wreck.ts` |
| `golfer.ts` | Drop | |
| (none) | Write new | `racers.ts`, `ghosts.ts`, `lobby.ts` |

## Render (`src/render/`)

| Planet Golf file | Fate |
|---|---|
| `stage.ts`, `renderer.ts`, `theme.ts`, `interpolate.ts`, `viewParts.ts`, `planetGeometry.ts`, `planetView.ts`, `levelDecor.ts`, `background.ts`, `starView.ts`, `blackHoleView.ts`, `atmosphereView.ts`, `gateView.ts`, `trailView.ts`, `predictionView.ts`, `overlayView.ts`, `dotLayout.ts`, `glowTexture.ts`, `viewMaths.ts` | Lift, with the surface colours changed |
| `flagView.ts` | Change, as `padView.ts` |
| `ballView.ts`, `ballSize.ts` | Write new, as `landerView.ts`, `flameView.ts` |
| `golferView.ts` | Drop |
| (none) | Write new: `ringView.ts`, `ghostView.ts`, `wreckView.ts` |

## UI, app, platform

| Planet Golf | Fate | Notes |
|---|---|---|
| `ui/hud.tsx`, `hudSignals.ts`, `hudWords.ts`, `actions.ts`, `styles.ts`, `format.ts`, `sheets/Sheets.tsx`, `Sheet.tsx`, `sheetKeys.ts`, `ConfirmSheet.tsx`, `MenuSheet.tsx`, `SettingsSheet.tsx`, `HowToSheet.tsx`, `components/Toast.tsx`, `HintLine.tsx`, `FloatLabels.tsx`, `KeyHint.tsx`, `FuelBar.tsx`, `StatusChip.tsx`, `DevPanel.tsx` | Lift, then change | The sheet framework, focus rules and the Tuning panel are kept |
| `ui/strings.ts` | Write new | The module's rule is kept: every word in one place |
| `ui/components/TopBar.tsx`, `BottomRow.tsx`, `ClubToggle.tsx`, `ThrustLabels.tsx`, `RestartOffer.tsx`, `sheets/CardSheet.tsx`, `ScorecardSheet.tsx`, `HolesSheet.tsx`, `TitleSheet.tsx` | Change or replace | The race bar, descent panel, result card, track list, lobby and results |
| `app/main.ts`, `loop.ts`, `frame.ts`, `host.ts`, `appFlow.ts`, `inputAdapter.ts`, `params.ts`, `viewport.ts`, `levels.ts`, `save.ts`, `persistence.ts`, `devStore.ts`, `testHook.ts` | Lift, then change | `levels.ts` becomes `tracks.ts`. New `netRunner.ts` |
| `app/strandShot.ts` | Drop | It finds a golf shot that strands the ball, for an end-to-end test. The lander's test hook scripts inputs instead |
| `platform/storage.ts` | Lift | New `socket.ts` |

## Tools, tests, scaffold

| Planet Golf | Fate |
|---|---|
| `package.json`, the five `tsconfig*.json`, `eslint.config.js`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `.github/workflows/ci.yml`, `.nvmrc`, `.npmrc`, `.gitignore`, the Prettier files, `index.html` | Lift, renamed, with the `net/` and `server/` layers and their tsconfigs added |
| `.claude/skills/pixijs` | Lift |
| `.claude/skills/level-design`, `docs/09-level-design-guide.md` | Model for a `track-design` skill and guide in M3 |
| `tools/validate-levels.ts`, `golden.ts`, `check-bundle.ts`, `native.ts`, `courses.ts`, `level-source.ts`, `format-level.ts`, `level-check.ts` | Lift, then change, under their new names |
| `tools/bot.ts` | Write new, as `autopilot.ts` |
| `tools/convert-poc-levels.ts` | Model for `convert-golf-levels.ts` |
| `tools/course-audit.ts`, `shot-sweep.ts` | Not lifted. A track audit is decided in M3 |
| `tests/lint/*`, `tests/test-files.test.ts`, `tests/helpers/*`, `tests/e2e/helpers/*`, `tests/e2e-support/*` | Lift |
| `tests/core/` world tests: `angles`, `rng`, `events`, `bodies`, `terrain`, `free-flight`, `atmosphere`, `wormhole`, `orbit`, `determinism`, `alloc`, `schema`, `serialise`, `config` | Lift, then change where the file they test changes |
| `tests/core/` ball tests: `contact`, `rest`, `tunnel`, `phase`, `ball`, `cup`, `thrust`, `boost`, `predict`, `bot`, `fuzz`, `probe`, `flight` | Model for the lander's tests |
| `tests/golden/*`, `tests/fixtures/levels/*` | The format and the coverage test are the model. The cases are new |
| `src/levels/*.json` | Input to `convert-golf-levels.ts` |
| `poc/` | Not lifted |

## What Planet Golf's docs taught that this plan takes on

- Hit one control and keep it: build the candidates behind one interface, judge by play, delete the rest (its M3, and `one-scheme.md`).
- Put every feel number on a Tuning panel before asking the owner to judge.
- The route to a hole, here a finish, belongs in the core so tools and the game cannot disagree.
- A drawn-only settle can feel physical without touching the simulation (its cup settle).
- Keep the docs true, mark every undecided thing `// OPEN:`, and stop when the owner says stop.

## Carrying a fix between the two

A bug found in a lifted file here is likely in Planet Golf too, and the other way round. When one is fixed, note it in the milestone summary with the file and the commit, so it can be carried across by hand when the other repo is next worked on. Nothing is synced automatically.

## Lifted so far

One row a step, filled in when the step closes: what came over, from which commit, and what was changed on the way.

| Step | Lifted | Changed on the way |
|---|---|---|
| 1, world and scaffold (from `870c50d`) | Scaffold: `package.json` (the same pins), `.nvmrc`, `.npmrc`, `.gitignore`, the Prettier files, `index.html`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, the five tsconfigs, `eslint.config.js`, `.github/workflows/ci.yml`, `.claude/skills/pixijs`, `tests/lint/*`, `tests/test-files.test.ts`, `tests/tools/check-bundle.test.ts`, `tests/tools/ci-workflow.test.ts`, `tests/e2e/helpers/console.ts` and `png.ts`, `tests/helpers/copy.ts`, `tools/check-bundle.ts`. Core: `maths.ts`, `angles.ts`, `rng.ts` as they are (golf words out of their comments); `events.ts`, `types.ts`, `config.ts`, `schema.ts`, `serialise.ts`, `terrain.ts`, `level.ts` (as `system.ts`), `bodies.ts`, `collide.ts` (the query only), `validate.ts`, with their tests (`query.test.ts` is the query half of `contact.test.ts`, `system.test.ts` is `level.test.ts`). Game: `clock.ts`. Render: `stage.ts`, `theme.ts`, `planetGeometry.ts`, `planetView.ts`, `background.ts`, `glowTexture.ts`, `viewMaths.ts`, `viewParts.ts`. App: `loop.ts`. Tools: `validate-levels.ts` as `validate-systems.ts`. Data: Pip of `01-first-contact.json` as `src/systems/home.json` | Layers cut to those that exist (no editor, platform, net or server); the hot-path list is the lander's files; the editor checks are gone from the build and the bundle check; CI runs the `e2e` and `build` targets with no shards; the test hook is `__GL_TEST__`. Surfaces are `pad`, `rock`, `dust`, `ice`, `rubber`, `water`, `lava`; tee and green became the compiler-painted `pad`, sand became dust. The level format became the system format (`pads` and `radius` in place of `par`, `tee`, `hole`, `hint`, `flyHint`, `fuel`, `bounds`); `compileSystem` places pads (point, normal, flat run, index). `CONFIG` keeps the world groups and adds `lander`, `landing`, `pad`, `journey`; the ball, launch, rocket, surfaces, rest, cup, probe, bot, fuzz and golden groups are gone (the next builders bring back what the lander needs); unhashed numbers moved to `feel.ts`. `queryTerrain` takes the disc's radius in its query record; the terrain window is built for the hull; the contact invariants use the foot; the validator's clearances use the lander's reach. Validator rules per docs/04. Pip's gravity is 72 (0.3 times), its rough zone (rock on rock) dropped and its sand zone made dust. A minimal `renderer.ts` with a fixed camera fit, and a new `padView.ts`, `app/main.ts`, `app/systems.ts`, `app/testHook.ts`, `tests/e2e/smoke.spec.ts` |
| 1, lander core and game (from `870c50d`) | Core, as the model for new files: `step.ts` (the order, gravity and air, the sub-move loop, stars, gates), `world.ts`, `predict.ts`, `orbit.ts`, `strand.ts`, `flight.ts`, `fuzz.ts`. Game: `trail.ts` as is; the frame's shape from `game.ts`; the camera's model from `camera.ts`. Render: `interpolate.ts`, `dotLayout.ts`, `trailView.ts`, `predictionView.ts`. UI: `hudSignals.ts`, and the shape of `strings.ts`, `styles.ts`, `format.ts`, the HUD components and the Tuning panel. App: `frame.ts`, `host.ts`, `inputAdapter.ts`, `devStore.ts`, `testHook.ts` | The ball became a lander of three discs with a heading, and the ball's bounce, scrub and roll became the landing rule (`landing.ts`, new). `journey.ts` and `readout.ts` are new. The world takes a lander as an argument. The prediction is the coast line only. The camera was cut to the pad, flight and descent views. Keys fly the lander. Nothing of the golfer, the clubs, the cup, the flow or the save came over |
