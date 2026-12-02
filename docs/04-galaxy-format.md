# Galaxy Lander: Systems, Sectors and the Generator

Status: the plan after the pivot (2 December 2026). The system format is built in step 1. Sectors and the generator are built in step 3 and this document is made true then.

## Summary

The galaxy is a grid of sectors. A sector holds a few systems. A system is a small set of bodies with pads, in the same shape whether a person wrote it or the generator did, so one compiler, one terrain build and one validator serve both.

| Thing | What it is | Where it comes from |
|---|---|---|
| A system | Bodies, terrain, pads, perhaps wormholes | A file under `src/systems/` (a set piece) or the generator |
| A sector | A square of the plane and the systems in it | A formula of the galaxy's seed and the sector's grid place |
| The galaxy | The seed and the generator's rules | `core/config.ts` (the rules, hashed) and the save (the seed) |

## The system format

Planet Golf's level format (`space-golf/docs/04-level-format.md`) with the golf fields gone. Defined by the zod schema in `src/core/schema.ts`, written by the canonical serialiser, checked by the validator.

| Field | Required | Description |
|---|---|---|
| `schema` | yes | 1 |
| `id` | yes | Slug. Finds are keyed by sector and body, so a set piece's id is for people |
| `name` | yes | Display name, 1 to 40 characters |
| `bodies` | yes | 1 to 8 bodies. Exactly Planet Golf's body fields: `id`, `kind`, `name`, `R`, `g`, `x` and `y` or `parent`, `orbitR`, `period` and `phase`, `look`, `atmo`, `terrain`. Positions are relative to the system's own centre |
| `pads` | yes | 1 to 8 pads, `{ body, at }`: a planet's id and compass degrees. Every pad refuels |
| `wormholes` | no | Up to 2 pairs inside the system, as Planet Golf |
| `radius` | yes | The system's whole extent from its centre: every body's swept path, its gravity's range and its gates fit inside. The validator checks it, and the generator packs systems by it |

Zone types are `rock`, `dust`, `ice`, `rubber`, `water` and `lava`. `pad` cannot be authored: the compiler paints and levels a pad zone at every pad. The default base is `rock`. Canonical form is Planet Golf's (fixed key order, only keys present, LF, one final newline).

`src/systems/home.json` is the home system: Pip, with the home pad as its first pad and a second pad to hop to. Step 1 flies it alone.

## Sectors

- The plane is cut into squares of `galaxy.sector` u a side (first guess 6,000). Sector `(i, j)` covers `x` from `i * sector` to `(i + 1) * sector` and the same in `y`. Home's system sits in the middle of sector `(0, 0)`.
- `sectorSeed(seed, i, j)` is an integer hash. Everything in a sector is drawn from a mulberry32 stream started from it, in a fixed order, so a sector does not depend on which sectors were made before it.
- A system lies wholly inside its sector: its `radius` fits with a margin. So which bodies can matter to a lander changes only when it crosses a sector line.
- **The active set** is every body of the 3 by 3 sectors round the lander's sector. Gravity's range (`03-physics-spec.md`) is never longer than a sector, so nothing outside the active set can pull. The set is rebuilt on a sector crossing, outside the step.
- A body's identity is `(i, j, system index, body index)`. A pad's is the same with a pad index. Finds and the checkpoint are saved by these.
- Compiled sectors are cached, a bounded number, oldest out first.

## The generator (`core/generate.ts`)

`generateSector(seed, i, j, rules)` returns the sector's systems as system documents. It is pure and it is deterministic to the bit, which hard rule 2 exists to keep true across devices.

It works by construction, then checks:

1. **Distance band.** The sector's distance from home picks a band of the ramp: the ranges for planet size and gravity, how many systems and pads, how often moons move, and which hazards may appear.
2. **Set piece or generated.** Sector `(0, 0)` is home. A small share of other sectors place a hand-made system from `src/systems/`, by the band.
3. **Lay out systems.** One to three centres placed in the sector by rejection so their radii do not overlap.
4. **Build each system.** A root body, moons on rails within the limits the contact proof needs, terrain seeds and features, zones, an atmosphere perhaps, pads on dry level ground with enough thrust to leave, and a generated name for each body.
5. **Check.** The validator's static rules run on each system. A system that fails is drawn again from the next number in the sector's stream, up to a limit, after which the sector falls back to one plain safe planet with a pad. Every sector therefore has at least one pad.
6. **Connect outward.** For each pad the estimate of a hop's fuel (lift-off, transfer, landing) must find at least one pad further from home within a tank, looking into the neighbouring sectors. Where none is found the sector gains a pad system on its outward side. `// OPEN:` the estimate, and whether it is good enough without flying the hop.

Names come from seeded syllables of a list kept in one file and checked against the words rule.

### The ramp

First guesses, all in `CONFIG.galaxy`, tuned in step 5:

| Distance from home | What is out there |
|---|---|
| Up to 2 sectors | Small light planets, two or three systems a sector, pads on most bodies, nothing that moves, no hazards but water |
| 2 to 6 | Moons on rails, dust and ice, the first atmospheres, longer gaps |
| 6 to 15 | Heavier planets, lava, binaries, a sun now and then, fewer pads |
| Beyond 15 | Black holes, wormhole roads, thin fuel, pads on moving moons |

## Validation

Lifted from Planet Golf, on every system, hand-made or generated: `schema`, the reference errors (`duplicate-id`, `unknown-parent`, `parent-cycle`, `unknown-body`), `placement`, `zone-empty`, `bodies-overlap`, `gate-in-body`, `gates-overlap`, `terrain-too-deep`, `terrain-kink`, `strong-surface-gravity`, `rail-speed`, `steep-terrain`, `zone-narrow`. Where one of them cleared the ball's radius it clears the lander's reach. `strong-surface-gravity` was tied to the ball's contact in Planet Golf; here one step of the pull at a lander's lowest standing place must stay under `validate.gravityStepMax` (10 u/s, Planet Golf's number, `// OPEN:` until the landing rule says what a lander needs). `zone-narrow` counts dust where Planet Golf counted sand. Planet Golf's `zone-hidden`, `auto-zone-cuts-hazard` (now the error `pad-on-liquid`), `rubber-trap` and its golf rules are not lifted.

New:

| Code | Severity | Fires when |
|---|---|---|
| `pad-not-planet` | error | A pad names a body that is not a planet |
| `pads-overlap` | error | Two pads on one body whose middles are less than a pad's width plus `validate.padGap` (10 u) of arc apart, measured at the nominal radius |
| `pad-too-wide` | error | A pad's flat spans more than 60 degrees of its body |
| `pad-on-liquid` | error | A pad paints over authored water or lava |
| `gravity-outward` | error | Net gravity at the centre of a lander standing on a pad (the feet's depth above the flat) points outward at a sampled instant |
| `weak-thrust` | error | Full thrust is under `validate.minThrustToWeight` (first guess 1.25) times the net gravity at a pad at its worst sampled instant |
| `radius-exceeded` | error | A body's swept path, with a lander's reach on its highest ground, or a gate, reaches outside the system's `radius`. Gravity's range joins it in step 3 |
| `speed-bound` | error | The speed a full tank can add (`lander.thrust * lander.fuel`), on top of a fall into every well down to the hull's radius off the lowest ground (or a star's kill radius) and twice the fastest rail, would outrun the sub-moves, a gate or a star's kill radius |
| `rail-accel` | warning | A pad's body accelerates along its rail by more than `validate.padRailAccel` (first guess 20 u/s^2). Reported at the pad |

A hand-made system must be clean. The generator treats any error as "draw again".

## How the generator is proved

Nobody can look at an endless galaxy, so:

- **`tests/core/generate.test.ts`:** the same seed and place give the same bytes; a sector does not depend on its neighbours having been made; thousands of sectors across every band pass the validator; every sector has a pad; every pad has an outward pad within the estimate.
- **`npm run galaxy`:** generates a region headless and prints what is in it by band (bodies, pads, hazards, redraws, fallbacks), and with `--sheet <file>` writes a contact sheet, an SVG of the sectors drawn small, so a person can judge whether they look like places worth flying to.
- **The autopilot's sample** (step 5): it flies a sample of hops at each band and reports how many it lands, which tests the fuel estimate against real flights.

## Conventions that trip people up

Planet Golf's list holds (+y is down, compass angles in data, arcs scale with `R`, planets do not rotate, `g` is surface gravity not mass). Added:

- A system's coordinates are its own. The sector adds its centre.
- A pad on a moving moon is moving. Arriving means matching the moon's velocity, not stopping.
- Hover costs fuel at `g` per second. A hop's cost is mostly time spent fighting gravity at each end, not the distance between.
- Changing a rule of the generator changes the galaxy for everyone: every saved checkpoint and find points into the old one. `CONFIG.galaxy` is hashed, and the save keeps the hash it was made under.
