# Galaxy Lander: Physics Spec

Status: the lander, the step, contact, the landing rule, the journey, the coast line, the readout, the strand watch and the fuzz are built (step 1, 2 December 2026) and this document says what was built. The galaxy's part is built in step 3. Numbers marked "first guess" exist so there is something to fly. They are tuned by play.

The world half of this document is Planet Golf's simulation as built (`space-golf/docs/03-physics-spec.md`), lifted. The lander half is new.

## Units and conventions

As Planet Golf, unchanged:

- World units are "u", time is seconds. +x is right, +y is down.
- In code, angles are radians in screen orientation, clockwise positive. System data gives angles in compass degrees, 0 up and clockwise positive. `src/core/angles.ts` is the only place the two meet.
- The step is fixed: `h = 1/120` s. One step is a tick. Time is the tick count, a whole number, and every timer is a whole number of ticks.
- A body's surface gravity `g` is authored. `mu = g * R^2`.
- `Float64` everywhere in `core/`.

## Determinism across engines

Planet Golf sends engine-dependent maths through one file so that cross-device replays would be a one-file change, and never made the change. Galaxy Lander makes it, because two devices must build the same galaxy from one seed, terrain included, and a recorded hop must replay on another machine.

Steps 1 to 4 run on one device and use Planet Golf's `maths.ts` as it is (engine aliases, with every other use banned by lint). The change below lands in step 5 at the latest, before anything is shared between devices.

- `src/core/maths.ts` implements `sin`, `cos`, `atan2`, `exp` and `pow` in plain arithmetic (`+ - * /`, `Math.sqrt`, `Math.floor`, `Math.abs`), which the language specifies exactly, and JavaScript never fuses a multiply and an add. Every function on Planet Golf's ban list (`sin`, `cos`, `tan`, the inverse and hyperbolic functions, `exp`, `expm1`, the logarithms, `pow`, `hypot`, `cbrt`) and `**` is a lint error everywhere in `core/`, `maths.ts` included.
- Accuracy target: within 1e-12 of the true value over the ranges the core uses. Exactness to the last bit against the true value does not matter. Sameness on every engine does. The ranges are written down: a rail's angle grows with time, so `bodiesAt` will reduce it to one turn with whole-number arithmetic on the tick before it reaches `sin` and `cos` (lifted as it is in step 1, which passes the angle straight through; `// OPEN:` in `bodies.ts`).
- Planet Golf aliases the engine's functions on purpose: its `maths.ts` notes that a float passed through a function written in the repo can be boxed when the call is not inlined, and the hot path may not allocate. So the new `maths.ts` comes with a benchmark and the allocation test on it (millions of `bodiesAt` and step calls, at most 2 garbage collections) before the build moves onto it. The step calls `sin` and `cos` of the heading once a tick and reuses the pair.
- `tests/core/maths.test.ts` holds a table of inputs with the exact bit pattern of each result. `tests/e2e/determinism.spec.ts` runs the same table, and a set of recorded runs, in Chromium, WebKit and Firefox and compares state hashes with Node's.
- Nothing in `core/` reads the clock or `Math.random`. The RNG (mulberry32) and the hashes are integer arithmetic.
- No allocation in the step, contact, rails, world, prediction or events, enforced by lint and counted by a test, as in Planet Golf.

## Configuration and tuning

Planet Golf's pattern, lifted: `CONFIG` is deep-frozen. The step never reads it: it reads a `Tuning` made once by `resolveTuning(config, dev)`, which holds every constant the hot path needs and throws when an invariant fails. `configHash(config)` is stamped on compiled systems, tunings, goldens, hop records and the save, and a world refuses a system and a tuning whose hashes differ.

One change: `core/config.ts` holds `CONFIG` only. The groups that are not hashed (feel, display, save, network) move to `core/feel.ts`. Planet Golf's one file had reached 2,000 lines.

Dev multipliers for the Tuning panel, all 1 by default: `gravity`, `thrust`, `turn`, `fuel`, `preview`, and `limits`, which scales every solid surface's `vn`, `vt` and `tilt` limit alike (not spin, not slope). Each is above 0 and at most `limits.devMax` (4); gravity and fuel may be 0. A game played with any multiplier off 1 banks no distance.

## Scale

Planet Golf's numbers suit a ball hit at 300 u/s. On Pip (R 115, g 240) a fall from 100 u takes about 0.9 s and a low orbit 4.4 s. A lander 17 u tall needs a calmer world to be landed by hand.

The plan, to be settled by play in steps 1 and 2:

- Systems carry lower gravity than Planet Golf's levels (first guess 0.3 times), in the home system's file and in the generator's ranges. Pip at g 72: the fall from 100 u takes about 1.7 s, circular speed at the surface is 91 u/s and a low orbit is 7.9 s.
- Rails are not Keplerian, so periods are authored and are unaffected by `g`.
- Engine thrust is set against that gravity (below), and the validator holds every pad to a least thrust to weight.
- The Tuning panel's gravity and thrust multipliers are how the numbers are found.

## The world (lifted)

These behave exactly as in Planet Golf, and `docs/08-planet-golf-lineage.md` lists the files:

- **Bodies on rails.** State for one instant is a `Float64Array` of `[x, y, vx, vy]` per body, filled by `bodiesAt(system, tuning, tick, out)` from the tick alone. A negative tick is valid and is used for the countdown. Kinds: planet, sun, black hole, anchor.
- **Gravity.** Every body but anchors pulls `mu / max(d^2, soft2)`. The dominant body is the one with the largest `mu / d^2`.
- **Atmosphere.** Inside a shell, drag `kd * (v - vBody)`, with `kd` rising linearly from 0 at the top to the authored `drag` at the nominal radius.
- **Terrain.** A closed polyline per planet built once at compile: samples, seeded noise, authored features, painted zones, shaped runs. Liquids sit in a basin with a bank. Flats are exactly level.
- **Stars.** A sun or black hole kills inside 0.92 of its radius.
- **Wormholes.** Paired gates of radius 26 u with a cooldown. Velocity is unchanged, and the lander's heading and spin are unchanged too.
- **Orbit analysis.** The two-body estimate against the dominant body: bound or not, closed or not, with the lander's reach in place of the ball's radius in the closed-orbit floor. It drives the readout and the stranded rule, not the motion.

Two world changes:

- **Surfaces.** Planet Golf's `tee` and `green` become one authored-by-the-compiler surface, `pad`. `fairway`, `rough` and `rock` become `rock` (the default base). `sand` becomes `dust`. `ice`, `rubber`, `water` and `lava` stay. Seven in all: `pad`, `rock`, `dust`, `ice`, `rubber`, `water`, `lava`.
- **Pad flats.** The compiler paints a pad zone `pad.halfWidth` of arc either side of every pad (first guess 22 u) and levels it by the flat rule Planet Golf uses for its tee and green.

## The galaxy (step 3)

`04-galaxy-format.md` has the sectors and the generator. What they ask of the simulation:

- **Gravity has a range.** A body pulls as above out to `gravity.fadeFrom` of its range, then the pull is multiplied by a smooth fade that reaches exactly 0 at the range and stays 0 beyond. The range is `gravity.range` for a planet (first guess 1,500 u), longer by a factor for a sun and a black hole, and never longer than a sector. At 1,500 u Pip at g 72 pulls at 0.42 u/s^2, a 350th of the engine's thrust, so inside a system nothing is felt to change. What it buys: the force on a lander is a pure function of the seed, the place and the tick, whatever sectors happen to be loaded.
- **The active set.** A world holds the bodies of the 3 by 3 sectors round the lander's sector, at most `sim.maxBodies`. `bodiesAt` fills the buffer for the set. The set is rebuilt when the lander's centre crosses a sector line, by the game between ticks, never inside the step. Because nothing outside the set can pull or be touched, the rebuild changes no force and no contact.
- **No boundary.** There is no `lost`. A lander that coasts out of every range flies straight.
- **Plain coordinates.** Positions are `Float64` world units from home. They hold a millionth of a unit out past a billion units, which is thousands of hours of flying. The renderer, which works in 32 bits, draws relative to the camera's sector.
- **The tick is the galaxy's clock.** Rails are a formula of the tick. A save keeps the tick, so a moon is where it was left.
- **Wormholes.** A gate's partner may be in another sector. That sector is compiled when the gate enters the active set, so a warp never waits.

Steps 1 and 2 fly one hand-made system with every body in the set and plain inverse-square gravity. The range and the set arrive in step 3, and the goldens are recorded again then.

## The lander

`Lander` holds position, velocity, heading (radians), spin (radians per second), fuel (whole units), status, the body it rides and its offset from it, the last contact's surface and normal, the dominant body, the gate cooldown, air ticks, the flags of the last step and a failsafe count that must stay 0.

Status: `flying`, `landed`, then the losses: `crashed`, `water`, `lava`, `sun`, `blackhole`.

Shape, in the lander's own frame with "up" along the heading (first guesses). Every part is a disc, because Planet Golf's contact query and its proof are for discs:

- A hull disc of radius 5 u at the centre (`lander.hullRadius`).
- Two foot discs of radius 3 u (`lander.footRadius`), centred 8 u either side of the centre line and 9 u below the centre, so the lander stands 12 u below its centre with 7 u of clear space under the hull, 16 u across the feet's centres (22 u across their outer edges) and 17 u from the bottom of the feet to the top of the hull. The first guess had a hull of 6 u and feet 6 u below the centre, which drew as a ball with two pebbles; the taller stance reads as a lander.

Two numbers replace Planet Golf's one ball radius, and the step's contract lists every use of `ball.radius` and `ballR` in the lifted code with which one takes its place:

- **The disc radii** go to the contact query and to each terrain's search window (built at compile from the largest disc).
- **The reach**, the furthest any part is from the centre (`hypot(8, 9) + 3`, 15.04 u: a foot's outer edge), goes to the broad phase that decides a planet is near, the closed-orbit floor, and the validator's clearances (a gate to a body, a body to the bounds).

### The input

One small whole number per tick, so a run is a short list:

- `turn`: -8 to 8, eighths of the full turn rate. Negative is anticlockwise.
- `throttle`: 0 to 8, eighths of full thrust.

Keys send a turn of -8, 0 or 8 and a throttle of 0, 4 or 8. A stick or a gamepad uses the range. `packInput(turn, throttle)` puts the pair in one integer, `turn * 16 + throttle`, so the engine off with no turn (`INPUT_NONE`) is 0; `inputTurn` and `inputThrottle` take it apart. `packInput` throws for anything outside the ranges; the step reads any other number as the nearest input it could be. Controllers in the game layer turn fingers and keys into this number. The core never sees a pointer.

### The tick

`advance(world, lander, journey, input, events)` is one tick for one lander: clear the events, add 1 to `world.tick`, put the bodies where their rails have them, then `step(lander, world, input, events)` and `watchJourney(journey, lander, world, events)`. Landers do not read one another, so any number may be stepped against one body buffer in any order; a caller with several runs the tick and the bodies once and steps each. `seek(world, tick)` jumps the bodies to a tick without stepping.

### The step

`step(lander, world, input, events)`, in order (the world gives the compiled bodies of the active set, the tuning and the body buffer):

0. **Not flying.** A wrecked lander does nothing. A landed lander rides its body (position and velocity from the body's state at the end of the tick and the offset, so it rides a moving moon bit for bit) and does not turn. With throttle and fuel the engine burns fuel as in step 3, and the lander lifts off only when the push along its heading beats the net pull of gravity along the ground's normal. In the step's own terms: when this tick's kick, gravity at the centre plus the push, would leave the lander moving away from the ground along its normal against the body's velocity at the end of the tick. Measured against the moving body, that counts the body's own swing on its rail, so a lander that lifts off a moving moon does not fall straight back. Then its status is `flying`, it keeps the body's velocity it rode with, it does not turn this tick, and the step carries on from step 2. Otherwise it stays landed and returns. So a throttle too low to lift wastes fuel and nothing else: no lift-off event, no second landing.
1. **Turn.** The commanded rate is `turn / 8 * lander.turnRate` (first guess 200 degrees per second). The spin moves towards it by at most `lander.turnAccel * h` (first guess 2,400 degrees per second squared, so full rate in ten ticks, 1/12 s), and is set to it exactly once within that. The heading advances by `spin * h`, spread evenly over the step's sub-moves (the up vector turns by the same angle each piece) so the feet never sweep further in one move than the contact bound allows. The heading is kept within -PI..PI. Turning costs no fuel. `// OPEN:` rate control or momentum.
2. **Gravity and atmosphere.** As Planet Golf's step 1, taken at the centre where the step begins, with the dominant body.
3. **Thrust.** With throttle and fuel: acceleration `throttle / 8 * lander.thrust` (first guess 150 u/s^2) along the heading as the step begins (one `sin` and `cos` of the heading a tick). Fuel burns `throttle` units, and a tank that cannot cover the tick burns what is left for a matching share of the push. A full tank is `round(lander.fuel * dev.fuel * 8 / h)` units, a whole number: `lander.fuel` is seconds of full thrust (first guess 5 s, so 4,800 units and 750 u/s of speed change).
4. **Kick.** `v += a * h`.
5. **Drift with contact.** Planet Golf's sub-move rule, lifted: with nothing near (by the reach), one move of `v * h`. Otherwise `n = ceil((|v - vBody|max + |spin| * reach) * h / maxTravel)` sub-moves, capped at `sim.maxSubMoves`, so no disc of the lander travels further relative to a near planet per move than `contact.maxTravelFrac` of the smallest disc's radius, the turn's sweep included, and after each move every near planet is tested (Contact, below). Stop as soon as the lander is not flying.
6. **Stars.** Inside a star's kill radius: `sun` or `blackhole`, with a `wrecked` event.
7. **Gates.** As Planet Golf's step 7: velocity, heading and spin unchanged, then the cooldown.
8. **Bookkeeping.** Air ticks (flying ticks since the last contact), the dominant body (set on every flying step), the flags (`contact`, `impact`, `warped`, `thrust`, `fuelOut`, `atmo`, `landed`, `liftoff`).

There is no rest rule. A lander is down the tick its touchdown is judged good.

## Contact and the landing rule

### The query

Per near planet, in the body's frame, Planet Golf's `queryTerrain` is run for each disc in a fixed order: the hull, the left foot, the right foot. It is lifted with its guarantees (the liquid test, the radial failsafe that must never run, the closest point over a window of segments) and takes the disc's radius in its query record (`q.r`, set by the caller before the call: on the hot path no float crosses a call, so the radius travels in the record as the position does). Each query gives a surface, a normal and a penetration, or no contact.

### The judgement (`core/landing.ts`)

On a sub-move where a disc touches (within `contact.skin` of the ground, as the query finds it), in the order above, with everything measured relative to the planet where it is at that sub-move. "Closing" is the lander centre's velocity against the planet along the touched normal (`// OPEN:` the centre and not the foot):

| Touching | Result |
|---|---|
| A liquid, by any disc | `water` or `lava` |
| Rubber, by any disc, closing fast enough to bounce | A bounce (below) |
| The hull on solid ground (on rubber: closing too slowly to bounce) | `crashed`, `Fail.hull` |
| A foot on solid ground, or the hull on rubber, moving away from it or along it | Nothing: this is a lift-off, or a foot skimming. The lander is pushed out by the disc's penetration |
| A foot on solid ground, closing on it | Judge the touchdown |

**The ground line.** A touchdown is measured against the ground under both feet, not the segment one foot happens to meet. The ground line runs between the two points of ground closest to the two feet: each is the nearest point of the outline to that foot over the terrain's search window, whether or not that foot touches (a foot over a liquid takes the liquid's level straight under it). Its normal, outward, is the ground normal for the judgement; if the two points coincide (a sharp crest) the touched normal stands in. When both points lie on one pad's flat, the ground is that pad's level arc, and its normal is taken as the local vertical at the lander's centre, which the chord between the two points approximates to a fraction of a degree. So an upright landing on a pad reads a tilt of exactly 0 (to rounding) however small the moon. Off a pad the ground line follows the feet: a leaning lander's feet sit `footY * sin(tilt)` to one side of its centre, so on round ground its judged tilt is larger than its lean from the centre's vertical by about that over the radius (a 10 degree lean reads 10.7 on a Pip-sized round planet and 11.9 on a moon of R 30).

A touchdown is good when all of these hold, with limits from the row of the surface the closing foot met:

- speed into the ground: the lander's centre velocity along the ground normal, at most `vn`
- speed along the ground: the centre velocity along the ground line, at most `vt`
- tilt: the angle between the lander's up and the ground normal, at most `tilt`
- spin: at most `spin`
- slope: the angle between the ground normal and the local vertical at the centre, at most `landing.maxSlope` (first guess 20 degrees)

The limits are broken in that order, and a NaN breaks any of them.

Good: status `landed`. The velocity becomes the body's, the heading becomes the ground normal, the spin 0, and the lander is placed with both feet resting on the ground and stored as an offset on the body, so it rides a moving moon bit for bit. On a pad each foot's disc touches the level arc; elsewhere the feet rest on the ground line, with the centre kept where it was along the ground. The pose is checked before it stands: if the hull would touch the ground it is a crash (`Fail.hull`), if a foot would be sunk below the ground (ground too rough to stand on) it is a crash (`Fail.steep`), and if a disc would be in a liquid the liquid takes it. A `landed` event carries the body, the surface, the pad index or -1, the measures and a grade (`perfect` when every measure, slope included, is under half its limit). A landing is a pad landing when both of the ground line's points are on that pad's run.

Not good: status `crashed`, with a `wrecked` event carrying the measures and which limit was broken first (`Fail`), so the screen can say why. Every wreck (a crash, a liquid, a star) raises a `wrecked` event, and the wreck keeps its offset from the body it struck so it can be drawn riding a moving one.

First-guess limits:

| Surface | `vn` (u/s) | `vt` (u/s) | `tilt` (deg) | `spin` (deg/s) | Notes |
|---|---|---|---|---|---|
| pad | 28 | 16 | 14 | 90 | |
| rock | 22 | 12 | 12 | 90 | |
| dust | 36 | 20 | 14 | 90 | Forgives a hard arrival |
| ice | 24 | 4 | 12 | 90 | Forgives no sideways speed |
| rubber | 22 | 12 | 12 | 90 | Only for an arrival too slow to bounce |
| water, lava | | | | | A loss |

**Rubber.** A disc closing on rubber is pushed out along the touched segment's normal by its penetration, and the lander's speed into the ground is turned round times `landing.rubberBounce` (first guess 0.9), capped at `contact.maxRebound` as Planet Golf caps it; the speed along the ground, the heading and the spin are kept. A `bounce` event carries the arrival's measures. The hull bounces as the feet do. When the rebound would be under `landing.rubberMin` (first guess 10 u/s) there is no bounce: a foot is judged as a touchdown by rubber's row, and a hull is a crash. That is the stopping rule, as Planet Golf's `bounceMin` is for the ball. It means rubber judges only arrivals slower than `rubberMin / rubberBounce` (11.1 u/s), so its `vn` limit is never what decides.

`// OPEN:` a middle band between landed and crashed. `// OPEN:` whether a landed lander on ice should slide.

### Why it cannot tunnel

Planet Golf's proof is for a disc: a disc of radius `r` that moves less than `r` plus the skin between tests must overlap the ground before its centre crosses it. A point has no such proof (it can pass clean through a narrow peak between two tests), which is why the feet are discs and not points.

The proof is carried over disc by disc, and the bound is written out in full at the top of `core/landing.ts`. `resolveTuning` holds Planet Golf's invariants with the smallest disc's radius (the foot's 3 u) in place of the ball's 5 u: the travel per sub-move (`contact.maxTravelFrac` 0.4 of it, 1.2 u, with the turn's sweep at the reach counted inside it by the step's choice of sub-moves), a bounce (rubber's, or 1 for a foot that skims solid ground and keeps its speed along it; a push out moves every disc by the penetration of the one pushed) and the rail's closing speed together stay under the foot's radius plus the skin: `1.2 * max(1, rubberBounce) + railTravelMax < 3 + skin` (invariant 2), and in the sharpest allowed corner `0.4 * max(1, rubberBounce) / cos(maxConcaveKinkDeg) < 1` (invariant 1). Each terrain's search window is built for the largest disc (the hull). That means more sub-moves than Planet Golf near a planet at speed (about three moves a tick at 300 u/s), which is cheap.

The sub-moves are capped at `sim.maxSubMoves`, so the bound holds while `(speed + turnRate * reach) * h <= maxSubMoves * maxTravel` (38.4 u a tick). The validator's `speed-bound` rule, recomputed with the speed a full tank can add, holds a lander at its system's speed bound to `1 / speedMargin` of that, and `resolveTuning` holds the turn's sweep to the rest: invariant 9, `turnRate * dev.turn * reach * h <= (1 - 1 / speedMargin) * maxSubMoves * maxTravel` (0.44 u at the first guesses). Dev multipliers on thrust and fuel are outside the validator's bound, so the Tuning panel can break it, as it can in Planet Golf.

`tests/core/tunnel.test.ts` throws landers at every planet of the home and fixture systems from every side, at every heading, spinning either way at the full rate or not, from a crawl to the speed bound, and holds every disc's centre out of the ground after every tick and the failsafe count at 0. Forcing one sub-move a tick makes it fail.

## The journey (`core/journey.ts`)

Banking is in the core, not the game layer, so the autopilot, a replay and a server all read the same distance.

`watchJourney(journey, lander, world, events)` runs after the step. On the tick a lander lands with a pad index:

- The tank is filled.
- The pad becomes the checkpoint (its identity: sector, system, pad; in step 1, with one system, the pad's index).
- The pad's distance (`padDistance`) is the straight line from the home pad's body to this pad's body, each taken at its rail's centre so a moon's orbit does not make the number wobble: a body on a rail is taken at the fixed centre its chain of rails circles. If it is more than `journey.best`, it is the new best, and a `banked` event carries the gain. `// OPEN:` so a moon of the home planet is at distance 0; step 3's distances are between systems, where this does not show.

A landing on open ground does none of these.

`respawn(lander, journey, world)` puts the lander on the checkpoint pad, landed, with a full tank, upright on the pad's flat at the pad's angle, riding the body from where it is now. `placeOnPad(lander, world, pad)` does the same for any pad. The game makes sure the checkpoint's sector is in the active set first.

The delay between a wreck and its respawn is `journey.respawnTicks` in the hashed config.

## Run records (`core/run.ts`, step 2)

A journey has no end, so the unit of record is the hop: from a lift-off off a pad to the next landing or wreck.

A hop is `{ the galaxy's seed, the config hash, the start pad's identity, the start tick, the inputs run-length encoded as (input, ticks) pairs, the end tick and how it ended, and a state hash every N ticks }`.

- `replayHop(world, record)` flies it through `advance` and says whether every state hash matched.
- The last few hops are kept in memory, and "Copy last hop" on the Tuning panel puts one on the clipboard for a bug report.
- `tests/core/run.test.ts` holds that a recorded hop replays bit for bit, and that one changed input changes the hash.

## Prediction (`core/predict.ts`)

Lifted from Planet Golf's `predictFlight`: `predictCoast(world, lander, coast)` copies the lander into a scratch lander and the world into a scratch world (made once per system and tuning), runs `step` with input 0 (no throttle, no turn, so a spin dies away) against bodies advanced tick by tick, and records a point after steps 1, 3, 5 and so on, and always the last. The line stops at the first touch of a planet's surface (a landing, a crash, a liquid or a bounce; a foot skimming does not stop it), a star, or the horizon (first guess 6 s, 720 steps, times `dev.preview`). The end records what was met, where that body will be, and, for ground, the arrival's speeds into and along the ground, the tilt against the present heading (not the copy's, which the dying spin has turned), and how the rule would judge that arrival (`Fail.none` for a bounce or a liquid, `Fail.hull` for a hull strike), so the HUD can colour the arrival. A warp starts a new run of points. A lander that is not flying has no line.

The same step, no second integrator. `tests/core/predict.test.ts` holds every point bit-equal to a lander flown with the engine off.

## Stranded (`core/strand.ts`)

Planet Golf's strand watch, changed to read a lander: with the tank empty, a closed orbit for 2.5 s or 30 s in the air (no contact) latches `stranded`. A lander landed with an empty tank anywhere but on a pad that refuels is stranded too, at once. The game offers the respawn button. A lander in a closed orbit with fuel left is not stranded: after 5 s of it `orbitAdvice` says so. A wreck is never stranded.

## The readout (`core/readout.ts`, `core/orbit.ts`)

`readDescent(world, lander, out)` is the HUD's descent panel, against the planet whose ground is nearest the centre measured straight down: the height of the lowest foot above the ground straight under it (a liquid read at its level), the speed into the ground (positive closing) and along it (clockwise positive) against that body, the tilt of the lander's up from the local vertical, the surface under the centre and its limits. It uses the local vertical, not the ground line: it is a guide while flying, and on a pad the two agree. Off a pad it reads a leaning lander's tilt a little under what the judgement will measure (above). `// OPEN:` whether it should measure against the ground under the feet. `flightState(world, lander)` is Planet Golf's two-body estimate against the dominant body: `landed` for anything not flying, else escaping when not bound, in orbit when the orbit is closed (its lowest point clears the highest ground by the lander's reach and `orbit.clearance`, and any air), suborbital otherwise. `orbitInfo` gives the numbers behind it.

## The autopilot (`core/autopilot.ts`)

Step 5. The headless pilot that flies a sample of generated hops, to measure the generator's fuel estimate against real flights and to say what share of hops at each distance can be landed. It replaces Planet Golf's bot. It only ever produces inputs: it flies through the same `step`.

The plan is a search over a small plan per leg, scored by flying it:

- A leg's plan is a few burns (a heading rule, a throttle and a length each), then a terminal landing rule: point against the motion relative to the target body, start the stopping burn when the stopping distance at full thrust reaches the height left with a margin, and come upright for the last few units.
- A seeded search (random, then refined) over the burns' numbers, with the leg flown for each candidate.
It needs to land, not to be fast, and it does not need to land every hop: its job is a measurement. Slingshots and moving pads may beat a simple plan, and the report says which kinds it cannot fly.

## How it is tested

- **Lifted property tests** for the world: orbits, energy, flyby angle, escape speed, rails against their closed form, atmosphere, wormhole exit, terrain invariants.
- **Lander property tests:** a full burn is exactly the tank and adds exactly `thrust * fuel` in free space; a hover at thrust equal to gravity holds height; turn reaches the commanded rate in the stated time; a touchdown just inside each limit lands and just outside each crashes, on every surface; a landed lander rides a moving moon bit for bit; lift-off from a pad at thrust to weight above 1; no lander tunnels at any heading; a rubber bounce returns its share.
- **Journey tests:** a pad landing fills the tank, moves the checkpoint and banks only a greater distance; open ground banks nothing; a respawn lands on the pad wherever the moon has gone.
- **Galaxy tests (step 3):** the force on a lander is the same whatever extra sectors are loaded; a sector crossing changes no force and no contact; gravity is exactly 0 beyond a body's range and has no jump at it.
- **Determinism:** two runs of the same record compare equal after every tick; from step 5, the cross-engine spec.
- **Fuzz** (`core/fuzz.ts`, `core/flight.ts`): seeded random inputs for 120 s, half lifting off a random pad and half from random states in the air, on the home system and on fixture systems, and from step 3 across generated sectors. No failsafe recovery, no NaN, nothing faster than twice the speed bound, every flight ends (landed or wrecked), is truly in orbit or is escaping. A flight still coming down at 120 s coasts on, engine off, for one lap of its two-body orbit: a lap that comes round untouched is a true orbit. A bound orbit whose far point is past the system's radius counts as escaping: it leaves the system for hours. Step 3 makes that "has left every range".
- **Can it be flown:** a short closed-loop pilot in the tests hops between Pip's two pads with the first-guess numbers and lands, to show a landing can be done.
- **Regression goldens (step 2):** hand-written cases on frozen fixture systems that between them reach every outcome and every surface's landing and crash, both gate directions, air drag, a refuel and a respawn. `npm run golden -- --write` records them again after a change made on purpose.

## Open items

Marked `// OPEN:` in code when built: the scale; rate control or momentum; the lander's shape and every landing limit; speeds measured at the centre and not at the foot; a middle landing band; sliding on ice; rubber's numbers; the heading set to the ground normal on landing; the fuel a full tank holds; the preview horizon; the pad's width; a moon taken at its parent's place for distance; the strand watch latching; gravity's range and its fade; what the autopilot cannot fly.
