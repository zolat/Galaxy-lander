/**
 * Every user-facing string in code, in Australian English with no em dash (hard rule 11). Body
 * and system names are data and are shown as they are, so they are not here.
 *
 * A value may hold placeholders written {name}, which t() fills.
 */
export const STRINGS = Object.freeze({
  'status.landed': 'LANDED, {surface}',
  'status.suborbital': 'SUBORBITAL, {body}',
  'status.orbit': 'IN ORBIT, {body}',
  'status.escaping': 'ESCAPING {body}',

  'surface.pad': 'PAD',
  'surface.rock': 'ROCK',
  'surface.dust': 'DUST',
  'surface.ice': 'ICE',
  'surface.rubber': 'RUBBER',
  'surface.water': 'WATER',
  'surface.lava': 'LAVA',

  'fuel.label': 'FUEL',
  'fuel.low': 'FUEL LOW',
  'fuel.empty': 'FUEL EMPTY',

  'descent.label': 'Descent',
  'descent.height': 'HEIGHT',
  'descent.vn': 'SINK',
  'descent.vt': 'DRIFT',
  'descent.tilt': 'TILT',
  'descent.limit': 'MAX {n}',
  'descent.ok': 'OK',
  'descent.over': 'OVER',

  'toast.landed': 'LANDED',
  'toast.perfect': 'PERFECT LANDING',
  'toast.tooFast': 'TOO FAST: {v} INTO THE GROUND, LIMIT {limit}',
  'toast.sideways': 'SIDEWAYS: {v} ALONG THE GROUND, LIMIT {limit}',
  'toast.tilted': 'TILTED: {v}°, LIMIT {limit}°',
  'toast.spinning': 'SPINNING: {v}° A SECOND, LIMIT {limit}',
  'toast.steep': 'TOO STEEP: A {v}° SLOPE, LIMIT {limit}°',
  'toast.hull': 'HULL STRUCK THE GROUND AT {v}',
  'toast.crashed': 'CRASHED',
  'toast.water': 'SPLASHDOWN. LANDERS SINK.',
  'toast.lava': 'MELTED IN THE LAVA',
  'toast.sun': 'TOO CLOSE TO THE STAR',
  'toast.blackhole': 'SWALLOWED BY THE BLACK HOLE',

  'hint.keys': '◀ ▶ or A D turn. ▲, W or Space fires, with Shift for half. R respawns.',
  'hint.touch': '◀ ▶ turn. Hold ▲ to fire, ½ for half thrust. ↺ respawns.',
  'hint.point': 'Touch where you want the nose to point. A second finger fires the engine.',
  'hint.keysMouse':
    '◀ ▶ or A D turn, or point with the mouse. ▲, W, Space or a click fires. Shift for half. R respawns.',

  'touch.left': 'Turn anticlockwise',
  'touch.right': 'Turn clockwise',
  'touch.throttle': 'Fire the engine',
  'touch.half': 'Half thrust',
  'touch.respawn': 'Respawn',
  'touch.tuning': 'Tuning',
  'touch.leftGlyph': '◀',
  'touch.rightGlyph': '▶',
  'touch.throttleGlyph': '▲',
  'touch.halfGlyph': '½',
  'touch.respawnGlyph': '↺',
  'touch.tuningGlyph': '⚙',

  'dev.title': 'Tuning',
  'dev.reset': 'Reset',
  'dev.close': 'Close',
  'knob.gravity': 'Gravity',
  'knob.thrust': 'Thrust',
  'knob.turn': 'Turn rate',
  'knob.fuel': 'Fuel',
  'knob.limits': 'Landing limits',
  'knob.preview': 'Coast line length',
  'knob.zoom': 'Zoom',
  'dev.scheme': 'Touch',
  'dev.schemePoint': 'Point',
  'dev.schemeButtons': 'Buttons',
  'dev.pointMouse': 'Mouse points and fires',

  'error.boot': 'Galaxy Lander could not start.',
});

export type StringKey = keyof typeof STRINGS;

const PLACEHOLDER = /\{(\w+)\}/g;

/**
 * The string for `key` with its placeholders filled from `params`. Throws RangeError for a
 * placeholder with no own value in `params`.
 */
export function t(key: StringKey, params?: Readonly<Record<string, string | number>>): string {
  return STRINGS[key].replace(PLACEHOLDER, (_whole, name: string) => {
    if (params === undefined || !Object.hasOwn(params, name)) {
      throw new RangeError(`The string ${key} needs a value for {${name}}`);
    }
    return String(params[name]);
  });
}
