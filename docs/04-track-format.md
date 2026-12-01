# Galaxy Lander: Track Format

Status: a plan (1 December 2026). The format M1 builds. It is Planet Golf's level format (`space-golf/docs/04-level-format.md`) with the golf fields replaced by a route.

## Summary

A track is one JSON file: bodies, terrain, a start pad, a route of rings and pads ending on the finish pad, optional pit pads, optional wormholes, medal times and a boundary. The format is defined by the zod schema in `src/core/schema.ts`, written by the canonical serialiser in `src/core/serialise.ts` and checked by the validator in `src/core/validate.ts`.

## Files

| Path | What it is |
|---|---|
| `src/tracks/series/<nn>-<id>.json` | One series each: `{ "schema": 1, "id", "name", "tracks": [ids] }`, in playing order. Planet Golf's course file by another name |
| `src/tracks/<nn>-<id>.json` | A track of a series |
| `src/tracks/<id>.json` | A track in no series: a concept, played at `?track=<id>` |
| `src/tracks/attract.json` | The title-screen backdrop |
| `tests/fixtures/tracks/fx-*.json` | Frozen fixtures the physics goldens are recorded on |

Files are kept in canonical form: `serialiseTrack(parseTrack(text).doc)` gives the same bytes back. A track's hash is a hash of those bytes, and it is what a room checks so every racer flies the same track.

## Track fields

| Field | Required | Description |
|---|---|---|
| `schema` | yes | 1 |
| `id` | yes | Slug. Best times are keyed by it, so never rename it |
| `name` | yes | Display name, 1 to 40 characters |
| `mode` | no | `race`. The only value in v1. It is here so a later mode is not a format change |
| `hint` | no | Shown on the start pad before the first lift-off, up to 200 characters |
| `fuel` | no | Tank multiplier, above 0 and up to 5. Default 1 |
| `bounds` | yes | `{ x, y, r }`. Leaving this circle is `lost` |
| `bodies` | yes | 1 to 16 bodies. Exactly Planet Golf's body fields: `id`, `kind`, `name`, `R`, `g`, `x` and `y` or `parent`, `orbitR`, `period` and `phase`, `look`, `atmo`, `terrain` |
| `start` | yes | `{ body, at }`: a planet's id and compass degrees. The start pad. It always refuels |
| `route` | yes | 1 to 16 items in order (below). The last must be a pad: the finish |
| `pads` | no | Up to 8 pit pads, `{ body, at, refuel }`, which are not on the route. `refuel` is optional and defaults to true |
| `wormholes` | no | Up to 4 pairs, as Planet Golf |
| `medals` | yes | `{ bronze, silver, gold }` in seconds, in whole thousandths, with gold under silver under bronze. A time earns a medal when its ticks are at most `round(seconds * 120)` |

### Route items

| Item | Fields | Meaning |
|---|---|---|
| A pad | `{ "kind": "pad", "body", "at", "refuel" }` | Land here. `refuel` is optional and defaults to true. A pad that refuels is a checkpoint: a wrecked lander returns to the last one it landed on |
| A fixed ring | `{ "kind": "ring", "x", "y", "r" }` | Fly through this circle. `r` from 20 to 200 u |
| A ring that rides a body | `{ "kind": "ring", "body", "at", "alt", "r" }` | The circle's centre is `alt` u above the body's nominal radius at compass `at`, and moves with the body |

The route's items are numbered in order from 1. Everything else about a body, its terrain (`seed`, `amp`, `base`, `zones`, `features`) and an atmosphere is Planet Golf's.

### Terrain zones

Zone types are `rock`, `dust`, `ice`, `rubber`, `water` and `lava`. `pad` cannot be authored: the compiler paints a pad zone either side of the start, of every route pad and of every pit pad, over whatever is under it, and levels it. The default `base` is `rock`.

## Compile

`compileTrack` applies the defaults, puts bodies parents first, builds each planet's terrain, places every pad (the surface point at its angle, its run of segments, its index) and every ring, flattens the wormholes to gates, works out the view box and stamps the result with the config hash and the track's hash. The result is deep-frozen.

## Canonical form

As Planet Golf: keys in a fixed order per object, only keys present are written, numbers as `String(n)`, an object of plain values on one line, LF and one final newline.

- track: `schema, id, name, mode, hint, fuel, bounds, bodies, start, route, pads, wormholes, medals`
- route pad: `kind, body, at, refuel`; fixed ring: `kind, x, y, r`; riding ring: `kind, body, at, alt, r`; pit pad: `body, at, refuel`; medals: `bronze, silver, gold`; series: `schema, id, name, tracks`

## Validation

Three severities, as Planet Golf: an error stops the track loading, a warning fails CI for a track of any series, an info is a note.

Lifted: `schema`, `schema-too-new`, `placement`, `zone-empty`, the reference errors, `bodies-overlap`, `body-out-of-bounds`, `gate-in-body`, `gate-out-of-bounds`, `gates-overlap`, `terrain-too-deep`, `terrain-kink`, `strong-surface-gravity`, `rail-speed`, `zone-hidden`, `zone-narrow`, `steep-terrain`, `gate-exit-blocked`, and the series checks. Where one of them clears the ball's radius (a gate from a body, a body from the bounds) it clears the lander's reach instead.

Changed or new:

| Code | Severity | Fires when |
|---|---|---|
| `pad-not-planet` | error | A pad names a body that is not a planet |
| `pads-overlap` | error | Two pads on one body with less than a pad's width plus 10 u of arc between them |
| `pad-too-wide` | error | A pad's flat spans more than 60 degrees of its body |
| `finish-not-pad` | error | The route's last item is a ring |
| `ring-in-body` | error | A body's highest ground comes inside a ring's disc so far that the hull cannot pass through what is left, at any time |
| `ring-out-of-bounds` | error | A ring's disc reaches outside `bounds` |
| `gravity-outward` | error | Net gravity at a pad points outward at a sampled instant (Planet Golf's rule, on every pad) |
| `weak-thrust` | error | Full thrust is under `validate.minThrustToWeight` (first guess 1.25) times the net gravity at a pad at its worst sampled instant, so a lander could not leave it |
| `speed-bound` | error | Planet Golf's rule, with the speed a full tank can add, held against the sub-moves, a gate and a star's kill radius. A ring needs no such rule: its test is the tick's whole line of travel |
| `medals-order` | error | Gold is not under silver, or silver not under bronze |
| `rail-accel` | warning | A pad's body accelerates along its rail by more than `validate.padRailAccel`, so a landed lander would be thrown about on lift-off |
| `pad-cuts-hazard` | warning | A pad paints over authored water or lava |
| `autopilot-unfinished` | warning | The autopilot does not finish within the bronze time times 3 (a probe) |
| `gold-unreachable` | warning | Gold is under the fastest time the autopilot's search found by more than `validate.goldMargin`, so nobody has shown it can be done (a probe). A recorded run that beats gold, kept as `tests/fixtures/runs/<track id>.gold.json` and replayed by `npm test`, clears it |
| `thin-fuel` | info | The autopilot finished with under a tenth of a tank on some leg |

Probes fly landers and run from a worker or a command line, never on the game's main thread.

## Starting tracks from Planet Golf's holes

`tools/convert-golf-levels.ts` reads a Planet Golf level file and writes a track: bodies, terrain, atmosphere, wormholes and bounds as they are, `g` scaled (first guess 0.3), golf surfaces mapped (`fairway`, `rough` and `rock` to `rock`, `sand` to `dust`), `tee` to `start`, `hole` to a one-item route, and placeholder medals. The result is a start for hand work, not a finished track: the nine holes were laid out for one hit and a nudge, and a race wants rings, pit pads and a line worth choosing.

## Conventions that trip people up

Planet Golf's list holds (+y is down, compass angles in data, arcs scale with `R`, planets do not rotate, `g` is surface gravity not mass). Added:

- A pad on a moving moon is moving. Arriving means matching the moon's velocity, not stopping.
- A ring that rides a body sweeps with it. The preview line shows a moving target as a ghost ring where it will be.
- Hover costs fuel at `g` per second. A track's fuel budget is mostly time spent fighting gravity, not distance.
- Medal times are measured from GO, and GO is world tick 0, so a medal on a track with a moving finish is a time for one fixed sky.
