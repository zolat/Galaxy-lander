/**
 * The canonical text of a system file (lifted from Planet Golf's level writer).
 *
 * One document has exactly one text: fixed key order, fixed layout, shortest number form. So a
 * file that is loaded and saved again does not change by a byte, a diff of a system shows only
 * what was edited, and `systemHash` can stand for a system's content. The game's files, the test
 * fixtures and any editor all write through here.
 *
 * The writer walks by position in the format, not by looking at values: it knows the key under
 * `system` called `pads` holds a list of pads, and so on down. Only keys that are present are
 * written. A default is never added and an authored default is never dropped.
 */
import { hashString } from './rng';
import { KEY_ORDER } from './schema';
import type { KeyOrderName, SystemDoc } from './schema';

/**
 * What sits under a key when it is not a string or a number: one object of a known type, or a
 * list whose members are all objects of one type or all primitives.
 */
type Slot = { readonly object: KeyOrderName } | { readonly list: KeyOrderName | 'primitive' };

/** For each object type, its keys that hold an object or a list. Every other key holds a primitive. */
const NESTED: Readonly<Record<KeyOrderName, Readonly<Partial<Record<string, Slot>>>>> = {
  system: {
    bodies: { list: 'body' },
    pads: { list: 'pad' },
    wormholes: { list: 'wormhole' },
  },
  body: { atmo: { object: 'atmo' }, terrain: { object: 'terrain' } },
  terrain: { zones: { list: 'zone' }, features: { list: 'feature' } },
  zone: {},
  feature: {},
  atmo: {},
  pad: {},
  wormhole: { a: { object: 'point' }, b: { object: 'point' } },
  point: {},
};

const INDENT = '  ';

function writePrimitive(value: unknown, where: string): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new RangeError(`${where} is ${value}, not a finite number`);
    // String() gives the shortest text that reads back as the same number. It already writes
    // -0 as "0"; the test is here so that does not rest on a detail of number formatting.
    return value === 0 ? '0' : String(value);
  }
  throw new TypeError(`${where} must be a string or a number`);
}

/** One member per line, each indented one level deeper than `indent`, the closer back at `indent`. */
function writeLines(
  open: string,
  members: readonly string[],
  close: string,
  indent: string,
): string {
  const inner = indent + INDENT;
  return `${open}\n${members.map((member) => inner + member).join(',\n')}\n${indent}${close}`;
}

function writeList(
  value: unknown,
  of: KeyOrderName | 'primitive',
  indent: string,
  where: string,
): string {
  if (!Array.isArray(value)) throw new TypeError(`${where} must be a list`);
  if (value.length === 0) return '[]';
  const inner = indent + INDENT;
  const members: string[] = [];
  // By index, not with map: map skips the holes of a sparse list, and a hole must fail like any
  // other missing value.
  for (let index = 0; index < value.length; index++) {
    const item: unknown = value[index];
    const itemWhere = `${where}[${index}]`;
    members.push(
      of === 'primitive'
        ? writePrimitive(item, itemWhere)
        : writeObject(item, of, inner, itemWhere),
    );
  }
  return writeLines('[', members, ']', indent);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function writeObject(value: unknown, type: KeyOrderName, indent: string, where: string): string {
  if (!isRecord(value)) throw new TypeError(`${where} must be an object`);
  const order = KEY_ORDER[type];
  for (const key of Object.keys(value)) {
    // Writing an unknown key in some made-up place would hide a mistake, and dropping it would
    // lose data. Neither is a canonical form.
    if (!order.includes(key)) {
      throw new RangeError(
        `${where} has the key ${JSON.stringify(key)}, which a ${type} does not have`,
      );
    }
  }

  const nested = NESTED[type];
  const inner = indent + INDENT;
  const members: string[] = [];
  let onOneLine = true;
  for (const key of order) {
    // Own keys only, like the check above: a value found on a prototype is not in the document.
    const item = Object.hasOwn(value, key) ? value[key] : undefined;
    if (item === undefined) continue;
    const itemWhere = `${where}.${key}`;
    const slot = nested[key];
    let text: string;
    if (slot === undefined) {
      text = writePrimitive(item, itemWhere);
    } else {
      onOneLine = false;
      text =
        'object' in slot
          ? writeObject(item, slot.object, inner, itemWhere)
          : writeList(item, slot.list, inner, itemWhere);
    }
    members.push(`${JSON.stringify(key)}: ${text}`);
  }

  if (members.length === 0) return '{}';
  // An object of plain values reads best on one line: a zone, a pad, a point, a star.
  if (onOneLine) return `{ ${members.join(', ')} }`;
  return writeLines('{', members, '}', indent);
}

/**
 * The canonical text of a system: LF line endings and one final newline. Throws RangeError for a
 * key the format does not have or a number that is not finite, and TypeError for a value of the
 * wrong kind in its place. It does not check ranges or references; that is `parseSystem` and
 * `validateSystem`.
 */
export function serialiseSystem(doc: SystemDoc): string {
  return `${writeObject(doc, 'system', '', 'system')}\n`;
}

/**
 * Eight lowercase hex digits that identify a system's content. Two documents with the same values
 * have the same hash however their keys were ordered when they were built.
 */
export function systemHash(doc: SystemDoc): string {
  return hashString(serialiseSystem(doc)).toString(16).padStart(8, '0');
}
