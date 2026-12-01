# Galaxy Lander: Build Plan, Testing and Conventions

Status: a plan (1 December 2026). Nothing is built.

## The order, and why

| # | Milestone | Ends with |
|---|---|---|
| M0 | Lift and scaffold | The repo builds, every gate runs, a planet draws |
| M1 | Core flight simulation | The autopilot finishes every track headless, the same bits on every engine |
| M2 | First playable | The owner flies track 1 on a phone and a computer and settles the feel |
| M3 | The race, single player | A series of tracks with times, medals, ghosts and saves |
| M4 | Multiplayer race | Four players in a room race and agree on the result |
| M5 | Track editor | A track made, flown, checked and saved without touching code |
| M6 | Native | iOS, then Android |
| M7 | Polish | Sound, particles, art, store assets |

Single player comes before multiplayer because a multiplayer race is the single-player race with more racers in the list: the rules, the clock, the route, the results and the ghosts' drawing are all built and proven alone first. The parts multiplayer cannot do without (deterministic maths, the route in the core, run records, a clock with a mode, a list of racers) are built in M1 to M3 on purpose (`06-multiplayer.md`, Foundations).

The work is cut into slices as `CLAUDE.md` describes. A milestone's slices, their file ownership and their gates are set out in a build contract under `docs/design/` when the milestone starts, not here.

## Milestones

Each ends with tests green, a short summary under `docs/milestones/`, and a list of the `// OPEN:` items it touched.

**M0 Lift and scaffold.** Bring over from Planet Golf what `08-planet-golf-lineage.md` marks "lift": the scaffold (Vite, the tsconfig set, ESLint with the layer table, Prettier, Vitest, Playwright with its three targets, CI), the PixiJS skills, and the world modules of the core with their tests. Add the `net/` and `server/` layers to the lint table and the tsconfig set. Write the deterministic `maths.ts` and its bit-pattern table first, with a benchmark and the allocation test on it, since everything lifted is then re-proved on it and Planet Golf chose engine aliases to keep floats from being boxed on the hot path. Strip golf. A smoke page draws one planet from a fixture track.
- Needs: read access to `zolat/space-golf` in the session that does it.
- Done when: `npm run check` and the e2e smoke pass; the lifted world tests pass on the new maths; millions of `bodiesAt` calls on the new maths allocate nothing and cost a stated time; the layer and typecheck tests hold the new table.

**M1 Core flight simulation.** Everything in `03-physics-spec.md` and `04-track-format.md`: the lander, the step, contact and the landing rule, route rules, the world loop, run records and replay, prediction, the strand watch, the track schema, serialiser, compile and validator, the autopilot, fuzz, probes and goldens. Three fixture tracks, and starting tracks converted from Planet Golf's nine holes as test material. No rendering.
- M1's track set, since no series exists until M3: the three fixtures and the first three converted starts (one planet, one planet with an ocean, two fixed bodies) are held to the full standard, with medals set from the autopilot's times. The other six converted starts (a heavy planet, moving bodies, air, a sun, a binary, a black hole) are held to errors only and flown by the fuzz, and the autopilot is tried on them and its result reported, not gated.
- A design step first: one contract (`docs/design/m1-core-contract.md`) with every signature, each use of Planet Golf's ball radius and what replaces it, the discs' contact bound and the autopilot's plan. The landing rule and the autopilot each get two independent proposals and a judge, because both have real alternatives.
- Done when: property tests, fuzz and goldens are green; `npm run autopilot` finishes every track of M1's gated set; the determinism spec agrees across Chromium, WebKit, Firefox and Node in CI (the cloud container has Chromium only, so this gate is CI's); `npm run tracks -- --strict --probe` is clean on the gated set and shows no error on the rest.

**M2 First playable.** The stage and the lifted world views, the lander, flame, pad and ring views, the fixed-step loop, the session with its countdown, the keyboard, the two touch schemes behind one interface, the coast line with the arrival readout, the descent panel, the lifted camera with the landing zoom, the trail, the Tuning panel with every feel number, the run recorder, restart in under half a second. Track 1 and one two-body track.
- The feel check is the point of the milestone. The owner flies it and settles, with the Tuning panel: the scale (gravity, thrust, lander size, zoom), the turn model, the landing limits, the touch scheme, the camera's turning. The numbers go back into config and the tracks, the goldens are recorded again, and the scheme not kept is deleted.
- Done when: the owner has flown it on a phone and a computer; the answers are in `01-game-design.md`.

**M3 The race, single player.** The route on screen (pips, markers, splits), pit pads and refuelling, wrecks and respawn, the stranded offer, the finish and its result card, medals, best times, ghosts through the racers list (your best by replay), the series, track select, the title with an autopilot run behind it, hints, settings, the save, map mode. The first series: about nine tracks made by hand from the converted starts, each with medals. The track kit: `npm run format-track` and `npm run track-check`, and a `track-design` skill and guide modelled on Planet Golf's level kit.
- Done when: a series plays start to finish by touch and by keys; the autopilot finishes every series track, or the summary names the tracks held by a recorded human run instead; every medal is shown reachable; the e2e suite covers a run, a wreck, a restart, a reload and the save.

**M4 Multiplayer race.** `06-multiplayer.md`: the protocol and codec, the room, the client state machine, clock sync, the snapshot buffer, the clock's room mode, rivals through the racers list, the lobby, countdown and results screens, the Node server, the two and three page e2e, reconnection. Then the production adapter and a deployment, once the owner has chosen the host.
- A design step first: the sync and the fairness rules get a contract and a critic before any builder starts. The contract fixes the numbers `06-multiplayer.md` leaves as first guesses: the display delay's rule, the message size cap, the join limit.
- Done when: the in-memory network tests hold at 400 ms with loss; three pages race against `npm run server` and agree; a page whose socket drops takes its seat back and keeps its run; a deployed room has been raced by people in different places.

**M5 Track editor.** Dev-only, a separate Vite entry, absent from store builds. Planet Golf's editor spec (`space-golf/docs/06-level-editor.md`) is the starting point, read again in the light of M3's hand work: select, add, move, zones, features, pads and rings, save in canonical form, validation, fly it, the autopilot's line drawn, a scrubber for moving bodies.

**M6 Native.** Capacitor 8, iOS then Android: safe areas, orientation, lifecycle (a single-player race pauses in the background, a room race does not wait), haptics, audio session, local fonts, icons and splash, a link that opens a room, the store's privacy answers for online play. A performance pass on real devices. A store build knows only series tracks.

**M7 Polish.** Sampled audio, particles, final art for the lander, reduced motion, store assets. The open questions resolved with the owner.

**After v1.** Public play, in this order and only on the owner's word: the server's replay check, best times with ghosts to download, then matchmaking. More modes.

## Testing

| Layer | Tool | What |
|---|---|---|
| Core | Vitest | Property tests of the world (lifted) and of the lander, route and run records (`03-physics-spec.md`, How it is tested) |
| Core | Vitest | Fuzz: seeded random inputs on every track for 120 s |
| Core | Vitest and Playwright | Determinism: the maths bit table; recorded runs hashed on Node and in three browser engines |
| Core | Vitest | Regression goldens: fixtures and each series track's autopilot run |
| Tracks | Vitest | Every track file parses, round-trips byte for byte and matches its id; the validator strict and probed is clean; the autopilot finishes; the words rule |
| Net | Vitest | Codec, room, client, clock sync, snapshots, the in-memory network, fairness, soak (`06-multiplayer.md`) |
| Game | Vitest | Session transitions, controllers from synthetic samples, the clock in both modes, camera, racers, medals, progress, flow, hints, the save, the honest-preview test, the run replay test |
| Server | Vitest | The Node adapter over real sockets on a free port |
| Render and UI | Playwright | Phone portrait by touch, desktop by keys, landscape smoke, on the `dev`, `e2e` and `build` targets, every spec failing on a console error. The room specs with two and three pages |
| Scaffold | Vitest | The lint rules match the layer table; each tsconfig accepts only its own globals; every test file is where a runner finds it |

Gates run once a slice: `npm run check`, `npm run autopilot`, `npm run golden`, `npm run tracks -- --strict --probe`, the e2e on the dev target. CI runs the `e2e` and `build` targets.

## Conventions

Planet Golf's, lifted (`space-golf/docs/07-build-plan.md`, Conventions): named exports only, one concept a file, plain data and functions in the core, no allocation on the hot path, radians inside and compass degrees at the data boundary, strings in one module in Australian English with no em dashes, test file naming, a branch per milestone.

Changed:

- Engine-dependent maths does not exist in the core at all: `core/maths.ts` is arithmetic (hard rule 2).
- Physics tunables in `core/config.ts` (hashed), everything else in `core/feel.ts` (hard rule 7).
- Nothing in `core/`, `game/` or `net/` reads a wall clock. A function that needs the time takes it as a number.
- Network messages are parsed strictly and never trusted, as track files are.

Patterns we avoid: Planet Golf's list, and also sending world state over the network, correcting the player's own lander from the server, lander to lander contact, and a time measured in anything but ticks.

## Performance budget

- 60 fps on a mid-range phone with the coast line and three rivals.
- Prediction: one 720-step coast a frame at the first-guess horizon, on the main thread. If that is too dear on a phone, compute it every second frame before shortening it.
- A ghost replayed from inputs costs one `step` a tick. Rivals cost an interpolation a frame.
- Network: about 12 small messages a second each way per racer.
- Planet geometry is built once a track. Device pixel ratio is capped as in Planet Golf.

## Risks

| Risk | What the plan does about it |
|---|---|
| The lifted world feels wrong for a lander (too fast, too twitchy) | Scale is the first question of M2, with gravity, thrust, size and zoom on the Tuning panel and in track data, not in code |
| The autopilot cannot fly some kind of track | It only has to finish. A recorded human run is the fallback gate for a track. Tracks that need a slingshot come late in the series |
| Our own `sin` and `cos` are subtly wrong, slow, or make garbage on the hot path | A bit-pattern table, an accuracy bound against the engine's functions in tests, a benchmark and the allocation test in M0 before anything is lifted onto them, and the lifted orbit and rail tests re-run on them |
| Touch controls are not good enough for a precise landing | Two schemes built to judge; landing limits tuned per input if they must be; the stick scheme hides the turn rate |
| A foot or hull tunnels at some heading | Every part is a disc, so Planet Golf's proof carries over with the smallest disc's radius; the bound is written out in M1's contract; the tunnel test throws landers at every heading and spin |
| A lifted file still assumes a ball (its radius, its grace count, one ball a world) | M1's contract lists every use of the ball's radius and fields in the lifted code and what replaces each. `orbit.ts`, `strand.ts` and `world.ts` are changes, not lifts |
| Multiplayer fairness holes | Times are ticks; the tick follows the shared clock in a room; the server bounds a finish by its own clock; anything public waits for the replay check |
| Server choice and cost | The room is pure logic with thin adapters; development and tests never need the production host |
| Two repos drift apart | `08-planet-golf-lineage.md` records the commit lifted from and each file's fate, so a fix in one can be carried to the other by hand |

## Definition of done for v1

1. Core, track, net and session tests green in CI, the determinism spec included.
2. A series of about nine tracks playable start to finish on an iPhone and an Android phone by touch and in a desktop browser by keyboard.
3. Best times, medals and ghosts are kept and come back after a reload.
4. Four players in a room race a track and see the same results, at 200 ms of latency, with one of them dropping and coming back.
5. The track editor meets its criteria and is absent from the store bundle.
6. No console errors in the Playwright run. No dropped frames in a 60 s flight capture on the target device.
7. Every open question in `01-game-design.md` is resolved by the owner or still marked `// OPEN:` in code.
