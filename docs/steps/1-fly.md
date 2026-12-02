# Step 1: Fly

Closed 2 December 2026. The thinnest thing that is a lander game: one planet, a lander flown by keyboard, a landing that is judged.

## How to play it

```
npm ci
npm run dev
```

Open the address Vite prints, in a desktop browser. There are no touch controls yet (step 2).

| Keys | Does |
|---|---|
| Left and right arrows, or A and D | Turn |
| Up arrow, W or Space | Full throttle |
| Shift with a throttle key | Half throttle |
| R | Back to the last pad landed on |
| Backquote | The Tuning panel |
| Mouse wheel | Zoom |

You start on the home pad on Pip. The second pad is about 100 degrees round the planet to the right.

## What was built

- **The scaffold**, lifted from Planet Golf: the toolchain, the layer rules held by lint and tests, the three end-to-end targets, CI.
- **The world core**, lifted and changed: maths, rails, the terrain build, the system format with pads, the contact query for a disc of any radius, the validator with pad and thrust rules.
- **The lander core**, new: the lander as three discs (a hull and two feet), the step function, the landing rule measured against the ground under both feet, lift-off, rubber, the journey (checkpoint and respawn), the coast prediction, the descent readout, the strand watch.
- **The game**: the session, the key controller behind an interface touch can sit behind, a camera that follows and closes in on a descent, the lander and its flame, drawn-only wreck pieces, a trail, the dotted coast line, the HUD (descent panel, fuel bar, status chip, toasts with a wreck's reason and its numbers) and the Tuning panel.
- **The home system**: Pip from Planet Golf's first hole, with gravity at 0.3 times, the home pad where the tee was and a second pad where the hole was.

## Gates at the close

- `npm run check`: lint, format, typecheck, 48 test files and 2,767 tests, the build and the bundle check.
- `npm run e2e`: 18 passed on the dev target and on the e2e target, 6 on the build target. They include a scripted flight that lifts off and lands on the second pad, a scripted wreck that shows its reason and respawns, the real keys, and the Tuning panel.
- `npm run systems`: the home system and both fixtures, clean.
- The safety tests: about 34,000 landers thrown at the ground at every heading and spin with no tunnelling, and a fuzz of 480 random two-minute flights with no NaN, no stuck flight and no failsafe recovery.
- The main session read the step function and the landing rule against `docs/03-physics-spec.md` and found no fault.

## What was found

- **A landing can be done with the first-guess numbers.** A simple test pilot hops between the two pads in about 10 s on about half a tank.
- **Hovering is dear.** Pip pulls at about 62 u/s^2 at the pad against 150 of thrust, so a hover is about 41% throttle and a full tank is about 12 s of it. A person who hovers to line up may run dry.
- **The speed limit is tight.** The pad's 28 u/s into the ground is a free fall from only about 6 u.
- **The first-guess shape did not read as a lander.** A 6 u hull on feet 6 u below the centre drew as a ball with two pebbles. It is now a 5 u hull on feet 9 u below the centre: 17 u tall, 7 u clear under the hull. Nothing in the physics broke. Off a pad, tilt is a touch harder to hold, because longer legs put the feet further to one side when the lander leans.
- **The lander is small when landed.** On the pad the camera frames all of Pip, so the lander is about 30 px tall on a desktop and smaller on a phone.

## For the owner to try

The point of this step is scale. With the Tuning panel open (backquote):

1. **Is the world calm enough?** Try gravity at 0.5 and at 1.5.
2. **Is the engine right?** Try thrust at 0.7 and at 1.5. Does a hover feel like control or like panic?
3. **Is the tank right for a hop?** Try fuel at 0.5 and at 2.
4. **Does the turn feel right?** It is straight rate control: hold to turn, let go and it stops. Try the turn multiplier.
5. **Are the landing limits fair?** Try limits at 0.5 and at 2. Does each wreck's reason make sense?
6. **Is the lander the right size on screen**, on the pad and coming down?
7. **Does the coast line help** you judge where you will come down?

## Open items this step touched

All are marked `// OPEN:` in code.

- Scale: gravity at 0.3 times, thrust, the tank, the lander's size.
- The turn: rate control, not momentum.
- Every landing limit, with no band between landed and wrecked, and no sliding on ice.
- The lander's shape and its look. The fuel arc round the hull was dropped (it read as an eye) and fuel shows on the HUD bar alone.
- Speeds are judged at the lander's centre, not at the foot that touches.
- Off a pad, the HUD's tilt reads against the local vertical and the landing rule judges against the ground under the feet, so the readout shows about 0.7 degrees less than the judgement on Pip. The simple fix is to make the readout match.
- The heading snaps to the ground's normal on landing.
- The camera's numbers, and the landed view on a tall phone.
- A moon counts as its parent's distance from home.

## Departures from the plan

- The lander's shape (above).
- `queryTerrain` reads the disc's radius from its record, not from an argument, so no float crosses a call on the hot path.
- The descent view starts only while the lander is closing on the ground, so a lift-off and a hover do not pump the zoom.
- R respawns at once from any state.
- A slider on the Tuning panel gives up focus when the pointer lets go, so the arrow keys go back to the lander.
- Not built, because nothing in step 1 needed them: the drawn-only settle of a good landing, and labels that follow the lander.

## Next: step 2, Hop

A moon and a second planet in the home system, fuel as the tether, the arrival readout on the coast line, distance on the HUD, and touch controls in two schemes to choose between. Its first job is whatever the owner says after flying this.
