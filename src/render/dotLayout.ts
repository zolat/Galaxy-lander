/**
 * Dots along the coast line (lifted from Planet Golf): one every `spacing` world units of path length, the way
 * the POC drew its dotted preview. Pure: no pixi.js, so Node can load it.
 */

/**
 * Walks the first `count` points of `points` (x, y pairs, world space) and writes a dot every
 * `spacing` u of path length into `out` (x, y pairs), stopping at `maxDots`. Returns the number
 * of dots written.
 *
 * The line is cut into runs at its breaks: a break holding index `b` means point `b` starts a
 * new run and is not joined to point `b - 1` (a wormhole; core's Coast.breaks). Each run
 * puts a dot on its first point and measures its spacing from there, so no dot ever lies on
 * the jump between two gates. A break of 0, or at or past `count`, changes nothing, and the
 * breaks may come in any order.
 *
 * Writes nothing and returns 0 for no points, or a `spacing` that is not finite and positive (a
 * zoom of 0 or NaN upstream), so it can never loop for ever. `count` and `breakCount` are
 * clamped to what their arrays hold. Throws RangeError unless `maxDots` is a whole number >= 0
 * that `out` has room for. Allocates nothing.
 */
export function layoutDots(
  points: Float64Array,
  count: number,
  breaks: Int32Array,
  breakCount: number,
  spacing: number,
  out: Float64Array,
  maxDots: number,
): number {
  if (!(Number.isInteger(maxDots) && maxDots >= 0 && out.length >= 2 * maxDots)) {
    throw new RangeError(
      `maxDots must be a whole number >= 0 that out has room for, got ${String(maxDots)} for ${String(out.length)} slots`,
    );
  }
  const n = Math.min(count, points.length >> 1);
  const nb = Math.min(breakCount, breaks.length);
  if (!(n >= 1 && spacing > 0 && spacing < Infinity) || maxDots === 0) return 0;

  let dots = 0;
  // Path length still to go before the next dot.
  let need = 0;
  for (let i = 0; i < n; i += 1) {
    const bx = points[2 * i];
    const by = points[2 * i + 1];
    if (i === 0 || startsRun(breaks, nb, i)) {
      out[2 * dots] = bx;
      out[2 * dots + 1] = by;
      dots += 1;
      if (dots === maxDots) return dots;
      need = spacing;
      continue;
    }
    const ax = points[2 * i - 2];
    const ay = points[2 * i - 1];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.sqrt(dx * dx + dy * dy);
    // Distance along this segment already passed.
    let d = 0;
    while (len - d >= need) {
      d += need;
      const t = d / len;
      out[2 * dots] = ax + dx * t;
      out[2 * dots + 1] = ay + dy * t;
      dots += 1;
      if (dots === maxDots) return dots;
      need = spacing;
    }
    need -= len - d;
  }
  return dots;
}

/** True when some break holds `i`. A line has a handful of breaks at most, so a scan is cheap. */
function startsRun(breaks: Int32Array, nb: number, i: number): boolean {
  for (let k = 0; k < nb; k += 1) if (breaks[k] === i) return true;
  return false;
}
