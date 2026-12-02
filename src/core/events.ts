/**
 * The step's event buffer. The simulation reports impacts and warps by filling records that were
 * allocated once, so a step allocates nothing however much happens in it. Whoever runs the step
 * owns the buffer: one step's events are `items[0 .. count - 1]`, and they must be read before
 * the next step, which starts from an empty buffer.
 */
import { CONFIG } from './config';
import { EventKind, Surface } from './types';
import type { EventBuffer, EventKindId, SimEvent } from './types';

/**
 * A buffer with room for `capacity` events in one step, every record allocated up front.
 * Throws RangeError unless the capacity is a whole number of 0 or more.
 */
export function createEvents(capacity: number = CONFIG.events.capacity): EventBuffer {
  if (!Number.isInteger(capacity) || capacity < 0) {
    throw new RangeError('event capacity must be a whole number of 0 or more');
  }
  const items: SimEvent[] = [];
  for (let i = 0; i < capacity; i++) {
    // Every record is built with the same fields in the same order, so they all share one shape.
    items.push({
      kind: EventKind.impact,
      x: 0,
      y: 0,
      nx: 0,
      ny: 0,
      speed: 0,
      surface: Surface.rock,
      body: -1,
      x2: 0,
      y2: 0,
      gate: -1,
    });
  }
  return { count: 0, dropped: 0, items: Object.freeze(items) };
}

/** Empties the buffer and forgets the drops. The records stay allocated. */
export function clearEvents(buf: EventBuffer): void {
  buf.count = 0;
  buf.dropped = 0;
}

/**
 * Claims the next record for an event of `kind`, or returns null and counts a drop when the
 * buffer is full. Every other field comes back at its neutral value (0, or -1 for `body` and
 * `gate`), so a reused record carries nothing over from an earlier step and the caller writes
 * only the fields of its kind.
 */
export function nextEvent(buf: EventBuffer, kind: EventKindId): SimEvent | null {
  if (buf.count >= buf.items.length) {
    buf.dropped += 1;
    return null;
  }
  const event = buf.items[buf.count];
  buf.count += 1;
  event.kind = kind;
  event.x = 0;
  event.y = 0;
  event.nx = 0;
  event.ny = 0;
  event.speed = 0;
  event.surface = Surface.rock;
  event.body = -1;
  event.x2 = 0;
  event.y2 = 0;
  event.gate = -1;
  return event;
}
