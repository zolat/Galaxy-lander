# Galaxy Lander: Build Plan

Status: the plan after the pivot (2 December 2026). The owner's direction: build step by step, and settle concerns as they come up by playing, not on paper.

## How the build goes

- **Steps, not milestones.** A step is the smallest slice that ends in something the owner can fly. It is days of work, not weeks.
- **Each step ends the same way:** the gates green, a build the owner can open in a browser, a short note under `docs/steps/` saying what was built, what was found out and which `// OPEN:` items it touched, and the docs made true.
- **Play decides.** A step's open questions get the simplest version that can be played. What the owner says after playing becomes the next step's first job.
- **Lift on demand.** Code comes over from Planet Golf when a step needs it, with its tests, not all at once (`08-planet-golf-lineage.md`).
- **Harden when a thing has settled.** The simulation's safety (no tunnelling, no NaN, determinism of a run on one machine) is tested from the step that builds it, because a lander that falls through the ground is not playable. The costly proofs wait until the numbers stop moving: goldens after the feel check, the cross-engine maths before anything is shared between devices.
- **The plan beyond the next step is a sketch.** Steps 4 onward will be redrawn by what steps 1 to 3 teach.

## The steps

| # | Step | The owner can |
|---|---|---|
| 1 | Fly | Fly a lander round Pip and land it on a pad, by keyboard |
| 2 | Hop | Hop between the bodies of a home system by touch or keys, refuel, read the approach, and see a distance banked |
| 3 | Galaxy | Leave home and keep going: generated sectors with no edge, and a scanner to find the next pad |
| 4 | Keep | Close the game and come back to the same place, with a map of where they have been and what they found |
| 5 | Ramp | Find the galaxy getting harder and stranger with distance, with set pieces to stumble on |
| 6 | Together | Fly a timed expedition with friends in a room |
| 7 | Native | Play it as an app on iOS, then Android |
| 8 | Polish | Hear it, and see it in final art |

### Step 1: Fly

The thinnest thing that is a lander game.

- The scaffold, lifted: Vite, the tsconfig set, ESLint with the layer table, Prettier, Vitest, Playwright, CI.
- The world core, lifted: maths (engine aliases behind `core/maths.ts` for now), angles, RNG, the config and tuning pattern, the body and terrain schema, the terrain build, compile, rails, the contact query.
- New core: the lander, the step, the landing rule, lift-off, respawn on the checkpoint pad, the coast prediction.
- One hand-made system, `home.json`: Pip with gravity turned down, the home pad and a second pad.
- The stage and Pip drawn with the lifted views. A placeholder lander with a flame. The camera following.
- Keys: turn, throttle, half throttle, respawn. A minimal HUD: fuel, height, speed into the ground and along it, tilt, state, and the reason for a wreck.
- A small Tuning panel: gravity, thrust, turn rate, the landing limits, zoom.
- Tests: the lander's property tests (a full burn, a hover, each landing limit just inside and just outside, lift-off, no tunnelling at any heading), a fuzz of random inputs, a smoke end-to-end.
- **What it is for:** scale. Is the world calm enough to land in, is the lander the right size, does a landing feel earned.

### Step 2: Hop

- The home system grows: a moon on a rail, a second planet, pads on each, water and dust.
- Fuel as the tether: refuel on a pad, the checkpoint, the stranded offer.
- The coast line with the arrival readout. The descent panel. The landing zoom.
- Distance: the banked best and the unbanked number, on the HUD.
- Touch: both schemes behind one interface, and the gesture arbiter lifted. The owner keeps one.
- The run recorder on every hop, so a bug report carries the flight that showed it.
- Goldens recorded once the owner has settled the numbers.
- **What it is for:** the feel check. Scale, the turn model, the landing limits, the touch scheme, whether the camera turns.

### Step 3: Galaxy

- Sectors, the active set, gravity's range, no boundary.
- The generator's first version: one band, plain systems, valid by the validator, a pad in every sector, connected outward by the estimate.
- Streaming: sectors compiled as the lander nears them, drawn relative to the camera's sector.
- The scanner: markers to the nearest pads with distance and the fuel guess.
- `npm run galaxy` and its contact sheet.
- **What it is for:** whether a generated place is worth flying to, how long the gaps should be, whether the scanner is enough to steer by.

### Step 4: Keep

The save (seed, the rules' hash, tick, checkpoint, best distance, finds), the map screen with what has been seen, names and finds, the title, the menu, settings, how to play.

### Step 5: Ramp

The bands of the ramp, regions with character, set pieces from Planet Golf's layouts, wormhole roads, the autopilot and its sample of hops by band, the generator's tests at scale. The deterministic maths goes in here at the latest, with its bit table and the three-engine check, because from step 6 two devices must make the same galaxy.

### Step 6: Together

The expedition room (`06-multiplayer.md`): the pure net layer, the Node server, the lobby, rivals as ghosts, the deadline, results. Then a production server, once the owner has chosen the host.

### Steps 7 and 8

Capacitor, iOS then Android, with lifecycle, haptics and safe areas. Then sound, particles, final art, store assets.

## Gates

Run before a step is called done:

| Gate | From |
|---|---|
| `npm run check` (lint, format, typecheck, test, build) | Step 1 |
| `npm run e2e` on the dev target (the smoke, then what each step adds) | Step 1 |
| `npm run golden` | Step 2 |
| `npm run galaxy -- --check` (a region generated and validated) | Step 3 |
| `npm run autopilot` (the sample of hops) | Step 5 |
| The determinism spec in three engines, in CI | Step 5 |

## Testing

| Layer | Tool | What |
|---|---|---|
| Core | Vitest | The world's property tests, lifted with each module. The lander's: burn, hover, turn, every landing limit both sides, lift-off, rest on a moving moon, no tunnelling at any heading and spin, rubber, respawn |
| Core | Vitest | Fuzz: seeded random inputs from random states, long flights. No failsafe recovery, no NaN, every flight ends or is truly in orbit |
| Core | Vitest | The generator: the same bytes for the same seed, independence of order, the validator on thousands of sectors, a pad in each, outward connection |
| Core | Vitest | Goldens (from step 2), and determinism: a recorded hop replays bit for bit |
| Game | Vitest | Session transitions, controllers from synthetic samples, the clock, camera, banking, the save |
| Net | Vitest | From step 6: codec, room, sync over an in-memory network, fairness |
| Render and UI | Playwright | Phone portrait by touch and desktop by keys, every spec failing on a console error. A smoke from step 1, growing a spec a step |
| Scaffold | Vitest | The lint rules match the layer table; each tsconfig accepts only its own globals |

## Conventions

Planet Golf's, lifted (`space-golf/docs/07-build-plan.md`, Conventions): named exports only, one concept a file, plain data and functions in the core, no allocation on the hot path, radians inside and compass degrees at the data boundary, strings in one module in Australian English with no em dashes.

Changed:

- Engine-dependent maths goes through `core/maths.ts` only, as in Planet Golf, and from step 5 that file is plain arithmetic (hard rule 2).
- Physics and generator numbers in `core/config.ts` (hashed), everything else in `core/feel.ts`.
- Nothing in `core/`, `game/` or `net/` reads a wall clock.

## Risks

| Risk | What the plan does about it |
|---|---|
| The lifted world feels wrong for a lander | It is the whole point of step 1, with the numbers on a Tuning panel |
| Touch is not precise enough for a landing | Two schemes in step 2, and landing limits that can differ by input if they must |
| A lander tunnels or wedges at some heading | Every part is a disc so Planet Golf's contact proof carries over; the tunnel and fuzz tests are in step 1 |
| Generated places feel samey | The contact sheet and play in step 3, before anything is built on the generator. Set pieces and regions in step 5 |
| A hop the estimate calls possible is not | The respawn is always there. The autopilot's sample in step 5 measures the estimate |
| Checkpoints take the tension out | Found out by play in step 3. The dial is what a wreck costs |
| Two devices make different galaxies | The generator is integer arithmetic plus `core/maths.ts`, which becomes plain arithmetic in step 5 with a three-engine check |
| The two repos drift apart | `08-planet-golf-lineage.md` records what was lifted and when |
