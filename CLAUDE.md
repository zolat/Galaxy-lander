# Galaxy Lander

A lunar lander game in a galaxy with no edge, set in Planet Golf's world of small planets. You fly a lander by turning it and firing its engine, gravity from every body bends your path, and you set it down softly on a pad. From a home pad you hop from system to system, refuelling as you go. The world is generated from a seed. The score is the distance from home of the furthest pad you have landed on.

**Status: built step by step** (the owner, 2 December 2026: exploration and distance in place of races, a generated world, and a build that goes iteratively with concerns settled as they come up). `docs/07-build-plan.md` has the steps, and `docs/steps/` a note for each one built. The docs are the spec for what is built and a sketch of what is not.

Planet Golf (`zolat/space-golf`, commit `870c50d` on branch `claude/new-project-planning-urixw8`) is the worked example and the source of the world: its bodies on rails, gravity, terrain, atmospheres, wormholes, look and tooling. `docs/08-planet-golf-lineage.md` says what is lifted from it.

## Read these first

| Doc | Covers |
|---|---|
| `docs/01-game-design.md` | The game, the score, the rules, working defaults, open questions |
| `docs/02-architecture.md` | Stack, layers, folder structure, the frame |
| `docs/03-physics-spec.md` | The simulation: the world lifted from Planet Golf, the lander, the landing rule, the galaxy's needs |
| `docs/04-galaxy-format.md` | Systems, sectors, the generator, validation |
| `docs/05-controls-and-ux.md` | Flying controls, readouts, the scanner, camera, look |
| `docs/06-multiplayer.md` | Playing together (step 6) |
| `docs/07-build-plan.md` | The steps, gates, testing, conventions, risks |
| `docs/08-planet-golf-lineage.md` | File by file: lift, change, write new or drop, and what has been lifted so far |

## Stack

TypeScript (strict), PixiJS v8, Preact with signals for the DOM HUD, Vite, Vitest, Playwright, Capacitor 8 later (iOS first, Android second). Exact versions are pinned in `package.json` and listed in `docs/02-architecture.md`.

## Hard rules

1. `src/core/` is pure TypeScript. No DOM, no PixiJS, no Capacitor, no `Math.random`, no `Date`. It runs headless in Node.
2. The core must give the same bits on every JavaScript engine by the time anything is shared between devices (step 5 at the latest). Until then engine-dependent maths (`sin`, `cos`, `atan2`, `exp`, `pow`) goes through `src/core/maths.ts` and nowhere else, so the change is one file.
3. One step function moves a lander. Play, the trajectory preview, the autopilot, the fuzz and a replay all call it. Never write a second, cheaper integrator.
4. The world is a formula of the seed and the tick. What is in a sector comes from the seed and the sector's place. Where a body is comes from the tick. Nothing in `core/`, `game/` or `net/` reads a wall clock: time is passed in.
5. Landers never touch one another. Do not add lander to lander contact without the owner's word.
6. Distance is banked by landing on a pad. Nothing a lander does in the air scores.
7. PixiJS imports are allowed only under `src/render/`. Game state never lives in display objects. PixiJS is never handed a world coordinate: drawing is relative to the camera's sector.
8. Physics and generator numbers live in `src/core/config.ts` (hashed). Feel, display, save and network numbers live in `src/core/feel.ts` (not hashed). No magic numbers in systems.
9. Systems are data, hand-made (`src/systems/*.json`) or generated, in one format, validated the same way. No level logic in code.
10. Nothing personal is stored or sent: no account, no email, no device id, no free text shown to strangers.
11. Australian English in all user-facing copy. No em dashes.

## Commands

| Command | From | Does |
|---|---|---|
| `npm run dev` | Step 1 | Game with hot reload. `npm run dev -- --host` also serves it to a phone on the same network |
| `npm test` | Step 1 | Vitest: unit, physics properties, fuzz, system validation |
| `npm run lint` / `typecheck` / `format:check` | Step 1 | ESLint with layer boundaries, one `tsc` run per tsconfig, Prettier |
| `npm run check` | Step 1 | Lint, format check, typecheck, test and build in one go |
| `npm run e2e` | Step 1 | Playwright. In the Claude Code cloud container (the folder `/opt/pw-browsers` exists) run it as `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run e2e` and do not run `playwright install`. On your own machine run `npx playwright install chromium` once and leave `PW_CHROMIUM_PATH` unset |
| `npm run build` | Step 1 | Production web build. Fails if the test hook is in it |
| `npm run systems` | Step 1 | The validator on every hand-made system file |
| `npm run golden` | Step 2 | Replays the regression goldens and says what differs. `--write` records them again |
| `npm run galaxy` | Step 3 | Generates a region headless and reports on it. `--check` validates it, `--sheet <file>` writes a contact sheet |
| `npm run autopilot` | Step 5 | Flies a sample of generated hops and reports how many land |
| `npm run server` | Step 6 | The room server on Node for local play and tests |

A command that does not exist yet is not a stub: it is added by its step.

## Working agreements

- **Build in steps** (the owner, 2 December 2026). A step is the smallest slice that ends in something the owner can fly, set out in `docs/07-build-plan.md`. Work one step at a time.
- **Play decides.** Where a question is open, build the simplest version that can be played, mark it `// OPEN:` and list it in the step's note. Do not settle it on paper, and do not decide it silently.
- **A step ends with:** `npm run check` and the e2e green, a note in `docs/steps/<n>-<name>.md` (what was built, what was found, the open items touched, what the owner should try), and the numbered docs made true to what was built.
- **The plan past the next step is a sketch.** Redraw it from what the last step taught. Do not build ahead of it.
- **Lift on demand** from Planet Golf: a file comes over with its tests when a step needs it, and `docs/08-planet-golf-lineage.md` records it.
- **Harden when a thing has settled.** Safety tests (no tunnelling, no NaN, a replay that matches) come with the code they protect. Goldens wait for the feel check. The cross-engine maths waits for step 5.
- The docs are the spec. Where they are silent, Planet Golf is a sensible default, not a requirement. Where a better design exists, take it and say so in the step's note.
- Inside a step several builders may work side by side in one working tree on files that do not overlap, against shared types written out first. The step ends with one close and one check by a verifier who built none of it.
- Design as lightly as the decision allows: one designer and one critic for ordinary work.

## Agent models and effort

When work is fanned out to sub-agents, pick the model and the effort per agent. Most work goes to `opus`. The top tier is kept for coordination and for the few places where a subtle mistake costs the most and tests are least likely to catch it. This table is Planet Golf's (the owner, 1 December 2026), carried over.

| Kind of work | Model | Effort |
|---|---|---|
| Coordination: the main session that plans, launches and checks the work | Top tier | Session setting |
| The step function, contact and the landing rule (`src/core/step.ts`, `collide.ts`, `landing.ts`): build | `opus` | xhigh |
| The same: verify | Top tier | high |
| The generator and the active set (`src/core/generate.ts`, `sector.ts`, `world.ts`): verify | Top tier | high |
| Other core logic: build and verify | `opus` | high |
| Game, render, UI, net, server, native, tooling: build and verify | `opus` | high |
| Playtest pass before a build is handed to the owner: flies it in a browser and reads the screenshots | Top tier | high |
| Design proposals | `opus` | high |
| Judging proposals, and the final synthesis | Top tier | high |
| Closing a step | `opus` | high |
| Docs passes (make the docs match the code) | `sonnet` | medium |

- "Top tier" is the most capable model available, normally the session's own: leave the model unset so the agent inherits it.
- A verifier is never weaker than the builder it checks.
- Escalate on failure, not up front: when an `opus` agent's work fails its independent check, redo that piece on the top tier at high.
- Do not use `max` effort, and do not move any work other than docs passes down to `sonnet`, without the owner's say-so.
