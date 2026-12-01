# Galaxy Lander: Multiplayer

Status: a plan (1 December 2026). Built in M4 on foundations laid from M1. The first and only mode is a race.

## The idea in one paragraph

Every racer flies their own lander on their own device, in a world that is the same for everyone because it is a formula of the tick. Landers never touch, so no racer's flight depends on another's. The server does not simulate anything during a race: it runs the room, says when GO is, passes each racer's position to the others so they can be drawn as ghosts, and collects finish times. A racer's time is their own count of ticks from GO to touchdown, so latency cannot cost anyone a place.

This is a time trial run by several people at once in sight of each other, and that is the right first multiplayer for this game: it is fair at any ping, it needs a server small enough to cost almost nothing, and it cannot desync because there is nothing shared to fall out of step.

## Scope of v1

- Private rooms of 2 to 4, made by one player and joined by a four-letter code (or a link, `?room=ABCD`, on the web).
- No accounts. A racer is a generated call sign (KESTREL 7) and a colour, chosen by the room so no two match. No typed text is ever shown to another player.
- The host picks a track from the series. Everyone marks READY. The host starts.
- One race, results, then back to the lobby for a rematch or another track.
- A dropped racer can take their seat back within the race.

Not in v1: public matchmaking, strangers, chat or emotes, spectators, points across a set of races, voice, friends lists, cross-room leaderboards.

## Rooms

`src/net/room.ts` is a pure state machine: `roomStep(room, event, nowMs)` returns the new room and the messages to send. An event is a message from a seat, a seat's socket opening or closing, or a timer the room asked for. It never touches a socket or a clock.

| State | Enters when | Leaves when |
|---|---|---|
| `lobby` | The room is made. After results | The host starts with at least 2 racers, all ready |
| `countdown` | Start. The room fixes `goAt`, a server time `net.countdownMs` (first guess 4,000) ahead, and tells everyone | `goAt` passes |
| `racing` | `goAt` | Every seated racer has finished or dropped for good, or `net.finishGraceMs` (30,000) after the first finish, or the track's bronze time times 4 |
| `results` | The race ends. Places are fixed and sent | The host goes back to the lobby, or `net.resultsMs` (60,000) |

- **Seats.** Up to `net.roomSize` (4). A seat has a random token kept in the device's save. A socket that closes leaves the seat held for `net.seatHoldMs` (20,000) in the lobby and for the whole race once racing, and the same token takes it back.
- **The host** is the seat that made the room. If the host's seat is released, the longest-held seat becomes host.
- **Joining a race under way** puts the newcomer in the lobby view with the race shown as in progress. They race the next one.
- **An empty room** is deleted after `net.roomIdleMs` (120,000). A code is four letters from an alphabet with no vowels and no look-alikes, so codes spell nothing.

## What every racer must share

A room refuses a seat whose build cannot race fairly with the others. At `hello` the client sends, and the room compares:

- the protocol version
- the config hash (the physics)
- when a track is picked, the track's hash

A mismatch is answered with `update-needed` and the player is told to update the game. Two builds with the same physics and the same track bytes fly the same world to the bit.

## The shared clock

- The client estimates the server's clock by a few `ping` and `pong` exchanges and keeps the offset from the exchange with the shortest round trip (`net/clockSync.ts`).
- The room sends `goAt` in server time. Each client turns it into its own time. The world's tick at local time `t` is `floor((t - goAtLocal) * 120 / 1000)`: negative through the countdown, 0 at GO.
- An error of 20 ms in the offset means a client's GO is 20 ms early or late in real time. That changes when rivals appear to move, by 20 ms. It does not change anyone's time, because a time is a count of ticks.

## Fairness

A time is the racer's own tick count, so the one way to gain is to make ticks pass slower than real time. The rules that close that:

- **In a room the tick follows the shared clock.** `game/clock.ts` in room mode runs as many ticks each frame as it takes to reach the tick the clock says it is. A slow frame is caught up, not stretched. Single player keeps Planet Golf's rule (at most 8 ticks a frame, backlog dropped), where a slow device simply plays in slow motion.
- **A client more than `net.maxBehindMs` (5,000) behind is out** of that race: DID NOT FINISH. That covers a phone put in a pocket. A page that is hidden for a second or two comes back, catches up with no input for the gap, and carries on.
- **The server checks a finish against its own clock.** A finish at tick `n` must arrive no earlier than `goAt + n / 120 s` less a small allowance, and no later than that plus `net.finishLateMs` (3,000). Outside that it is refused.
- **The finish carries the run record.** v1 keeps it and does nothing more. A later version replays it on the server with the same core and refuses a time the record does not earn.

What v1 does not defend against: a modified client that sends a false record. Rooms are private and among friends, so v1 trusts them, and says so. Anything public (a leaderboard, matchmaking) must have the replay check first, and that is the reason hard rule 2 exists from M1.

## Drawing rivals

Each client sends a snapshot of its own lander about 12 times a second (`net.snapshotHz`), and at once on an event (lift-off, landed, wrecked, respawned, a route item, finished).

A snapshot: `tick`, position, velocity, heading, throttle, fuel as a share, status, route progress, and when landed the body's index and the offset on it, so a rival on a moving moon is drawn riding it exactly.

`net/snapshots.ts` keeps a short buffer per rival and gives the renderer a state for the display tick, which is the local tick less `net.displayDelay` (first guess 18 ticks, 150 ms):

- Between two snapshots: a cubic through both positions with both velocities, heading turned the short way.
- Past the newest snapshot: carried forward along its velocity for at most `net.extrapolateMs` (250), then held and faded, so a rival with a bad connection dims and does not fly off.
- Landed snapshots are placed from the body and the offset at the display tick.

The player's own lander is never delayed, predicted or corrected. Nothing a rival sends can move it.

## The protocol

JSON text frames, one message each, a `t` field naming the kind. `net/protocol.ts` holds the types, `net/codec.ts` parses with the same strictness as the track schema: an unknown kind or a wrong shape is dropped and counted, never trusted. Sizes and rates are capped per seat.

| From | Message | Carries |
|---|---|---|
| Client | `hello` | protocol version, config hash, seat token if any |
| Client | `create`, `join` | nothing, or the room code |
| Client | `ready` | true or false |
| Client | `pick` (host) | track id, track hash |
| Client | `start` (host) | |
| Client | `snap` | a snapshot |
| Client | `finish` | finish tick, the run record |
| Client | `ping` | the client's time |
| Client | `leave` | |
| Server | `welcome` | seat, seat token, call sign, colour |
| Server | `room` | the whole room as the lobby shows it: code, state, seats, host, track, who is ready. Sent on every change |
| Server | `go` | `goAt` in server time |
| Server | `snaps` | the other seats' newest snapshots, batched about 12 times a second |
| Server | `results` | places, finish ticks, who did not finish |
| Server | `pong` | the client's time echoed, the server's time |
| Server | `error` | a code: `no-room`, `room-full`, `update-needed`, `track-mismatch`, `not-host`, `bad-message` |

The client side (`net/client.ts`) is a pure state machine too: `offline`, `connecting`, `lobby`, `countdown`, `racing`, `results`, `reconnecting`. On a dropped socket during a race it keeps flying (the flight is local), reconnects with its seat token with backoff, and sends its finish when it can, inside the room's limits.

## The server

Two thin adapters over `net/room.ts`:

| Adapter | For | What it is |
|---|---|---|
| `server/node.ts` | Development, tests, a self-hosted server | A Node process with the `ws` package: a map of rooms, one timer wheel, the wall clock |
| `server/worker.ts` | Production | A Cloudflare Worker that routes a code to a Durable Object, one object per room, with the room's sockets and alarms |

The recommendation is Cloudflare Durable Objects: a room is exactly one small stateful object with a few sockets, they run near the players, they sleep when idle, and the pure core runs there unchanged for the later replay check. The cost at this game's scale is small. The alternatives were a Node server on a small host (simple, one region, always on), a managed realtime service (no server code, but the room rules would move into the clients) and peer to peer over WebRTC (no relay cost, but connection trouble on phone networks and a signalling server anyway).

`// OPEN:` the host is the owner's choice and needs the owner's account. Because the logic is in `net/room.ts`, changing the host is a new adapter of about a hundred lines.

The server stores nothing after a room is deleted: no logs of who raced, no addresses, no records. The web build's content security policy names the server in `connect-src`.

## Foundations laid before M4

So that multiplayer adds to the game and rewrites none of it:

| From | What |
|---|---|
| M1 | Deterministic maths. The route and the finish in the core. Run records and `replayRun`. `step` takes any lander against a shared body buffer. Negative ticks |
| M2 | The run recorder on every run. The session's countdown state. The clock as a module with a mode |
| M3 | The racers list with ghosts drawn through it. The race bar, markers and results built for a list of racers, not one |

## How it is tested

- **Codec:** every message round-trips; every malformed message is dropped.
- **Room:** every transition; a host leaving in each state; a seat dropped and retaken; a race that ends by everyone finishing, by the grace time and by the cap; ties; a finish refused as too early or too late; a full room; a build mismatch.
- **Sync:** an in-memory network with set latency (0 to 400 ms), jitter, loss, repeats and reordering between a room and four clients whose landers are flown by the autopilot. Held: every client's world tick is within the clock error of the others; a rival's drawn position is within a bound of its true position at the display tick; a rival is never drawn further ahead than the extrapolation limit; the results match the finish ticks whatever the network did.
- **Fairness:** a client that runs slow is caught up; one that stalls past the limit is out; a late or early finish is refused.
- **Server adapters:** `tests/server/node.test.ts` starts the Node server on a free port and runs a race over real sockets.
- **End to end:** `room.spec.ts` opens two and three pages, makes and joins a room by its code, races with scripted inputs through the test hook, drops and reconnects one page mid-race, and checks every page shows the same results.
- **Soak:** many rooms and races in one process, with no growth in memory.

## Open questions

- Room size (4 to start).
- Whether late joiners may watch the race under way.
- Whether a racer who has finished may watch the others, and from whose camera.
- Whether a room plays a set of races for points.
- Emotes: a small fixed set would add life with no moderation.
- Whether the autopilot fills empty seats.
- Public play: leaderboards with ghosts to download, then matchmaking. Both need the server's replay check, storage for records, and a rule for single-player times set in slow motion (a replay proves the physics, not that the run was flown in real time).
