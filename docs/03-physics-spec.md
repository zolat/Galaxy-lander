# Galaxy Lander: Physics Spec

Status: a plan (1 December 2026). This is the design M1 builds and then makes true. Numbers marked "first guess" exist so M1 has something to test with. They are tuned by play at M2.

The world half of this document is Planet Golf's simulation as built (`space-golf/docs/03-physics-spec.md`), lifted. The lander half is new.

## Units and conventions

As Planet Golf, unchanged:

- World units are "u", time is seconds. +x is right, +y is down.
- In code, angles are radians in screen orientation, clockwise positive. Track data gives angles in compass degrees, 0 up and clockwise positive. `src/core/angles.ts` is the only place the two meet.
- The step is fixed: `h = 1/120` s. One step is a tick. Time is the tick count, a whole number, and every timer is a whole number of ticks.
- A body's surface gravity `g` is authored. `mu = g * R^2`.
- `Float64` everywhere in `core/`.

## Determinism across engines

Planet Golf sends engine-dependent maths through one file so that cross-device replays would be a one-file change, and never made the change. Galaxy Lander makes it at the start, because ghosts and the server's replay check need a run recorded on one engine to give the same bits on another.

- `src/core/maths.ts` implements `sin`, `cos`, `atan2`, `exp` and `pow` in plain arithmetic (`+ - * /`, `Math.sqrt`, `Math.floor`, `Math.abs`), which the language specifies exactly, and JavaScript never fuses a multiply and an add. Every function on Planet Golf's ban list (`sin`, `cos`, `tan`, the inverse and hyperbolic functions, `exp`, `expm1`, the logarithms, `pow`, `hypot`, `cbrt`) and `**` is a lint error everywhere in `core/`, `maths.ts` included.
- Accuracy target: within 1e-12 of the true value over the ranges the core uses. Exactness to the last bit against the true value does not matter. Sameness on every engine does. The ranges are written down: a rail's angle grows with time, so `bodiesAt` reduces it to one turn with whole-number arithmetic on the tick before it reaches `sin` and `cos`.
- Planet Golf aliases the engine's functions on purpose: its `maths.ts` notes that a float passed through a function written in the repo can be boxed when the call is not inlined, and the hot path may not allocate. So M0 writes the new `maths.ts` first and puts a benchmark and the allocation test on it (millions of `bodiesAt` and step calls, at most 2 garbage collections) before anything is lifted onto it. The step calls `sin` and `cos` of the heading once a tick and reuses the pair.
- `tests/core/maths.test.ts` holds a table of inputs with the exact bit pattern of each result. `tests/e2e/determinism.spec.ts` runs the same table, and a set of recorded runs, in Chromium, WebKit and Firefox and compares state hashes with Node's.
- Nothing in `core/` reads the clock or `Math.random`. The RNG (mulberry32) and the hashes are integer arithmetic.
- No allocation in the step, contact, rails, world, prediction or events, enforced by lint and counted by a test, as in Planet Golf.

## Configuration and tuning

Planet Golf's pattern, lifted: `CONFIG` is deep-frozen. The step never reads it: it reads a `Tuning` made once by `resolveTuning(config, dev)`, which holds every constant the hot path needs and throws when an invariant fails. `configHash(config)` is stamped on compiled tracks, tunings, goldens and run records, and a world refuses a track and a tuning whose hashes differ.

One change: `core/config.ts` holds `CONFIG` only. The groups that are not hashed (feel, display, save, network) move to `core/feel.ts`. Planet Golf's one file had reached 2,000 lines.

Dev multipliers for the Tuning panel, all 1 by default: `gravity`, `thrust`, `turn`, `fuel`, `preview`. A run made with any multiplier off 1 carries a different hash and sets no best time.

## Scale

Planet Golf's numbers suit a ball hit at 300 u/s. On Pip (R 115, g 240) a fall from 100 u takes about 0.9 s and a low orbit 4.4 s. A lander 14 u tall needs a calmer world to be landed by hand.

The plan, to be settled by play at M2:

- Tracks author lower gravity. `tools/convert-golf-levels.ts` scales `g` by a factor (first guess 0.3) when it turns a hole into a starting track. Pip at g 72: the fall from 100 u takes about 1.7 s, circular speed at the surface is 91 u/s and a low orbit is 7.9 s.
- Rails are not Keplerian, so periods are authored and are unaffected by `g`.
- Engine thrust is set against that gravity (below), and the validator holds every pad to a least thrust to weight.

## The world (lifted)

These behave exactly as in Planet Golf, and `docs/08-planet-golf-lineage.md` lists the files:

- **Bodies on rails.** State for one instant is a `Float64Array` of `[x, y, vx, vy]` per body, filled by `bodiesAt(level, tuning, tick, out)` from the tick alone. A negative tick is valid and is used for the countdown. Kinds: planet, sun, black hole, anchor.
- **Gravity.** Every body but anchors pulls `mu / max(d^2, soft2)`. The dominant body is the one with the largest `mu / d^2`.
- **Atmosphere.** Inside a shell, drag `kd * (v - vBody)`, with `kd` rising linearly from 0 at the top to the authored `drag` at the nominal radius.
- **Terrain.** A closed polyline per planet built once at compile: samples, seeded noise, authored features, painted zones, shaped runs. Liquids sit in a basin with a bank. Flats are exactly level.
- **Stars.** A sun or black hole kills inside 0.92 of its radius.
- **Wormholes.** Paired gates of radius 26 u with a cooldown. Velocity is unchanged, and the lander's heading and spin are unchanged too.
- **Bounds.** Outside the track's circle is `lost`.
- **Orbit analysis.** The two-body estimate against the dominant body: bound or not, closed or not, with the lander's reach in place of the ball's radius in the closed-orbit floor. It drives the readout and the stranded rule, not the motion.

Two world changes:

- **Surfaces.** Planet Golf's `tee` and `green` become one authored-by-the-compiler surface, `pad`. `fairway`, `rough` and `rock` become `rock` (the default base). `sand` becomes `dust`. `ice`, `rubber`, `water` and `lava` stay. Seven in all: `pad`, `rock`, `dust`, `ice`, `rubber`, `water`, `lava`.
- **Pad flats.** The compiler paints a pad zone `pad.halfWidth` of arc either side of every pad (first guess 22 u) and levels it by the flat rule Planet Golf uses for its tee and green.

## The lander

`Lander` holds position, velocity, heading (radians), spin (radians per second), fuel (whole units), status, the body it rides and its offset from it, the last contact's surface and normal, the dominant body, the gate cooldown, air ticks, the flags of the last step and a failsafe count that must stay 0.

Status: `flying`, `landed`, then the losses: `crashed`, `water`, `lava`, `sun`, `blackhole`, `lost`.

Shape, in the lander's own frame with "up" along the heading (first guesses). Every part is a disc, because Planet Golf's contact query and its proof are for discs:

- A hull disc of radius 6 u at the centre (`lander.hullRadius`).
- Two foot discs of radius 3 u (`lander.footRadius`), centred 8 u either side of the centre line and 6 u below the centre, so the lander stands 9 u below its centre and 16 u across the feet's centres.

Two numbers replace Planet Golf's one ball radius, and M1's contract lists every use of `ball.radius` and `ballR` in the lifted code with which one takes its place:

- **The disc radii** go to the contact query and to each terrain's search window (built at compile from the largest disc).
- **The reach**, the furthest any part is from the centre (13 u at the first guesses), goes to the broad phase that decides a planet is near, the closed-orbit floor, and the validator's clearances (a gate to a body, a body to the bounds).

### The input

One small whole number per tick, so a run is a short list:

- `turn`: -8 to 8, eighths of the full turn rate. Negative is anticlockwise.
- `throttle`: 0 to 8, eighths of full thrust.

Keys send a turn of -8, 0 or 8 and a throttle of 0, 4 or 8. A stick or a gamepad uses the range. `packInput` and `unpackInput` put the pair in one integer. Controllers in the game layer turn fingers and keys into this number. The core never sees a pointer.

### The tick

`advance(world, events)` is one tick: clear the events, add 1 to `world.tick` (a world may start at a negative tick, which Planet Golf's `createWorld` and `seek` refuse and `bodiesAt` already allows), put the bodies where their rails have them, then for each lander the caller passes, `step(lander, track, tuning, bodies, input, events)` and `watchRoute(progress, lander, track, bodies, tick)`. Landers do not read one another, so any number may be stepped against one body buffer in any order.

### The step

`step(lander, track, tuning, bodies, input, events)`, in order:

0. **Not flying.** A wrecked lander does nothing. A landed lander rides its body (position and velocity from the body and the offset) and does not turn. With throttle and fuel the engine burns fuel as in step 3, and the lander lifts off only when the push along its heading beats the net pull of gravity along the ground's normal: then its status is `flying`, with the body's velocity, and the step carries on from step 2. Otherwise it stays landed and returns. So a throttle too low to lift wastes fuel and nothing else: no lift-off event, no second landing.
1. **Turn.** The commanded rate is `turn / 8 * lander.turnRate` (first guess 200 degrees per second). The spin moves towards it by at most `lander.turnAccel * h` (first guess 2,400 degrees per second squared, so full rate in about 0.08 s). The heading advances by `spin * h`, spread evenly over the step's sub-moves so the feet never sweep further in one move than the contact bound allows. `// OPEN:` rate control or momentum.
2. **Gravity and atmosphere.** As Planet Golf's step 1, taken at the centre.
3. **Thrust.** With throttle and fuel: acceleration `throttle / 8 * lander.thrust` (first guess 150 u/s^2) along the heading. Fuel burns `throttle` units, and a tank that cannot cover the tick burns what is left for a matching share of the push. A full tank is `round(lander.fuel * dev.fuel * track fuel * 8 / h)` units, a whole number: `lander.fuel` is seconds of full thrust (first guess 5 s, so 4,800 units and 750 u/s of speed change).
4. **Kick.** `v += a * h`.
5. **Drift with contact.** Planet Golf's sub-move rule, lifted: with nothing near (by the reach), one move of `v * h`. Otherwise enough sub-moves that no disc of the lander travels further relative to a near planet per move than `contact.maxTravelFrac` of the smallest disc's radius, the turn's sweep included, and after each move every near planet is tested (Contact, below). Stop as soon as the lander is not flying.
6. **Stars.** Inside a star's kill radius: `sun` or `blackhole`.
7. **Gates.** As Planet Golf's step 7.
8. **Bounds.** Outside the circle: `lost`.
9. **Bookkeeping.** Air ticks, the dominant body, the flags (`contact`, `impact`, `warped`, `thrust`, `fuelOut`, `atmo`, `landed`, `liftoff`).

There is no rest rule. A lander is down the tick its touchdown is judged good.

## Contact and the landing rule

### The query

Per near planet, in the body's frame, Planet Golf's `queryTerrain` is run for each disc in a fixed order: the hull, the left foot, the right foot. It is lifted with its guarantees (the liquid test, the radial failsafe that must never run, the closest point over a window of segments) and takes the disc's radius as an argument. Each query gives a surface, a normal and a penetration, or no contact.

### The judgement (`core/landing.ts`)

On a sub-move where a disc touches, in the order above, with everything measured relative to the planet:

| Touching | Result |
|---|---|
| A liquid, by any disc | `water` or `lava` |
| Rubber, by any disc | A bounce (below) |
| The hull on solid ground | `crashed` |
| A foot on solid ground, moving away from it or along it | Nothing: this is a lift-off, or a foot skimming. The foot is pushed out by its penetration |
| A foot on solid ground, closing on it | Judge the touchdown |

**The ground line.** A touchdown is measured against the ground under both feet, not the segment one foot happens to meet. The ground line runs between the two points of ground closest to the two feet. Its normal, outward, is the ground normal for the judgement. On a pad this is the local vertical at the lander's centre, however small the moon, so an upright landing on a pad always reads a tilt of 0.

A touchdown is good when all of these hold, with limits from the row of the surface the closing foot met:

- speed into the ground: the lander's centre velocity along the ground normal, at most `vn`
- speed along the ground: the centre velocity along the ground line, at most `vt`
- tilt: the angle between the lander's up and the ground normal, at most `tilt`
- spin: at most `spin`
- slope: the angle between the ground normal and the local vertical at the centre, at most `landing.maxSlope` (first guess 20 degrees)

Good: status `landed`. The velocity becomes the body's, the heading becomes the ground normal, the spin 0, and the lander is placed with both feet resting on the ground line's two points and stored as an offset on the body, so it rides a moving moon bit for bit. A `landed` event carries the body, the surface, the pad index or -1, the measures and a grade (`perfect` when every measure is under half its limit). A landing is a pad landing when both of the ground line's points are on that pad's run.

Not good: status `crashed`, with a `crash` event carrying the measures and which limit was broken first, so the screen can say why.

First-guess limits:

| Surface | `vn` (u/s) | `vt` (u/s) | `tilt` (deg) | `spin` (deg/s) | Notes |
|---|---|---|---|---|---|
| pad | 28 | 16 | 14 | 90 | |
| rock | 22 | 12 | 12 | 90 | |
| dust | 36 | 20 | 14 | 90 | Forgives a hard arrival |
| ice | 24 | 4 | 12 | 90 | Forgives no sideways speed |
| rubber | 22 | 12 | 12 | 90 | Only for an arrival too slow to bounce |
| water, lava | | | | | A loss |

**Rubber.** A disc closing on rubber is pushed out along the touched segment's normal by its penetration, and the lander's speed into the ground is turned round times `landing.rubberBounce` (first guess 0.9), capped as Planet Golf caps it. The hull bounces as the feet do. When the rebound would be under `landing.rubberMin` (first guess 10 u/s) there is no bounce: a foot is judged as a touchdown by rubber's row, and a hull is a crash. That is the stopping rule, as Planet Golf's `bounceMin` is for the ball.

`// OPEN:` a middle band between landed and crashed. `// OPEN:` whether a landed lander on ice should slide.

### Why it cannot tunnel

Planet Golf's proof is for a disc: a disc of radius `r` that moves less than `r` plus the skin between tests must overlap the ground before its centre crosses it. A point has no such proof (it can pass clean through a narrow peak between two tests), which is why the feet are discs and not points.

The proof is carried over disc by disc. `resolveTuning` holds Planet Golf's invariants with the smallest disc's radius (the foot's 3 u) in place of the ball's 5 u: the travel per sub-move, the turn's sweep at the reach, a rubber rebound and the rail's closing speed together stay under the foot's radius plus the skin. That means more sub-moves than Planet Golf near a planet at speed (at the first guesses about 1.2 u a move, so three moves a tick at 300 u/s), which is cheap. M1's contract writes the bound out, and `tests/core/tunnel.test.ts` throws landers at every planet of every track at every heading and spin, as Planet Golf throws balls. The validator's `speed-bound` rule is recomputed with the speed a full tank can add.

## Route rules (`core/route.ts`)

The route is in the core, not the game layer, so the autopilot, a replay and the server's check all read the same finish.

`watchRoute(progress, lander, track, bodies, tick)` runs after the step:

- **Ring.** The lander's centre passed through the next ring's disc during the tick. The test is the tick's line of travel against the disc, in the ring's own frame (the start of the tick relative to where the ring's centre was then, the end relative to where it is now), so a fast pass near the rim cannot be stepped over at any speed.
- **Pad.** On the tick a lander lands with a pad index: if that pad is the route's next item, the route advances. If the pad refuels, the tank is filled and the pad becomes the checkpoint: the respawn point, with the route progress as it is at that moment.
- **Finish.** When the route's last item (always a pad) is done, `progress.finishTick` is the tick, once.

`respawn(lander, progress, track, tuning, bodies)` puts the lander on the checkpoint pad, landed, with a full tank, riding the body to where it is now, and puts the route progress back to what it was at that checkpoint. So a ring passed since the last refuelling pad must be flown again, and a respawn is never a free trip home. A pad that does not refuel counts for the route but is not a checkpoint. The start pad always refuels, so there is always a checkpoint.

The delay between a wreck and its respawn is `race.respawnTicks` in the hashed config. A run record lists its respawn ticks, and a replay refuses one that comes sooner after its wreck than the delay.

## Run records (`core/run.ts`)

A run is `{ track id, track hash, config hash, start tick, the inputs run-length encoded as (input, ticks) pairs, the respawn ticks, the finish tick, and a state hash every N ticks }`.

- `replayRun(track, tuning, record)` flies it through `advance` and returns the finish tick and whether every state hash matched.
- A ghost of the same config hash is drawn by replaying its inputs beside the live lander, one `step` a tick. A ghost of another hash cannot be replayed and is dropped, with a note to the player that the physics changed.
- `tests/core/run.test.ts` holds that a recorded run replays bit for bit, and that one changed input changes the hash.

## Prediction (`core/predict.ts`)

Lifted from Planet Golf's `predictFlight`: copy the lander into a scratch lander, run `step` with input 0 against bodies advanced tick by tick, record a point every 2 steps. The line stops at the first contact, a loss, or the horizon (first guess 6 s, 720 steps, times `dev.preview`). The end records what was met and, for ground, the four landing measures as they would be on arrival with the present heading, so the HUD can colour the arrival speed. A warp starts a new run of points.

The same step, no second integrator. `tests/core/predict.test.ts` holds every point bit-equal to a lander flown with the engine off.

## Stranded (`core/strand.ts`)

Planet Golf's strand watch, changed to read a lander: with the tank empty, a closed orbit for 2.5 s or 30 s in the air latches `stranded`. A lander landed with an empty tank anywhere but on a pad that refuels is stranded too. The game offers the respawn button. A lander in a closed orbit with fuel left is not stranded.

## The autopilot (`core/autopilot.ts`)

The headless pilot that proves a track can be finished and gives a reference time. It replaces Planet Golf's bot. It only ever produces inputs: it flies through the same `step`.

The plan is a search over a small plan per leg, scored by flying it:

- A leg's plan is a few burns (a heading rule, a throttle and a length each), then a terminal landing rule: point against the motion relative to the target body, start the stopping burn when the stopping distance at full thrust reaches the height left with a margin, and come upright for the last few units.
- A seeded search (random, then refined) over the burns' numbers, with the leg flown for each candidate.
- Legs are solved in order, each starting from the state the last one ended in.

It needs to finish, not to be fast. This is the least certain part of M1: slingshots and moving pads may beat a simple plan. If a track's kind defeats it, the fallback gate for that track is a recorded human run that must replay to the finish, and the milestone summary says so. `// OPEN:` whether the autopilot also flies as an opponent.

## How it is tested

- **Lifted property tests** for the world: orbits, energy, flyby angle, escape speed, rails against their closed form, atmosphere, wormhole exit, terrain invariants.
- **Lander property tests:** a full burn is exactly the tank and adds exactly `thrust * fuel` in free space; a hover at thrust equal to gravity holds height; turn reaches the commanded rate in the stated time; a touchdown just inside each limit lands and just outside each crashes, on every surface; a landed lander rides a moving moon bit for bit; lift-off from a pad at thrust to weight above 1; no lander tunnels at any heading; a rubber bounce returns its share.
- **Route tests:** rings and pads count in order only; a refuel fills the tank; the finish tick is the touchdown's; a respawn lands on the pad wherever the moon has gone.
- **Determinism:** two runs of the same record compare equal after every tick; the cross-engine spec.
- **Fuzz:** seeded random inputs from random states on every track for 120 s. No failsafe recovery, no NaN, nothing faster than twice the track's speed bound, every flight ends or is truly in orbit.
- **Regression goldens:** hand-written cases on frozen fixture tracks that between them reach every outcome and every surface's landing and crash, both gate directions, air drag, a refuel, a respawn and a finish; and on each series track the autopilot's run. `npm run golden -- --write` records them again after a change made on purpose.

## Open items

Marked `// OPEN:` in code when built: the scale; rate control or momentum; the lander's shape and every landing limit; speeds measured at the centre and not at the foot; a middle landing band; sliding on ice; rubber's numbers; the heading set to the ground normal on landing; the fuel a full tank holds; the preview horizon; the pad's width; what the autopilot cannot fly.
