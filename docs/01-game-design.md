# Galaxy Lander: Game Design

Status: the plan after the pivot (the owner, 2 December 2026: exploration and distance from home in place of races, a generated world, and a build that goes step by step with concerns settled as they come up). The working defaults below are the plan's recommendations. They are built first and changed by playing.

## Goal

A lunar lander game in a galaxy with no edge. You turn the lander, fire the engine, and set it down softly on a pad. Gravity from every body bends the flight, moons move, air slows you, black holes fling you. From a home pad you hop from system to system, refuelling as you go, and the game asks one question: how far from home can you get?

It should be readable in ten seconds, tense in the last two seconds of every landing, and funny when it goes wrong.

## What comes from Planet Golf

The world's rules and look. Small planets drawn as cutaway cross-sections, real inverse-square gravity, bodies on fixed rails, terrain with surfaces, atmospheres, suns, black holes, wormholes, the dark plum palette, the honest dotted preview line, the flight readout. Home is Planet Golf's first planet, Pip, and its nine hole layouts are a stock of hand-made systems to find out in the dark.

What changes: the thing you control is a lander flown all the way, and the world is generated and endless.

## The score

**The score is the distance from home of the furthest pad you have landed on.** Distance is banked by landing.

The reason is physics. A lander that burns its whole tank outward escapes and coasts for ever, so "furthest point reached" has no limit and rewards doing nothing. Banking on a landing makes the hard part of a lander game, the touchdown, the act that scores.

The lander's distance in flight shows beside it as a second number, not yet banked. That is where the tension is: you are 4,000 u past your best with a quarter of a tank and no pad in sight.

## Working defaults

Built first, each marked `// OPEN:` where it is a judgement, and changed by play.

1. **The world's rules are Planet Golf's.** Real gravity, bodies on rails, planets that do not spin, the same units and the same 1/120 s step.
2. **The galaxy is generated from a seed.** The plane is a grid of sectors. What is in a sector is a formula of the seed and the sector's place. The same seed is the same galaxy on every device.
3. **One galaxy for everyone.** The game ships one seed, so distances compare and a place can be talked about. A private seed is a setting for later.
4. **You fly the lander: turn and throttle.** The engine pushes the way the lander points. Turning costs no fuel.
5. **A landing is a judgement, not a rigid-body simulation.** When a foot meets the ground the simulation reads the speed into the ground, the speed along it, the tilt and the spin. Inside the limits the lander is down. Outside them it is a wreck. The settle and the wreck are drawn only.
6. **You may land anywhere solid.** Only pads refuel, and only a pad banks distance.
7. **One tank, refilled on a pad.** Fuel is the tether. Every hop is a judgement of whether the tank reaches the next pad with enough left to land.
8. **A wreck costs the hop, not the journey.** After a wreck the lander is back on the last pad it landed on, with a full tank. The galaxy remembers how far you have been. Respawn is also a button, for a lander out of fuel.
9. **There is no boundary.** Space goes on. A lander with an empty tank between systems is stranded and is offered the respawn.
10. **The preview is honest.** A dotted line from the real step function shows where the lander goes if the engine is let go now, with the speed it would arrive at.
11. **A scanner shows the way.** Markers point to the nearest pads with their distance and a guess of the fuel a hop costs, and a map fills in as you go.
12. **Distance is the difficulty.** Near home: small light planets close together. Further out: heavier planets, longer gaps, moving moons, air, lava, suns, black holes.
13. **No upgrades.** Every lander is the same lander, so every distance means the same thing.
14. **Landers never touch one another**, so playing together (later) needs nothing shared but a seed and a clock.
15. **Phone and computer are both first class.**

## Rules

| Situation | Result |
|---|---|
| A new game | The lander is landed on the home pad with a full tank |
| Landed on a pad | The tank is filled. The pad becomes the checkpoint. If it is further from home than any pad before, its distance is the new best |
| Landed on open ground | Nothing is banked and nothing refuels. Take off again |
| Crash, water, lava, star, black hole | Wrecked. After 1.5 s the lander is back on the checkpoint pad, landed, full tank |
| Tank empty in a closed orbit, or 30 s in the air with an empty tank, or landed with an empty tank off a pad | Stranded. The respawn button is offered |
| Respawn pressed | The same as a wreck, at once |
| The game is closed and opened again | The lander is on its checkpoint pad. The best distance and what has been found are kept |

Distance is measured in a straight line from the home pad's planet to the pad's planet, in world units, and shown in a friendlier unit the HUD chooses.

## Player-facing systems

- **The lander.** About 15 u tall and 16 u across the feet, beside Planet Golf's 5 u ball. A heading, an engine with a throttle, a tank.
- **Pads.** Flat, marked, lit. Every pad refuels and is a checkpoint.
- **Surfaces.** Rock, dust, ice, rubber, water and lava, each with its own landing limits.
- **Bodies.** Planet, sun, black hole and anchor, as in Planet Golf.
- **Atmosphere.** A shell that drags the lander: a free brake on the way down, a cost on the way up.
- **Wormholes.** Paired gates. Out in the galaxy a pair can be a long road: in here, out many sectors away.
- **The scanner and the map.** Where the pads are, how far, and where you have been.
- **Discoveries.** Every body has a generated name. The first landing on one is a find, and the finds are kept.
- **Flight readout.** Height, speed into the ground and along it, tilt, fuel, and the flight state with the nearest body's name.

## Playing together (later)

An expedition room: friends share a seed and a clock, lift off from home together and fly for a set time. The furthest banked distance when the clock stops wins. Everyone sees the others as ghosts. `06-multiplayer.md` has the design, written for races and still sound: the finish line becomes a deadline.

After that, cheaply: marks in the shared galaxy, such as a friend's furthest pad on your map.

## Out of scope for now

Accounts, public matchmaking, chat, typed names, purchases, ads, upgrades, lander to lander contact, rigid-body tumbling, damage, cargo, races and timed hops, a track editor, 3D.

## Open questions

Settled as the build reaches them, by play. None blocks a step.

- **Scale.** Planet Golf's planets pull hard for a lander. Step 1 starts with gravity turned down to about 0.3 times and finds the real numbers by flying.
- **How the lander turns.** Straight rate control (the default) or thrusters with momentum.
- **The touch control.** Turn buttons with a throttle, or a stick that says where to point and how hard to burn. Both are built behind one interface and one is kept.
- **Whether the camera turns** so the nearest planet is always down. The default is fixed.
- **What a wreck costs.** The default is the hop. If that is too soft, a wreck can cost more, or a mode can give one lander and no second chance on a daily seed.
- **Whether every direction is as hard.** The default is difficulty by distance alone, with regions that differ in character.
- **Whether the ramp ever levels off**, or the galaxy gets harder for ever.
- **Empty space.** Systems are kept close enough that a hop is 20 to 60 s. A fast-forward while coasting is the fallback if the gaps still drag.
- **Hard landings.** A middle band between landed and wrecked, and whether a perfect landing earns anything.
- **Coming home.** Whether anything ever rewards the trip back.
- **The server** for playing together, and on whose account.
- **The name.** Galaxy Lander is the working title.

## Success criteria

- A first-time player lands on a second pad within a few attempts and understands why each wreck was a wreck.
- Ten minutes in, the next system is still worth flying to.
- Every pad has a pad further out that a tank can reach.
- The same seed gives the same galaxy on every device.
- 60 fps on a mid-range phone from the last four years.
