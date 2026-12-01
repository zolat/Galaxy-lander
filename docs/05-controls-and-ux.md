# Galaxy Lander: Controls and UX

Status: a plan (1 December 2026). Every number is a first guess for `src/core/feel.ts`, to be tuned by play at M2.

## Flying

Whatever the device, a controller produces one thing each tick: a turn from -8 to 8 and a throttle from 0 to 8 (`03-physics-spec.md`, The input). The controls are how a hand makes that number.

### On a computer

| Keys | Does |
|---|---|
| Left arrow, A | Turn anticlockwise while held |
| Right arrow, D | Turn clockwise while held |
| Up arrow, W, Space | Full throttle while held |
| Shift with a throttle key | Half throttle, for a gentle descent |
| R | Restart the attempt (single player). Respawn at the checkpoint (multiplayer) |
| Backspace | Respawn at the checkpoint, the last refuelling pad landed on |
| M | Map mode |
| Esc | The menu |

Keys are read by physical position (`KeyboardEvent.code`). A gamepad, if it comes cheaply at M2: the left stick turns by its sideways tilt, the right trigger is the throttle in eighths.

### By touch: two schemes to judge

M2 builds both behind one controller interface, switchable from the Tuning panel, and the owner keeps one by playing them, as Planet Golf built four shot controls and kept one.

**Buttons.** The off-hand thumb has two turn buttons side by side. The other thumb has one large throttle area: touching it burns, and sliding the thumb up and down it sets the throttle in eighths, full at the top. It is the arcade machine's layout and it matches the keys exactly.

**Stick.** One thumb anywhere on the play area: the direction from where it landed to where it is now is where the lander should point, and how far it is dragged is the throttle. The controller turns the lander towards that direction at the turn rate, with a proportional ease near the target so it does not hunt. It needs one thumb, it works the same on the underside of a planet, and it hides the turn rate from the player.

Either way: touch sizes are config per kind of input, a left-handed setting mirrors the layout, and a second finger on the play area that is not on a control is a pinch (zoom and pan), as in Planet Golf.

`// OPEN:` which scheme ships; whether the keyboard gets a stick-like mode with the mouse.

## What the screen tells you

A lander game is played off its readouts, so they are the centre of the HUD and are drawn at the lander as well as in the corner.

- **The coast line.** A dotted line of the real simulation from the lander to the first ground it meets with the engine off. Where it ends on a body that moves, a ghost ring marks the body where it will be then.
- **The arrival readout** at the line's end: the speed into the ground, coloured mint when it is a landing by every measure, amber when one measure is within 25% of its limit, coral when it is a crash, with the word for the first limit broken (TOO FAST, SIDEWAYS, TILTED, SPINNING, STEEP).
- **At the lander:** a short velocity arrow relative to the dominant body, a fuel arc round the hull, and the flame, whose length is the throttle.
- **The descent panel** (bottom, by the throttle hand): height above the ground under the lander, speed into it, speed along it, tilt against the ground below. Each turns mint inside its limit for the surface below. It shows when the lander is within `feel.hud.descentHeight` (first guess 250 u) of ground.
- **The status chip:** LANDED with the surface and the pad's name, or SUBORBITAL, IN ORBIT, ESCAPING with the dominant body, or STRANDED.
- **The race bar** (top): the clock (`1:23.456`, from ticks), the route as pips with the next one lit, and in single player the gap to the ghost at the last route item. In multiplayer the place (`2 OF 4`).
- **Markers.** An edge marker to the next route item when it is off screen, with its distance. Smaller edge markers for rivals.

All text is DOM from `ui/strings.ts`. The canvas draws shapes only.

## A race from the player's side

1. **Countdown.** Three beats, 0.6 s each in single player. In a room, one second of GET READY while the start reaches everyone, then three beats of 1 s (`net.countdownMs`, 4,000 in all). The world is already moving. The lander sits on its pad. Throttle held on GO fires at once.
2. **Flight.** As above.
3. **A wreck.** The pieces fly (drawn only), the reason shows as a toast (TOO FAST: 41 INTO THE GROUND, LIMIT 28), and after 1.5 s the lander is back on its checkpoint pad. The camera eases there, and the route's pips show what has to be flown again.
4. **A pad on the route.** A tick mark, the split time, the tank refills over half a second (drawn; the simulation fills it at once).
5. **The finish.** The time, the medal, the gap to the best, and three buttons: RETRY (R), NEXT, and WATCH (the run replayed with the ghost). In a room: the results table as racers come in.

A restart in single player is under half a second from key to countdown: no sheet, no confirm, no load.

## Camera

Planet Golf's pure camera model (`game/camera.ts`), lifted: build a box of what matters, fit it to the screen less the safe areas and the HUD, ease towards it.

| State | Box includes |
|---|---|
| On a pad | The pad's planet with margin, and the next route item if it is near enough to keep the lander readable |
| Flying high | The lander with margin, the near part of the coast line, the dominant body if close |
| Descending | The lander and the ground the coast line ends on, tightening as height falls, down to a close view for the last 40 u: the classic lander zoom |
| Wrecked | Holds, then eases to the respawn pad |
| Finished | The pad's planet and the lander |
| Map mode | The whole track's swept extent, every racer, the route numbered |

- The camera follows the player's own lander only. Rivals never move it.
- Zoom eases in log space. Through a wormhole the camera moves with the lander at once.
- Pinch, wheel and pan as in Planet Golf.
- `// OPEN:` a turning camera that keeps the dominant body down (`feel.camera.followUp`, off, a switch on the Tuning panel). It suits the buttons scheme and fights the stick scheme, so it is judged with them.

## Ghosts and rivals

- A ghost (a recorded run) and a rival (a live racer) are drawn the same way: the lander's outline in the racer's colour at 45% strength, a thinner flame, a short trail, and no readouts. A rival carries its call sign in small type when it is near.
- They are drawn under the player's lander and never hide it. Within 30 u of the player's lander they fade further.
- In single player the ghost is your best run. A setting turns it off.
- Rivals are drawn a little in the past, 150 ms or more by the connection (`06-multiplayer.md`). Nothing on screen says so, and nothing in the race depends on it. A rival that goes through a wormhole or respawns jumps, as the player's own lander does.

## Menus and screens

Planet Golf's sheets, lifted: title, track result, series summary, menu, track list, settings, how to play, confirm, and the Tuning panel in dev builds. Added:

- **Play with friends:** CREATE A ROOM or JOIN, with a four-letter code entry made of large letter keys (no system keyboard).
- **The lobby:** the code in large type with a share button, the racers with their call signs and colours, the track the host picked, READY. The host has PICK TRACK and START.
- **Results:** places, times, gaps, medals earned, REMATCH and BACK TO LOBBY.

Every sheet works by keyboard and by touch, with Planet Golf's focus rules.

## Feedback

- Trail behind the lander, broken at a wormhole.
- Toasts for a wreck's reason, a route item's split, a refuel, the finish.
- Particles (M7): exhaust, dust kicked up by the flame near the ground in the surface's colour, splash, wreck pieces, confetti at the finish. Small screen shake on a hard landing and a wreck.
- Haptics (native, M6): a steady light buzz with the throttle, a tap on touchdown scaled by speed, a heavy one on a wreck, a success pattern at the finish.
- Sound (M7): engine by throttle, touchdown, wreck, ring, refuel, countdown beats, finish.

## Look

Planet Golf's single dark theme and palette: deep plum space, warm chalk ink, coral for primary actions and danger, amber for fuel, mint for good states. Planets as cutaway cross-sections with a surface band in the terrain's colour. Pads are a bright flat band with end lights that pulse on the next route pad. Rings are a thin double circle, lit when next. The lander is drawn in code as a placeholder (a hull, two legs, a bell) until M7.

## Accessibility and comfort

- Respect reduced motion: no screen shake, no toast transitions, a gentler landing zoom.
- Never rely on colour alone: every coloured readout also changes its word or its mark.
- Minimum touch target 44 px. Left-handed layout.
- A throttle that can be held with one key or one thumb. No control needs two fingers of one hand.
- `// OPEN:` an easier setting (wider landing limits or a larger tank) for single player. Its times would be kept apart.
