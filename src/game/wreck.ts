/**
 * A wreck's pieces (docs/02, Drawn-only aftermath): a few pieces flung from where the lander was
 * lost, falling under the system's gravity for a second or two and coming to rest on the ground.
 * Drawn only: nothing here is ever fed back to the simulation, so its plain Euler steps and its
 * round ground are not the step's and need not be. Its spread is drawn from a seeded stream, so a
 * wreck at the same place looks the same every time.
 */
import type { Feel } from '../core/feel';
import { atan2 } from '../core/maths';
import { createRng, hash32, nextFloat } from '../core/rng';
import { surfaceRadius } from '../core/terrain';
import type { F64, System } from '../core/types';

type WreckFeel = Feel['wreck'];

export interface WreckPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Radians and rad/s. */
  angle: number;
  spin: number;
  /** As a multiple of FEEL.wreck.pieceU. */
  size: number;
  /** Which of the drawn shapes it is, 0 up. */
  shape: number;
  /** Lying on the ground: it moves with the body it lies on and no longer falls. */
  resting: boolean;
  /** The body it rests on, and its offset from that body's centre. */
  body: number;
  offX: number;
  offY: number;
}

export interface WreckModel {
  readonly pieces: readonly WreckPiece[];
  /** Pieces in play: the first `count` of `pieces`. 0 when no wreck is drawn. */
  count: number;
  /** Ticks since the wreck. */
  ticks: number;
  /** Ticks the pieces are drawn for. */
  life: number;
}

/** Shapes the view draws, one per piece in turn. */
export const WRECK_SHAPES = 3;

export function createWreck(cfg: WreckFeel): WreckModel {
  const pieces: WreckPiece[] = [];
  for (let i = 0; i < cfg.pieces; i += 1) {
    pieces.push({
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      angle: 0,
      spin: 0,
      size: 1,
      shape: i % WRECK_SHAPES,
      resting: false,
      body: -1,
      offX: 0,
      offY: 0,
    });
  }
  return { pieces, count: 0, ticks: 0, life: 0 };
}

/** No pieces in play. */
export function clearWreck(w: WreckModel): void {
  w.count = 0;
  w.ticks = 0;
}

/**
 * Flings the pieces from (x, y), each with `cfg.carry` of the velocity (vx, vy) and a seeded push
 * of up to `cfg.flingSpeed` outward. `salt` (the wreck's count) varies the spread from one wreck
 * to the next while keeping each repeatable.
 */
export function startWreck(
  w: WreckModel,
  cfg: WreckFeel,
  x: number,
  y: number,
  vx: number,
  vy: number,
  salt: number,
  h: number,
): void {
  const rng = createRng(hash32(cfg.seed, salt));
  w.count = w.pieces.length;
  w.ticks = 0;
  w.life = Math.max(1, Math.round(cfg.seconds / h));
  const n = w.count;
  for (let i = 0; i < n; i += 1) {
    const p = w.pieces[i];
    // Spread round the circle, with a seeded wobble so the pieces do not fly as a star.
    const a = ((i + nextFloat(rng)) / n) * 2 * Math.PI;
    const speed = cfg.flingSpeed * (0.35 + 0.65 * nextFloat(rng));
    p.x = x;
    p.y = y;
    p.vx = vx * cfg.carry + Math.cos(a) * speed;
    p.vy = vy * cfg.carry + Math.sin(a) * speed;
    p.angle = a;
    p.spin = (nextFloat(rng) * 2 - 1) * cfg.spin;
    p.size = cfg.sizeMin + nextFloat(rng) * cfg.sizeSpan;
    p.resting = false;
    p.body = -1;
    p.offX = 0;
    p.offY = 0;
  }
}

/**
 * One tick of `h` seconds: each flying piece falls towards every body by its `mu` (times the
 * dev gravity), and a piece that comes inside a planet's surface is set on it, at rest, as
 * long as it does not bounce clear. The ground is the terrain's radius under the piece, as a
 * round body would have it between vertices: near enough for a piece a couple of units across. Resting pieces ride their body. `bodies` is [x, y, vx, vy] per
 * body at this tick.
 */
export function stepWreck(
  w: WreckModel,
  cfg: WreckFeel,
  system: System,
  bodies: F64,
  gravity: number,
  pieceR: number,
  h: number,
): void {
  if (w.count === 0) return;
  w.ticks += 1;
  if (w.ticks >= w.life) {
    clearWreck(w);
    return;
  }
  const list = system.bodies;
  for (let i = 0; i < w.count; i += 1) {
    const p = w.pieces[i];
    if (p.resting) {
      p.x = bodies[4 * p.body] + p.offX;
      p.y = bodies[4 * p.body + 1] + p.offY;
      continue;
    }
    let ax = 0;
    let ay = 0;
    for (let b = 0; b < list.length; b += 1) {
      const mu = list[b].mu * gravity;
      if (mu === 0) continue;
      const dx = bodies[4 * b] - p.x;
      const dy = bodies[4 * b + 1] - p.y;
      const d2 = dx * dx + dy * dy + list[b].soft2;
      const inv = mu / (d2 * Math.sqrt(d2));
      ax += dx * inv;
      ay += dy * inv;
    }
    p.vx += ax * h;
    p.vy += ay * h;
    p.x += p.vx * h;
    p.y += p.vy * h;
    p.angle += p.spin * h;
    for (const b of system.planets) {
      const body = list[b];
      const k = 4 * b;
      const dx = p.x - bodies[k];
      const dy = p.y - bodies[k + 1];
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d === 0 || d >= body.maxR + pieceR * p.size) continue;
      const ground = body.terrain === null ? body.R : surfaceRadius(body.terrain, atan2(dy, dx));
      const floor = ground + pieceR * p.size;
      if (d >= floor) continue;
      const nx = dx / d;
      const ny = dy / d;
      // On the surface, then the speed into it turned round and cut by the bounce.
      p.x = bodies[k] + nx * floor;
      p.y = bodies[k + 1] + ny * floor;
      const rvx = p.vx - bodies[k + 2];
      const rvy = p.vy - bodies[k + 3];
      const into = rvx * nx + rvy * ny;
      if (into < 0) {
        const out = -into * cfg.bounce;
        if (out * h < pieceR * 0.05) {
          p.resting = true;
          p.body = b;
          p.offX = p.x - bodies[k];
          p.offY = p.y - bodies[k + 1];
          p.vx = bodies[k + 2];
          p.vy = bodies[k + 3];
          p.spin = 0;
        } else {
          const tx = rvx - into * nx;
          const ty = rvy - into * ny;
          p.vx = bodies[k + 2] + tx * cfg.bounce + nx * out;
          p.vy = bodies[k + 3] + ty * cfg.bounce + ny * out;
          p.spin *= cfg.bounce;
        }
      }
      break;
    }
  }
}

/** 1 while the pieces show in full, falling to 0 over the last `fadeFrac` of their life. */
export function wreckAlpha(w: WreckModel, cfg: WreckFeel): number {
  if (w.count === 0) return 0;
  const left = 1 - w.ticks / w.life;
  return cfg.fadeFrac > 0 ? Math.min(1, Math.max(0, left / cfg.fadeFrac)) : 1;
}
