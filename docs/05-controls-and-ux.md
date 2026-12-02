# Galaxy Lander: Controls and UX

Status: the plan after the pivot (2 December 2026). Every number is a first guess for `src/core/feel.ts`, tuned by play. Each part names the step that builds it.

## Flying

Whatever the device, a controller produces one thing each tick: a turn from -8 to 8 and a throttle from 0 to 8 (`03-physics-spec.md`, The input). The controls are how a hand makes that number.

### On a computer (step 1)

| Keys | Does |
|---|---|
| Left arrow, A | Turn anticlockwise while held |
| Right arrow, D | Turn clockwise while held |
| Up arrow, W, Space | Full throttle while held |
| Shift with a throttle key | Half throttle, for a gentle descent |
| R | Respawn at the checkpoint, the last pad landed on |
| M | The map (step 4) |
| Esc | The menu (step 4) |
| Backquote | The Tuning panel |
| Mouse over the play area, left button | The nose points at the cursor; the button is full throttle (the point scheme's mouse form, `pointMouse`). A held turn key wins the turn |

Keys are read by physical position (`KeyboardEvent.code`). A gamepad, if it comes cheaply: the left stick turns, the right trigger is the throttle in eighths.

### By touch

Every touch scheme is built behind one controller interface (`game/input/controller.ts`), its input combined with the keys' (a held turn key wins the turn, the throttle is the larger of the two), and switchable from the Tuning panel's Touch setting. The owner keeps one by playing them, as Planet Golf built four shot controls and kept one.

**Point (built, the default; the owner's proposal of 2 December 2026: "point towards finger, and pressing a second finger engages thrust").** `game/input/point.ts`.

- The first finger down on the play area is the aim finger. While it is down the nose turns towards it: the target heading is the direction from the lander, where the camera draws it this tick, to the finger. The engine pushes along the heading, so a burn carries the lander towards the finger.
- The turn is the core's turn input: full rate when far off, then the smallest of full rate, an ease (half the error a tick) and the speed from which the spin can still stop in the error left, rounded to eighths; inside a dead band of 1 degree the turn is 0. It settles without overshoot from any heading at `dev.turn` 0.25 to 4 (tested against the core's own step).
- Within `FEEL.touch.pointDeadPx` (48 px, about a fingertip) of the lander on screen the target holds its last value.
- Any further finger down while an aim finger is down fires: full throttle while one is down. Lifting it stops the burn.
- Lifting the aim finger holds the heading. A fire finger still down keeps firing along it, and the next finger to land becomes the aim finger. A single finger alone never fires. A blur, a hidden page or a cancel lets go of everything.
- With a mouse (`pointMouse`, a switch on the Tuning panel, on by default) the nose follows the cursor while it is over the play area, and the left button fires.
- Drawn feedback (`render/overlayView.ts`): a faint line from the lander towards the finger, a ring at the finger, and a tick outside the lander on the target heading's side. While firing the ring fills and the line turns amber.
- On touch only respawn and Tuning are buttons (top right). The readouts sit at the top, under the status chip.
- `// OPEN:` no half throttle by touch (on or off; the second finger's place could set the throttle later). Two fingers are no longer free for a pinch zoom. The dead zone's size (48 px, about a fingertip). The ease's gain. Whether the aim is measured from the lander or from the screen's centre: from the lander, the camera's own movement moves the target under a finger that is still.

**Buttons (built in step 1 as a stopgap).** The off-hand thumb has two turn buttons side by side at the bottom left; the other has a large throttle button and a half throttle button beside it at the bottom right; respawn and Tuning sit at the top right (`ui/components/TouchKeys.tsx`, `game/input/touchKeys.ts`). A button is the keys it stands for: a press pushes their key downs through the input adapter, and a release, a cancel or a finger sliding off pushes the ups. Each button holds its own pointer, so a turn and the throttle work at once. With these buttons the readouts move to the top and the camera keeps a larger bottom reserve. `// OPEN:` a stopgap; it stays as the second scheme to judge against point.

**Stick (to come in step 2).** One thumb anywhere on the play area: the direction from where it landed to where it is now is where the lander should point, and how far it is dragged is the throttle. The controller turns the lander towards that direction at the turn rate, with a proportional ease near the target so it does not hunt. It needs one thumb, it works the same on the underside of a planet, and it hides the turn rate from the player.

On-screen controls show when the primary pointer is coarse, or once a touch is seen, and the key hint names the scheme's gesture.

Either way: touch sizes are config per kind of input, a left-handed setting mirrors the layout, and a second finger on the play area that is not on a control is a pinch (zoom and pan), as in Planet Golf.

## What the screen tells you

A lander game is played off its readouts, so they are the centre of the HUD and are drawn at the lander as well as in the corner.

- **The descent panel** (step 1): height above the ground under the lander, speed into it (SINK), speed along it (DRIFT), tilt against the ground below. Each but the height turns mint inside its limit for the surface below and coral outside it, with its limit and OK or OVER beside it, so the colour is never alone. It shows in flight when the lander is within `FEEL.hud.descentHeight` (first guess 250 u) of ground, and keeps its place on screen while hidden. Speeds under 10 show one decimal.
- **Fuel** (step 1): a bar in the HUD, labelled FUEL, FUEL LOW or FUEL EMPTY. The flame's length is the throttle. `// OPEN:` the arc round the hull the plan had was dropped in step 1: round the hull disc it read as an eye. A gauge drawn on the lander can come back with the art.
- **The status chip** (step 1): LANDED with the surface, or SUBORBITAL, IN ORBIT, ESCAPING with the name of the body the flight state is read against (the dominant body), or STRANDED (step 2). No chip while wrecked: the toast says what happened.
- **The toast** (step 1): LANDED or PERFECT LANDING in mint for two and a half seconds, or a wreck's reason in coral until the respawn, with the measure and its limit: TOO FAST, SIDEWAYS, TILTED, SPINNING, TOO STEEP, HULL STRUCK THE GROUND, or the hazard (splashdown, lava, a star, a black hole).
- **The key hint** (step 1): one line at the bottom from load until the first lift-off or wreck.
- **The HUD's layout** (step 1): the chip at the top left, the toast a quarter of the way down, the hint, the descent panel and the fuel bar at the bottom. The camera fits the screen less a reserve at the top and the bottom (`FEEL.hud`). A screen shorter than 520 px (a phone on its side) has the compact HUD: the bottom in one row and smaller reserves.
- **The coast line** (step 1, plain; step 2, with the readout): a dotted line of the real simulation from the lander to the first ground it meets with the engine off. Where it ends on a body that moves, a ghost ring marks the body where it will be then.
- **The arrival readout** at the line's end (step 2): the speed into the ground, coloured mint when it is a landing by every measure, amber when one measure is within 25% of its limit, coral when it is a wreck, with the word for the first limit broken (TOO FAST, SIDEWAYS, TILTED, SPINNING, STEEP).
- **Distance** (step 2): top of the screen. The best banked distance, and beside it the lander's distance from home now, lit when it is past the best. The game works in world units and the HUD shows a friendlier unit.
- **The scanner** (step 3): edge markers to the nearest pads, each with its distance and a fuel pip (enough, tight, not enough, by the generator's estimate from where the lander is). The checkpoint's marker is drawn differently, so the way back is always known. A marker for home.
- **The map** (step 4): every sector seen, bodies and pads found, the checkpoint, the furthest pad, home, and rings of distance.

All text is DOM from `ui/strings.ts`. The canvas draws shapes only.

### The Tuning panel (step 1)

Backquote opens and closes it; Escape closes it while focus is inside. Letting go of a slider dragged by a pointer gives focus back to the game, so the arrow keys fly the lander; a slider reached by Tab keeps focus and its arrows. The touch scheme (Point or Buttons) and the mouse's point switch, one slider each for the dev multipliers gravity, thrust, turn rate, fuel, the landing limits and the coast line's length, one for the camera's zoom, and Reset. A Tuning button at the top right opens it on a touch screen. It never pauses the world. In step 1 the values live in memory only.

## A hop from the player's side

1. **On the pad.** The tank is full. The scanner shows what is in range. The world keeps moving.
2. **Lift-off and flight.** The unbanked distance runs up as you leave your best behind.
3. **The approach.** The coast line finds the ground, the arrival readout says what it would do to you, the camera closes in.
4. **A landing on a pad.** A tick, the tank refills over half a second (drawn; the simulation fills it at once), and if it is a new best the distance banks with a toast: `+2,140 u. BEST 18,300 u`.
5. **A wreck.** The pieces fly (drawn only), the reason shows as a toast (TOO FAST: 41 INTO THE GROUND, LIMIT 28), and after 1.5 s the lander is back on its checkpoint pad. The camera eases there.

## Camera

Planet Golf's pure camera model (`game/camera.ts`), lifted: build a box of what matters, fit it to the screen less the safe areas and the HUD, ease towards it.

| State | Box includes |
|---|---|
| On a pad | The pad's planet with margin |
| Flying high | The lander with margin, the near part of the coast line, the nearest body if close |
| Descending | The lander and the ground the coast line ends on, tightening as height falls, down to a close view for the last 40 u: the classic lander zoom |
| Deep space (step 3) | The lander and a wide margin, so a system coming up is seen in time |
| Wrecked | Holds (`FEEL.camera.wreckHoldSeconds`), then eases to the checkpoint pad's planet |

- Step 1 as built: landed, the planet with 30 u of margin; flying, the lander with 140 u, the coast line's points within 260 u, and the nearest planet while under 250 u of it; descending, from 150 u while closing on the ground, a box round the lander of 140 u narrowing to 55 u at 40 u and the ground under it. The descent view has hysteresis (it starts closing faster than 3 u/s and ends opening faster than 8 u/s or above 190 u), so a lift-off opens the view and a hover does not pump it. Every number is in `FEEL.camera`.
- The lander is always kept 48 px inside the free area, whatever the zoom. A respawn moves the camera at once.
- Zoom eases in log space. Through a wormhole the camera moves with the lander at once.
- Wheel zoom in step 1 (a multiplier on the fitted zoom, also on the Tuning panel). Pinch and pan as in Planet Golf from step 2.
- `// OPEN:` a turning camera that keeps the nearest body down (`feel.camera.followUp`, off, a switch on the Tuning panel). It suits the buttons scheme and fights the stick scheme, so it is judged with them.

## Menus and screens (step 4)

Planet Golf's sheet framework, lifted: title, menu, settings, how to play, confirm, and the Tuning panel in dev builds. The map is a full screen of its own. Playing together (step 6) adds a room screen with a four-letter code made of large letter keys, a lobby and results.

Every sheet works by keyboard and by touch, with Planet Golf's focus rules.

## Feedback

- Trail behind the lander, broken at a wormhole.
- Toasts for a wreck's reason, a refuel, a banked distance, a find.
- Particles (step 8): exhaust, dust kicked up by the flame near the ground in the surface's colour, splash, wreck pieces. Small screen shake on a hard landing and a wreck.
- Haptics (step 7): a steady light buzz with the throttle, a tap on touchdown scaled by speed, a heavy one on a wreck, a success pattern on a new best.
- Sound (step 8): engine by throttle, touchdown, wreck, refuel, a new best, a find.

## Look

Planet Golf's single dark theme and palette: deep plum space, warm chalk ink, coral for primary actions and danger, amber for fuel, mint for good states. Planets as cutaway cross-sections with a surface band in the terrain's colour. Pads are a bright flat band with end lights, and the checkpoint's lights are steady while the others pulse. The lander is drawn in code as a placeholder until step 8: a faceted chalk cabin with a small window off to one side, on a foil descent stage, an engine bell beneath it, and two splayed legs (a strut and a brace each) on dish-shaped foot pads (`render/landerShape.ts`, numbers in `RENDER.lander`). Every solid part lies inside one of the core's three collision discs and only the thin struts cross between them; the pads' undersides touch the bottom of the foot discs, so what looks like touching is touching. The flame is amber with a pale core and a faint glow, as long as the throttle (24 u at full), and its flicker is a hash of the tick, so a screenshot repeats. A wreck's pieces are drawn only (`game/wreck.ts`) and fall under the system's gravity for 1.6 s. A star field in layers gives a sense of speed in the gaps between systems.

## Accessibility and comfort

- Respect reduced motion: no screen shake, no toast transitions, a gentler landing zoom.
- Never rely on colour alone: every coloured readout also changes its word or its mark.
- Minimum touch target 44 px. Left-handed layout.
- A throttle that can be held with one key or one thumb. No control needs two fingers of one hand.
- `// OPEN:` an easier setting (wider landing limits or a larger tank), with its distances kept apart.
