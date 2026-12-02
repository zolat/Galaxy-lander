# Exploring a pivot: an endless galaxy in place of races

Status: a record. The owner took the pivot on 2 December 2026 ("Let's execute on the pivot. We can address these concerns as we go and build more iteratively"). The numbered docs were rewritten from this note the same day, with each fork's recommendation as a working default to be changed by play. This note is not kept true.

## The pivot

The owner's three ideas:

1. Huge areas and exploration, in place of races to a fixed point.
2. The score is distance from home.
3. The world is generated, not made by hand.

Put together: you lift off from a home pad into a galaxy with no edge. Every system out there is generated from a seed. You hop from pad to pad, refuelling as you go, and the game asks one question: how far from home can you get?

## The one rule the score needs

Distance has to be banked by landing. The score is the distance from home of the furthest pad you have landed on.

The reason is physics. A lander that burns its whole tank outward escapes and coasts for ever, so "furthest point reached" has no limit and rewards doing nothing. Distance flown along the path is worse: an orbit adds to it for ever. Banking on a landing makes the lander game's hard part, the touchdown, the act that scores. The distance of the lander in flight shows as a second, unbanked number, which is where the tension is: you are 4,000 u past your best with a quarter of a tank and no pad in sight.

## What a generated galaxy needs from the simulation

The world is still a formula. It was a formula of the tick. It becomes a formula of the seed, the place and the tick.

- **Sectors.** The plane is a grid of square sectors (first guess 6,000 u a side). A sector's contents come from a hash of the seed and its grid position: one to three systems, each a root body with moons on rails, pads, perhaps air, lava, a sun, a black hole. The same seed gives the same galaxy on every device.
- **A generated system is a track file's `bodies`.** The generator writes the same body, terrain and pad data the schema already defines, and the same compiler, terrain build and validator read it. Hand-made systems still exist as set pieces the generator places: home is one (Pip), and Planet Golf's nine layouts are a ready stock of landmarks.
- **Gravity gets a reach.** Summing every body in an endless galaxy is impossible, and cutting bodies off as sectors load would make the pull jump. So each body's pull fades smoothly to exactly nothing at a set distance (first guess about 1,500 u for a planet, more for a black hole), and no reach is longer than a sector. Then only the 3 by 3 sectors round the lander can matter, and the force is a pure function of where you are, whatever happens to be loaded. Inside a system nothing changes: at 1,500 u Pip pulls at under a three-hundredth of the engine's thrust already.
- **A system stays inside its sector.** Orbits and reaches are kept within the sector that owns them, so the set of bodies that can matter changes only when the lander crosses a sector line. That is the one moment the active set is rebuilt, outside the hot path.
- **No boundary.** "Lost in space" goes. A lander with an empty tank in the gap between systems is stranded, by the rule the plan already has.
- **Far from home.** `Float64` holds positions to a millionth of a unit out past a billion units, which is thousands of hours of flying, so the simulation keeps plain coordinates. Drawing does not: the renderer works in coordinates relative to the camera's sector.
- **Wormholes become long roads.** A gate's partner can be many sectors away. Its sector is generated when the gate comes into the active set.

Hard rules 1 to 5 all hold. Rule 4 gains two words: the world is a formula of the seed and the tick.

## The hard part is the generator

In the race plan the risk was a person making nine good tracks. Here it is a program making endless good ones. What it has to promise:

- **Valid.** Every generated system passes the validator's rules (no overlaps, no terrain kinks, gravity inward at every pad, enough thrust to leave every pad, rail speeds the contact proof allows). The generator builds within ranges that make most of this true, runs the static rules on each sector as it makes it, and rolls a failed sector again with the next number in its sequence. That is still a formula of the seed.
- **Connected outward.** From every pad there is at least one pad further from home that a tank can reach, by an estimate of the fuel a hop costs (lift-off, transfer, landing). No player is walled in by bad luck.
- **Rising.** Near home: small light planets close together, pads everywhere. Further out: heavier planets, longer gaps, moving moons, air, lava, suns, black holes, fewer pads. Distance is the difficulty dial, which is what makes distance worth scoring.
- **Varied.** Regions with a character (an ice field, a cluster of binaries, a black hole and its court), so that which way you go is a real choice.

How it is proved, since nobody can look at an endless galaxy: generate tens of thousands of sectors headless and hold every one to the validator; have the autopilot fly a sample of hops at each distance band and report how many it lands; and a tool that draws a contact sheet of generated sectors so a person can judge by eye whether they look like places worth flying to.

## Forks for the owner

Each has a recommendation. The first two shape everything else.

| Fork | Options | Recommendation |
|---|---|---|
| **What a crash costs** | (a) The run ends: one lander, how far can it get. (b) Back to the last pad, and the galaxy remembers how far you have been | (b) as the main game. A landing is a high-variance thing to stake a ten-minute run on, most of all by touch, and "exploration" suggests a place you come back to. (a) is a strong second mode later: one lander, a daily seed |
| **Whose galaxy** | One fixed seed that every player shares, or a seed per player | One shared galaxy. Scores compare, a place can be talked about ("the binary north of home"), and friends can leave marks in it. A private seed is a setting |
| **Finding the way** | See only what is on screen, or a scanner | A scanner: markers to the nearest pads with distance and a guess of the fuel, and a map that fills in as you go. Blind flight into the dark with a finite tank is a coin toss |
| **Empty space** | Real-time cruising, or a time skip while coasting | Keep systems close enough that a hop is 20 to 60 s, and add a fast-forward for a long coast in single player (the fixed step makes it trivial: more ticks a frame) |
| **Progress beyond distance** | Nothing, discoveries (bodies landed on, named), or upgrades (tank, engine) | Distance and discoveries. No upgrades in v1: they change the physics per player, which complicates ghosts, records and fairness |
| **Is every direction equal** | The same difficulty at the same distance all round, or easier and harder ways out | Start equal by distance, with regions differing in character and not in difficulty. Tune after play |
| **Racing** | Dropped, or kept as a mode | Dropped from v1. The pad to pad hop is still the unit of play, so a timed hop could come back later at little cost |

## Multiplayer after the pivot

Most of `06-multiplayer.md` survives, because it never depended on tracks: landers still never touch, each player still flies alone in a shared world, the server still only runs a room and relays positions.

- **Live: an expedition room.** The room shares a seed and a clock. Everyone lifts off from home at GO and flies for a fixed time (say ten minutes). The furthest banked distance when the clock stops wins. It is the race room with the finish line replaced by a deadline, and the fairness rules (ticks follow the shared clock) matter exactly as before.
- **Later, cheaply: marks in the shared galaxy.** A friend's furthest pad shown on your map, a flag planted, a ghost of their hop from a pad. This needs a small store, not a live server.
- A persistent galaxy where strangers fly about together is out of scope.

## What survives, what changes, what goes

| | |
|---|---|
| Survives whole | The lift from Planet Golf (M0). The lander, the step, contact, the landing rule, the deterministic maths, prediction, controls, readouts, camera, the feel check (M1's physics and all of M2). The pure net layer and the room |
| Changes | The world: sectors, an active set of bodies, gravity with a reach, no bounds. The track format becomes the system format, used by set pieces and written by the generator. Route rules become banking rules (the frontier, the checkpoint). The validator runs on generated sectors. The autopilot proves hops by sample, not tracks by list. A run record is kept per hop, with the seed. The save holds the seed, the tick, the checkpoint, the frontier and what has been found. The map becomes a real screen |
| Goes | Rings, medals, series, the nine launch tracks, the restart in half a second, the race bar, time as the score |
| New | The generator and its tests, sector streaming, the scanner, discovery and names, the contact-sheet tool |

## Milestones if the pivot is taken

M0 and M2 are as planned. M1 gains the sector world and gravity's reach, on a hand-made home system, and a first generator is built beside it as a spike with the contact sheet, since it is pure core and tools and needs nothing drawn in the game. M3 becomes "the galaxy": the generator proper, streaming, banking, the scanner, the map, the save. M4 is the expedition room.

## Risks the pivot adds

| Risk | What would be done about it |
|---|---|
| Generated places feel samey after twenty minutes | Set pieces among the generated systems, regions with character, rare finds. The contact sheet and play decide, early |
| The difficulty ramp tops out or walls players in | The outward-connected promise, held by test. The ramp's shape is tuned by play, and may need to level off |
| Long sessions with no natural end on a phone | Every pad is a save point. The timed expedition is the short game |
| Checkpoints remove all tension | The unbanked distance, thin fuel, and how far the last refuelling pad is behind you. If it is still too soft, a crash can cost more (a fork above) |
| A hop can be unwinnable in ways the fuel estimate misses | The autopilot's sample by distance band, and a stranded lander always has the respawn |
| Scope: a generator is a second hard problem beside the lander | The spike in M1 says early whether a simple generator is enough |
