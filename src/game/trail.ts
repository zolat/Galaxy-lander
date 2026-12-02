import type { ScreenPoint } from './types';

/**
 * The lander's trail (lifted from Planet Golf): a ring of world positions with a break flag per
 * sample. A sample whose flag is set starts a new run and is not joined to the one before it.
 */
export interface Trail {
  readonly capacity: number;
  /** x, y pairs, u. */
  readonly xy: Float64Array;
  /** 1 where the sample starts a new run. */
  readonly brk: Uint8Array;
  /** Slot of the next write. */
  head: number;
  count: number;
  /** The next push starts a new run. */
  nextBreak: boolean;
}

export function createTrail(capacity: number): Trail {
  if (!(Number.isInteger(capacity) && capacity >= 1)) {
    throw new RangeError(
      `createTrail: capacity must be a whole number of at least 1, got ${capacity}`,
    );
  }
  return {
    capacity,
    xy: new Float64Array(capacity * 2),
    brk: new Uint8Array(capacity),
    head: 0,
    count: 0,
    nextBreak: false,
  };
}

export function clearTrail(t: Trail): void {
  t.head = 0;
  t.count = 0;
  t.nextBreak = false;
}

/** Overwrites the oldest sample when full. Takes nextBreak as this sample's flag and clears it. */
export function pushTrail(t: Trail, x: number, y: number): void {
  const i = t.head;
  t.xy[i * 2] = x;
  t.xy[i * 2 + 1] = y;
  t.brk[i] = t.nextBreak ? 1 : 0;
  t.nextBreak = false;
  t.head = i + 1 === t.capacity ? 0 : i + 1;
  if (t.count < t.capacity) t.count += 1;
}

export function breakTrail(t: Trail): void {
  t.nextBreak = true;
}

/**
 * Writes sample i (0 is the oldest) into out and returns its break flag. Throws RangeError for an
 * i outside 0 to count - 1: reading a stale slot would draw a point the lander never visited.
 */
export function trailAt(t: Trail, i: number, out: ScreenPoint): boolean {
  if (!(Number.isInteger(i) && i >= 0 && i < t.count)) {
    throw new RangeError(`trailAt: index ${i} is outside the trail's ${t.count} samples`);
  }
  let slot = t.head - t.count + i;
  if (slot < 0) slot += t.capacity;
  out.x = t.xy[slot * 2];
  out.y = t.xy[slot * 2 + 1];
  return t.brk[slot] === 1;
}
