# Galaxy Lander: Game Design

Status: a plan (1 December 2026). Nothing is built. Items under "Proposed decisions" are the plan's recommendations and become decisions when the owner agrees them.

## Goal

A lunar lander game where the ground is a handful of small planets and the difficulty is orbital mechanics. You turn the lander, fire the engine, and set it down softly on a pad. Gravity from every body bends the flight, moons move, air slows you, black holes fling you. It should be readable in ten seconds, tense in the last two seconds of every landing, and funny when it goes wrong.

The first mode is a race: from the start pad, through the route, to a landing on the finish pad. The time is the score. A race is played alone against the clock and a ghost, or live against other players in the same world.

## What comes from Planet Golf

The world. Small planets drawn as cutaway cross-sections, real inverse-square gravity from every body at once, bodies on fixed rails, terrain with surfaces, atmospheres, suns, black holes, wormholes, the dark plum look, the honest dotted preview line, the status readout (SUBORBITAL, IN ORBIT, ESCAPING). The first tracks are flown over Planet Golf's own planets: Pip, Brine, Home and Pebble, Goliath and Crumb.

What changes is the thing you control. A golf ball is hit once and nudged. A lander is flown all the way: it has a heading, an engine that pushes the way it points, and one tank for the whole leg.

## Scope

In scope for v1:

- A lander flown by turn and throttle, on a phone by touch and on a computer by keyboard (and a gamepad if it comes cheaply)
- Race mode, single player: a series of about nine tracks that teach in order, best time per track, bronze, silver and gold medal times, instant restart, a ghost of your best run
- Race mode, multiplayer: a private room of 2 to 4 players joined by a short code, everyone flies the same track at once, rivals are drawn as ghosts, first to land on the finish pad wins
- iOS and Android via Capacitor, portrait and landscape, and desktop browsers as an equal way to play
- Local best times, ghosts and settings
- A dev-only track editor (after multiplayer)

Out of scope for v1: accounts, public matchmaking, public leaderboards, chat, free-text names, in-app purchases, ads, user-made tracks, lander to lander contact, rigid-body tumbling, damage and repair, cargo and missions, 3D.

## Proposed decisions

Each is the plan's recommendation with its reason. The first eight shape the architecture, so they want the owner's word before M1.

1. **The world is Planet Golf's.** Real gravity from every body, bodies on rails, planets that do not spin, the same units and the same 1/120 s step. Rails make the world a formula of time alone, which is what makes previews exact, ghosts cheap and multiplayer simple.
2. **You fly the lander: turn and throttle.** The engine pushes the way the lander points. There is no sideways thruster. Turning costs no fuel.
3. **A landing is a judgement, not a rigid-body simulation.** When the feet meet the ground the simulation reads the speed into the ground, the speed along it, the tilt and the spin. Inside the limits the lander is down and stays. Outside them it is a crash. The settle of a good landing and the wreck of a bad one are drawn only, as Planet Golf draws the ball falling into the cup. Reason: exact, deterministic and cheap to prove correct, and the tension of a lander game is in the approach.
4. **You may land anywhere solid.** A soft touchdown on open ground is a landing and you can take off again. Only pads count for the route and only pads refuel.
5. **Landers never touch one another.** In multiplayer every racer flies alone in the same world and sees the others as ghosts. No ramming, no blocking, nothing to sync but a picture. This is hard rule 5.
6. **A race's clock is the world's tick.** The world is at tick 0 at GO for every racer, so a moving moon is in the same place for everyone and for every attempt. Times are whole ticks (1/120 s). A restart puts the world back to the start.
7. **The world does not pause.** It runs through the countdown (from a negative tick) and while a lander sits on a pad. A menu over a single-player race pauses it. Nothing pauses a multiplayer race.
8. **One tank per leg, refilled on a pad.** Fuel is spent by throttle. Landing on a pad that refuels fills the tank. An empty tank leaves you coasting, which may still be survivable.
9. **A crash costs time, not the race.** After a crash, a hazard or leaving the boundary, the lander is put back on its checkpoint after a short delay, and the clock keeps running. The checkpoint is the last refuelling pad it landed on: the lander returns there with a full tank and with the route as it stood at that landing, so anything flown since is flown again. Respawn is also a button, for a racer out of fuel.
10. **The preview is honest.** A dotted line from the real step function shows where the lander goes if the engine is let go now, and stops at the first ground it meets. The speed it would arrive with is shown, coloured by whether that is a landing or a crash.
11. **A run is a record.** Every run is kept as its track, its physics hash and its inputs tick by tick. That record is the ghost, the regression test, the bug report and later the proof behind a leaderboard time.
12. **Multiplayer v1 is private rooms.** A short code, no accounts, generated call signs in place of typed names, no chat. Strangers are never matched. Reason: no moderation, no personal data, small server.
13. **Phone and computer are both first class**, as in Planet Golf: the same game, tracks and saves, with controls and layout designed for each.

## Race rules

| Situation | Result |
|---|---|
| GO | Tick 0. Every lander is landed on the start pad with a full tank. Throttle held through the countdown fires on tick 0 |
| A ring is entered | It counts if it is the next item of the route. Entering one out of order does nothing |
| Landed on a route pad | It counts if it is the next item of the route. If the pad refuels, the tank is filled and the pad becomes the checkpoint |
| Landed on a pad that is not on the route | A pit stop: if the pad refuels, the tank is filled and it becomes the checkpoint |
| Landed on open ground | Nothing counts. Take off again |
| Landed on the finish pad with the route complete | Finished. The time is the tick of the touchdown |
| Crash, water, lava, star, black hole | Wrecked. After 1.5 s the lander is back on the checkpoint pad, landed, full tank, with the route as it was at that checkpoint. The clock keeps running |
| Crossed the track boundary | Lost in space. The same as a crash |
| Tank empty and a closed orbit, or 30 s in the air with an empty tank, or landed with an empty tank where nothing refuels | Stranded. The respawn button is offered. A lander in the air keeps flying behind it |
| Respawn pressed | The same as a crash, at once |
| Restart pressed (single player only) | A new attempt: the world back to the countdown, the clock to zero |

Single player: the best time per track is kept with its run record. Medals are times in the track file. A finished run that beats the best becomes the ghost. Every track is open (progression is an open question).

Multiplayer: the room's host picks the track. All racers start together on the same pad, drawn overlapping. The first to finish wins, places follow by finish tick, and equal ticks share a place. The race ends when everyone has finished or left, or 30 s after the first finisher, or at the track's time cap, whichever comes first, and anyone still flying is placed by route progress as DID NOT FINISH. A racer who reloads the page or whose app is closed is out of that race and back for the next (`06-multiplayer.md`). After the results the room goes back to its lobby for a rematch or another track.

## Player-facing systems

- **The lander.** About 14 u tall and 16 u across the feet, beside Planet Golf's 5 u ball and 15 u golfer. It has a heading, an engine with a throttle and a tank.
- **Pads.** Flat, marked, painted into the terrain by the track compiler as Planet Golf paints its tee and green. Start, finish, route pads and optional pit pads.
- **Rings.** Circles in space to fly through, fixed or riding a body. They shape the line: round the far side of a moon, through the gap by a black hole.
- **Surfaces.** Rock, dust, ice, rubber, water and lava, each with its own landing limits. Dust forgives a hard arrival. Ice forgives no sideways speed. Rubber throws the lander back up. Water and lava are a loss.
- **Bodies.** Planet, sun, black hole and anchor, as in Planet Golf.
- **Atmosphere.** A shell that drags the lander. Aerobraking saves fuel on the way down and costs speed on the way up.
- **Wormholes.** Paired gates. The lander leaves the partner with the same velocity and heading.
- **Ghosts.** Your best run, or a live rival, drawn faint and never in the way.
- **Flight readout.** Height above the nearest ground, speed into it and along it, tilt, fuel, and the flight state with the dominant body's name.

## The first series teaches in order

Working titles, flown over Planet Golf's planets with their gravity turned down for a lander (`03-physics-spec.md`, Scale). The list is a starting point for M3's track work, not a contract.

| # | Name | New idea |
|---|---|---|
| 1 | Hop | Lift off Pip, hop over the hill, land on a pad in sight |
| 2 | Far Side | Fly round Brine low over the ocean to a pad on the other side: gravity turns as you go |
| 3 | Moonshot | Home to Pebble: leave one body, arrive at another, kill your speed before the ground |
| 4 | Heavyweight | Goliath pulls hard: the tank is the problem, and there is a pit pad on the way |
| 5 | Launch Window | The finish pad is on a moon that orbits: match its motion |
| 6 | Splashdown | Thick air over an ocean planet: brake on the air, land on an island |
| 7 | Ring Road | Rings round the far side of a moon: the fastest line is a slingshot |
| 8 | Double Trouble | A binary pair, a pad on each, lava beside the finish |
| 9 | Event Horizon | Round the black hole or through the wormhole: the short way is the risky one |

## Open questions (do not decide silently)

For the owner. Each has a simplest version that the build makes and marks `// OPEN:`.

- **Scale.** Planet Golf's planets pull hard: a fall from 100 u takes under a second. The plan turns gravity down in track data (about 0.3 times) and tunes thrust, lander size and zoom by play at M2. This is the largest feel risk and it is settled by playing, not on paper.
- **How the lander turns.** Straight rate control (hold to turn at a fixed rate, let go and it stops), which is the plan, or thrusters with momentum that must be cancelled.
- **The touch control.** M2 builds two behind one interface to judge by play: turn buttons with a throttle, and a stick that says which way to point and how hard to burn. One is kept, as Planet Golf kept one shot control.
- **Whether the camera turns.** Fixed, as in Planet Golf, so a landing on the underside of a planet is flown upside down on screen, or turned so the nearest planet is always down. The plan is fixed, with a switch on the Tuning panel to try the other.
- **An attitude assist.** Whether a lander with no turn input holds its angle to space (the plan) or to the local vertical, which keeps it upright as it rounds a planet.
- **What a crash costs.** The plan is lost time, and the route back to the last refuelling pad. Alternatives are a fixed time penalty or, in single player, an attempt that ends.
- **Medal ghosts.** Whether each track ships with a recorded run for each medal to race against. The plan is your own best only, since a shipped ghost has to be flown again by a person whenever the physics is retuned.
- **Hard landings.** Whether there is a middle band between landed and crashed (a bounce, or a landing that costs a second), and whether a perfect landing earns anything.
- **Tumbling.** Whether a later version gives the lander real rigid-body contact so it can tip, bounce and roll. It is out of v1 by proposed decision 3.
- **Room size.** 4 racers to start. The design does not care up to about 8.
- **Names in a room.** Generated call signs and a colour (the plan), or typed names.
- **The server.** Where the room server runs and on whose account (`06-multiplayer.md`). The plan recommends Cloudflare Durable Objects and keeps the choice cheap to change.
- **Progression.** Whether tracks unlock by medal. The plan is everything open.
- **Laps.** Whether a route can repeat for a circuit race. Not in the v1 format.
- **More modes.** Fuel economy, precision landing, cargo, tag, co-op. None is planned. The format and the room protocol leave room for a mode field.
- **Public leaderboards and shared ghosts.** After v1. They need replay checking on the server and a rule for slowed-down play (`06-multiplayer.md`).
- **The name.** Galaxy Lander is the repo's name and the working title.

## Success criteria

- The simulation passes its own suite: physics properties, fuzz, regression goldens, and the same bits on Chromium, WebKit, Firefox and Node.
- The autopilot finishes every track, and a person on a phone does too.
- A first-time player lands on track 1's pad within a few attempts and understands why each crash was a crash.
- A restart takes under half a second.
- Four players in different places race in a room with 200 ms of latency and nobody's own lander feels it.
- 60 fps on a mid-range phone from the last four years with the preview line and three rivals on screen.
