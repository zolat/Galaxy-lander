import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/core/config';
import { clearEvents, createEvents, nextEvent } from '../../src/core/events';
import { EventKind, Surface } from '../../src/core/types';
import type { SimEvent } from '../../src/core/types';

/** A record as `nextEvent` hands it out, before the caller writes anything. */
const blank = (kind: SimEvent['kind']): SimEvent => ({
  kind,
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

describe('core events', () => {
  describe('createEvents', () => {
    it('allocates every record up front, CONFIG.events.capacity of them by default', () => {
      const buf = createEvents();
      expect(CONFIG.events.capacity).toBe(16);
      expect(buf.items).toHaveLength(CONFIG.events.capacity);
      expect(buf.count).toBe(0);
      expect(buf.dropped).toBe(0);
      expect(new Set(buf.items).size).toBe(buf.items.length);
      for (const item of buf.items) expect(item).toEqual(blank(EventKind.impact));
    });

    it('gives every record the same fields in the same order', () => {
      const fields = Object.keys(blank(EventKind.impact));
      for (const item of createEvents(4).items) expect(Object.keys(item)).toEqual(fields);
    });

    it('takes a capacity, including none at all', () => {
      expect(createEvents(3).items).toHaveLength(3);
      expect(createEvents(0).items).toHaveLength(0);
    });

    it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
      'refuses a capacity of %d',
      (capacity) => {
        expect(() => createEvents(capacity)).toThrow(RangeError);
      },
    );

    it('fixes the list of records, so nothing can be pushed onto it', () => {
      const buf = createEvents(2);
      expect(Object.isFrozen(buf.items)).toBe(true);
      // The records themselves stay writable: the step fills them in.
      expect(Object.isFrozen(buf.items[0])).toBe(false);
    });

    it('makes buffers that share nothing', () => {
      const a = createEvents(2);
      const b = createEvents(2);
      nextEvent(a, EventKind.warp);
      expect(b.count).toBe(0);
      expect(a.items[0]).not.toBe(b.items[0]);
    });
  });

  describe('nextEvent', () => {
    it('hands out the records in order and counts them', () => {
      const buf = createEvents(3);
      const kinds = [EventKind.impact, EventKind.warp, EventKind.impact];
      kinds.forEach((kind, index) => {
        const event = nextEvent(buf, kind);
        expect(event).toBe(buf.items[index]);
        expect(event?.kind).toBe(kind);
        expect(buf.count).toBe(index + 1);
      });
      expect(buf.dropped).toBe(0);
    });

    it('returns null once full and counts each drop', () => {
      const buf = createEvents(2);
      const first = nextEvent(buf, EventKind.impact);
      const second = nextEvent(buf, EventKind.warp);
      if (first === null || second === null) throw new Error('the buffer filled early');
      first.speed = 80;
      second.gate = 1;

      for (let drop = 1; drop <= 3; drop++) {
        expect(nextEvent(buf, EventKind.impact)).toBeNull();
        expect(buf.count).toBe(2);
        expect(buf.dropped).toBe(drop);
      }
      // A drop leaves the events already recorded alone.
      expect(first).toEqual({ ...blank(EventKind.impact), speed: 80 });
      expect(second).toEqual({ ...blank(EventKind.warp), gate: 1 });
    });

    it('drops everything when the capacity is 0', () => {
      const buf = createEvents(0);
      expect(nextEvent(buf, EventKind.impact)).toBeNull();
      expect(buf.count).toBe(0);
      expect(buf.dropped).toBe(1);
    });

    it('resets a reused record, so nothing carries over from an earlier step', () => {
      const buf = createEvents(1);
      const impact = nextEvent(buf, EventKind.impact);
      if (impact === null) throw new Error('the buffer has room for one event');
      Object.assign(impact, {
        x: 1.5,
        y: -2.5,
        nx: 0.6,
        ny: -0.8,
        speed: 120.25,
        surface: Surface.rubber,
        body: 3,
        x2: 7.5,
        y2: 8.5,
        gate: 2,
      });

      clearEvents(buf);
      const warp = nextEvent(buf, EventKind.warp);
      expect(warp).toBe(impact);
      expect(warp).toEqual(blank(EventKind.warp));
    });
  });

  describe('clearEvents', () => {
    it('empties the buffer, forgets the drops and keeps the records', () => {
      const buf = createEvents(2);
      const records = [...buf.items];
      nextEvent(buf, EventKind.impact);
      nextEvent(buf, EventKind.impact);
      nextEvent(buf, EventKind.impact);
      expect(buf.count).toBe(2);
      expect(buf.dropped).toBe(1);

      clearEvents(buf);
      expect(buf.count).toBe(0);
      expect(buf.dropped).toBe(0);
      expect(buf.items).toHaveLength(2);
      buf.items.forEach((item, index) => expect(item).toBe(records[index]));

      // And it fills again from the start.
      expect(nextEvent(buf, EventKind.warp)).toBe(records[0]);
      expect(buf.count).toBe(1);
    });
  });
});
