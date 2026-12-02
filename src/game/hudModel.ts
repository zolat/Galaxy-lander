/**
 * The HUD model: a flat record of primitives the game writes once a frame and the DOM HUD reads
 * through one signal per field (ui/hudSignals.ts). No words here: ids and numbers only, which
 * ui/strings.ts turns into text. Pure.
 */
import { DEG } from '../core/maths';
import { FlightState } from '../core/orbit';
import { inputThrottle } from '../core/lander';
import { Fail, Flag, Status, SURFACE_KEYS } from '../core/types';
import type { SurfaceKey } from '../core/types';
import type { Game } from './game';
import type { SessionState, WreckReason } from './session';
import type { TouchScheme } from './types';

export type SurfaceName = SurfaceKey;

/** The status chip (docs/05, What the screen tells you). */
export type ChipId = 'none' | 'landed' | 'suborbital' | 'orbit' | 'escaping';

/** The toast: a landing's grade, or a wreck's reason. */
export type ToastId =
  | 'none'
  | 'landed'
  | 'perfect'
  | 'tooFast'
  | 'sideways'
  | 'tilted'
  | 'spinning'
  | 'steep'
  | 'hull'
  | 'crashed'
  | 'water'
  | 'lava'
  | 'sun'
  | 'blackhole';

export interface HudModel {
  state: SessionState;
  /** 0 to 100. */
  fuelPct: number;
  fuelLow: boolean;
  fuelEmpty: boolean;
  /** The throttle the last tick burnt at, 0 to 8 (0 when the tank could not cover it). */
  throttle: number;
  chip: ChipId;
  /** Landed: the surface stood on. */
  chipSurface: SurfaceName;
  /** In flight: the name of the body the flight state is read against. */
  chipBody: string;
  /** The descent panel shows (flying, within FEEL.hud.descentHeight of ground). */
  descentOn: boolean;
  /** u, u/s, u/s and degrees, as docs/03's Descent has them (tilt and vt unsigned here). */
  height: number;
  vn: number;
  vt: number;
  tiltDeg: number;
  /** The surface below's limits, u/s and degrees. */
  limitVn: number;
  limitVt: number;
  limitTiltDeg: number;
  /** Each measure inside its limit. */
  vnOk: boolean;
  vtOk: boolean;
  tiltOk: boolean;
  toast: ToastId;
  /** Moves with every new toast, so a repeat of the same toast shows again. */
  toastSerial: number;
  /** A wreck's broken measure and its limit, in u/s, degrees or degrees a second. */
  toastValue: number;
  toastLimit: number;
  /** The key hint shows: from load until the first lift-off. */
  hintOn: boolean;
  /** The settings the HUD reads: which touch scheme, and whether the mouse aims. */
  touchScheme: TouchScheme;
  pointMouse: boolean;
}

/** Every field of HudModel, for the signals. */
export const HUD_KEYS: readonly (keyof HudModel)[] = Object.freeze<(keyof HudModel)[]>([
  'state',
  'fuelPct',
  'fuelLow',
  'fuelEmpty',
  'throttle',
  'chip',
  'chipSurface',
  'chipBody',
  'descentOn',
  'height',
  'vn',
  'vt',
  'tiltDeg',
  'limitVn',
  'limitVt',
  'limitTiltDeg',
  'vnOk',
  'vtOk',
  'tiltOk',
  'toast',
  'toastSerial',
  'toastValue',
  'toastLimit',
  'hintOn',
  'touchScheme',
  'pointMouse',
]);

export function createHudModel(): HudModel {
  return {
    state: 'landed',
    fuelPct: 100,
    fuelLow: false,
    fuelEmpty: false,
    throttle: 0,
    chip: 'none',
    chipSurface: 'pad',
    chipBody: '',
    descentOn: false,
    height: 0,
    vn: 0,
    vt: 0,
    tiltDeg: 0,
    limitVn: 0,
    limitVt: 0,
    limitTiltDeg: 0,
    vnOk: true,
    vtOk: true,
    tiltOk: true,
    toast: 'none',
    toastSerial: 0,
    toastValue: 0,
    toastLimit: 0,
    hintOn: true,
    touchScheme: 'point',
    pointMouse: true,
  };
}

/** The toast for a wreck, by its status and the limit it broke. */
export function wreckToast(r: WreckReason): ToastId {
  switch (r.status) {
    case Status.water:
      return 'water';
    case Status.lava:
      return 'lava';
    case Status.sun:
      return 'sun';
    case Status.blackhole:
      return 'blackhole';
    default:
      break;
  }
  switch (r.fail) {
    case Fail.tooFast:
      return 'tooFast';
    case Fail.sideways:
      return 'sideways';
    case Fail.tilted:
      return 'tilted';
    case Fail.spinning:
      return 'spinning';
    case Fail.steep:
      return 'steep';
    case Fail.hull:
      return 'hull';
    default:
      return 'crashed';
  }
}

/** A wreck's measure and limit as the toast shows them: angles in degrees, speeds as they are. */
export function wreckToastUnits(r: WreckReason): { value: number; limit: number } {
  const angle = r.fail === Fail.tilted || r.fail === Fail.steep || r.fail === Fail.spinning;
  const k = angle ? 1 / DEG : 1;
  return { value: r.value * k, limit: r.limit * k };
}

function chipOf(state: number): ChipId {
  switch (state) {
    case FlightState.suborbital:
      return 'suborbital';
    case FlightState.orbit:
      return 'orbit';
    case FlightState.escaping:
      return 'escaping';
    default:
      return 'none';
  }
}

/** Fills `out` from the game as it stands at the end of a frame. */
export function deriveHud(g: Game, out: HudModel): void {
  const l = g.lander;
  const s = g.session;
  const tuning = g.world.tuning;
  const feel = g.feel.hud;
  out.state = s.state;

  const full = tuning.fuelUnits;
  const frac = full > 0 ? Math.min(1, Math.max(0, l.fuel / full)) : 0;
  out.fuelPct = frac * 100;
  out.fuelEmpty = l.fuel <= 0;
  out.fuelLow = !out.fuelEmpty && frac < feel.fuelLowFrac;
  out.throttle = s.state === 'flying' || s.state === 'landed' ? burnt(g) : 0;

  out.chipSurface = SURFACE_KEYS[l.surface] ?? 'rock';
  if (s.state === 'landed') {
    out.chip = 'landed';
    out.chipBody = '';
  } else if (s.state === 'flying') {
    out.chip = chipOf(g.flight);
    const b = l.dominant >= 0 ? l.dominant : g.descent.body;
    out.chipBody = b >= 0 && b < g.system.bodies.length ? g.system.bodies[b].name : '';
  } else {
    out.chip = 'none';
    out.chipBody = '';
  }

  const d = g.descent;
  out.descentOn =
    s.state === 'flying' &&
    d.body >= 0 &&
    Number.isFinite(d.height) &&
    d.height < feel.descentHeight;
  out.height = Math.max(0, d.height);
  out.vn = d.vn;
  out.vt = Math.abs(d.vt);
  out.tiltDeg = Math.abs(d.tilt) / DEG;
  out.limitVn = d.limitVn;
  out.limitVt = d.limitVt;
  out.limitTiltDeg = d.limitTilt / DEG;
  out.vnOk = d.vn <= d.limitVn;
  out.vtOk = Math.abs(d.vt) <= d.limitVt;
  out.tiltOk = Math.abs(d.tilt) <= d.limitTilt;

  out.toast = g.toast;
  out.toastSerial = g.toastSerial;
  out.toastValue = g.toastValue;
  out.toastLimit = g.toastLimit;
  out.hintOn = s.liftoffs === 0 && s.wrecks === 0;
  out.touchScheme = g.settings.touchScheme;
  out.pointMouse = g.settings.pointMouse;
}

/** The throttle the last tick burnt at: its input's, when the engine fired. */
function burnt(g: Game): number {
  return (g.lander.flags & Flag.thrust) !== 0 ? inputThrottle(g.lastInput) : 0;
}
