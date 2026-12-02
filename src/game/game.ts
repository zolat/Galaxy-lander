/**
 * The frame orchestrator (docs/02, Data flow per frame), Planet Golf's shape with a lander at the
 * centre: input and commands at the frame start, whole ticks, then once a frame the coast line,
 * the descent readout, the flight state and the HUD model. It keeps the state before the last tick
 * for the renderer to interpolate from. Pure: no DOM, no clock. Real time reaches it only as the
 * number of ticks a frame runs.
 */
import { CONFIG, DEFAULT_DEV, resolveTuning } from '../core/config';
import type { DevTuning, Tuning } from '../core/config';
import { createEvents } from '../core/events';
import { FEEL } from '../core/feel';
import type { Feel } from '../core/feel';
import { createJourney } from '../core/journey';
import type { Journey } from '../core/journey';
import { createLander, INPUT_NONE } from '../core/lander';
import { FlightState, flightState } from '../core/orbit';
import { createCoast, predictCoast } from '../core/predict';
import type { Coast } from '../core/predict';
import { createDescent, readDescent } from '../core/readout';
import type { Descent } from '../core/readout';
import type { EventBuffer, Lander, System } from '../core/types';
import { advance, createWorld, placeOnPad, seek } from '../core/world';
import type { World } from '../core/world';
import { createCamera, setManualZoom, snapCamera, stepCamera, worldToScreen } from './camera';
import type { CameraInput, CameraState } from './camera';
import { createHudModel, deriveHud, wreckToast, wreckToastUnits } from './hudModel';
import type { HudModel, ToastId } from './hudModel';
import { createKeyController } from './input/controller';
import type { FlightController } from './input/controller';
import { combineInputs } from './input/combine';
import { keyAction } from './input/keys';
import { createPointController } from './input/point';
import type { PointController, PointView } from './input/point';
import { createSession, sessionRespawn, sessionTick } from './session';
import type { Session } from './session';
import { breakTrail, clearTrail, createTrail, pushTrail } from './trail';
import type { Trail } from './trail';
import { DEFAULT_SETTINGS } from './types';
import type { Command, DevKey, InputSample, ScreenPoint, Settings, Viewport } from './types';
import { clearWreck, createWreck, startWreck, stepWreck } from './wreck';
import type { WreckModel } from './wreck';

export interface GameOptions {
  readonly system: System;
  readonly viewport: Viewport;
  /** Default DEFAULT_DEV. */
  readonly dev?: DevTuning;
  /** Default FEEL. */
  readonly feel?: Feel;
  /** Default DEFAULT_SETTINGS. */
  readonly settings?: Settings;
}

/** The state before the last tick, for interpolation. */
export interface PrevState {
  tick: number;
  x: number;
  y: number;
  heading: number;
  /** 4 per body, as World.bodies. */
  readonly bodies: Float64Array;
  camX: number;
  camY: number;
  camZoom: number;
  /** The lander was put somewhere new (a respawn): draw it where it is. */
  jumpLander: boolean;
  /** The world was made again (a new game): draw everything where it is. */
  jumpAll: boolean;
}

export interface Game {
  readonly system: System;
  readonly feel: Feel;
  /** The Tuning panel's multipliers. Replaced, never changed. */
  dev: DevTuning;
  /** Made again, with the tick kept, when a multiplier changes. Its tuning is `world.tuning`. */
  world: World;
  readonly lander: Lander;
  readonly journey: Journey;
  readonly events: EventBuffer;
  readonly session: Session;
  /** The keys. */
  readonly controller: FlightController;
  /**
   * The point scheme: fingers when the touch scheme is `point`, and the mouse when `pointMouse`
   * is on. Its input is combined with the keys' (input/combine.ts).
   */
  readonly point: PointController;
  /** What the point scheme is doing, for the drawn feedback. */
  readonly pointView: PointView;
  /** Replaced, never changed. */
  settings: Settings;
  readonly camera: CameraState;
  readonly camIn: CameraInput;
  /** Made again with the tuning: its length follows the preview multiplier. */
  coast: Coast;
  /** The coast line was worked out this frame (only while flying). */
  coastValid: boolean;
  readonly descent: Descent;
  /** FlightState against the dominant body, refreshed in endFrame. */
  flight: number;
  readonly trail: Trail;
  readonly wreck: WreckModel;
  readonly hud: HudModel;
  readonly prev: PrevState;
  viewport: Viewport;
  /** Every tick's input in place of the controller's (the test hook), or null. */
  script: number | null;
  /** The input the last tick ran with. */
  lastInput: number;
  toast: ToastId;
  toastSerial: number;
  /** Ticks the toast has left, 0 for none showing. */
  toastTicks: number;
  toastValue: number;
  toastLimit: number;
  /** Moves on every change of the dev multipliers or the zoom, so the Tuning panel reads again. */
  devVersion: number;
}

/** A new game: the lander landed on the system's home pad, the camera on its planet. */
export function createGame(o: GameOptions): Game {
  const feel = o.feel ?? FEEL;
  const dev = o.dev ?? DEFAULT_DEV;
  const tuning = resolveTuning(CONFIG, dev);
  const world = createWorld(o.system, tuning);
  const lander = createLander();
  placeOnPad(lander, world, 0);
  const journey = createJourney();
  const session = createSession(lander);
  const descent = createDescent();
  const coast = createCoast(tuning);
  const camera = createCamera();
  const settings = o.settings ?? DEFAULT_SETTINGS;
  const point = createPointController(feel.touch);
  point.setTouch(settings.touchScheme === 'point');
  point.setMouse(settings.pointMouse);
  const camIn: CameraInput = {
    state: session.state,
    system: o.system,
    bodies: world.bodies,
    lander,
    coast: null,
    descent,
    reachBelow: tuning.footY + tuning.footR,
    checkpointBody: 0,
    wreckTicks: 0,
    h: tuning.h,
    respawned: false,
  };
  const g: Game = {
    system: o.system,
    feel,
    dev,
    world,
    lander,
    journey,
    events: createEvents(),
    session,
    controller: createKeyController(),
    point,
    pointView: point.view,
    settings,
    camera,
    camIn,
    coast,
    coastValid: false,
    descent,
    flight: FlightState.landed,
    trail: createTrail(feel.trail.capacity),
    wreck: createWreck(feel.wreck),
    hud: createHudModel(),
    prev: {
      tick: 0,
      x: 0,
      y: 0,
      heading: 0,
      bodies: new Float64Array(world.bodies.length),
      camX: 0,
      camY: 0,
      camZoom: 1,
      jumpLander: true,
      jumpAll: true,
    },
    viewport: o.viewport,
    script: null,
    lastInput: INPUT_NONE,
    toast: 'none',
    toastSerial: 0,
    toastTicks: 0,
    toastValue: 0,
    toastLimit: 0,
    devVersion: 0,
  };
  readFrame(g);
  fillCamIn(g, false);
  snapCamera(camera, camIn, g.viewport, feel.camera);
  copyPrev(g, true);
  deriveHud(g, g.hud);
  return g;
}

/** The start of a frame. Nothing to clear in step 1; kept for Planet Golf's shape. */
export function beginFrame(g: Game): void {
  void g;
}

/** One input sample: R respawns, the wheel zooms, everything else goes to the controller. */
export function gameInput(g: Game, sample: InputSample): void {
  if (sample.kind === 'wheel') {
    const m = g.camera.manual * Math.exp(-sample.deltaY * g.feel.camera.wheelPerPx);
    setManualZoom(g.camera, m, g.feel.camera);
    g.devVersion += 1;
    return;
  }
  if (sample.kind === 'key' && keyAction(sample.code) === 'respawn') {
    if (sample.phase === 'down' && !sample.repeat) respawnNow(g);
    return;
  }
  if (sample.kind === 'pointer') {
    g.point.sample(sample);
    return;
  }
  if (sample.kind === 'blur') g.point.sample(sample);
  g.controller.sample(sample);
}

export function gameCommand(g: Game, cmd: Command): void {
  switch (cmd.kind) {
    case 'respawn':
      respawnNow(g);
      return;
    case 'setDev':
      setDev(g, cmd.key, cmd.value);
      return;
    case 'setZoom':
      setManualZoom(g.camera, cmd.value, g.feel.camera);
      g.devVersion += 1;
      return;
    case 'resetTuning':
      g.camera.manual = 1;
      applyDev(g, DEFAULT_DEV);
      return;
    case 'script':
      g.script = cmd.input;
      return;
    case 'setSettings':
      g.settings = Object.freeze({ ...g.settings, ...cmd.patch });
      g.point.setTouch(g.settings.touchScheme === 'point');
      g.point.setMouse(g.settings.pointMouse);
      g.devVersion += 1;
      return;
  }
}

/** One tick: the input, `advance`, the session, then the drawn-only models and the camera. */
export function gameTick(g: Game): void {
  copyPrev(g, false);
  pointContext(g);
  const input = g.script ?? combineInputs(g.controller.input(), g.point.input());
  const world = g.world;
  const l = g.lander;
  const s = g.session;
  advance(world, l, g.journey, input, g.events);
  g.lastInput = input;
  // Wrecked, the lander's speed is what it struck at, before sessionTick can respawn it.
  const vx = l.vx;
  const vy = l.vy;
  sessionTick(s, l, g.journey, world, g.events);
  const h = world.tuning.h;

  if (s.wreckedNow) {
    const r = s.wreck;
    startWreck(g.wreck, g.feel.wreck, r.x, r.y, vx, vy, s.wrecks, h);
    const units = wreckToastUnits(r);
    // Shown until the respawn, and at least as long as a landing's.
    setToast(g, wreckToast(r), units.value, units.limit, Math.max(world.tuning.respawnTicks, 1));
    breakTrail(g.trail);
  } else if (s.landedNow) {
    const ticks = Math.round(g.feel.hud.toastSeconds / h);
    setToast(g, s.landing.perfect ? 'perfect' : 'landed', 0, 0, ticks);
  }
  if (s.respawnedNow) afterRespawn(g);
  if (s.liftoffNow) breakTrail(g.trail);

  stepWreck(
    g.wreck,
    g.feel.wreck,
    g.system,
    world.bodies,
    world.tuning.gravity,
    g.feel.wreck.pieceU,
    h,
  );
  if (s.state === 'flying' && world.tick % g.feel.trail.everyTicks === 0) {
    pushTrail(g.trail, l.x, l.y);
  }
  fillCamIn(g, s.respawnedNow);
  stepCamera(g.camera, g.camIn, g.viewport, g.feel.camera, h);

  if (g.toastTicks > 0) {
    g.toastTicks -= 1;
    if (g.toastTicks === 0) g.toast = 'none';
  }
}

/**
 * The end of a frame: the coast line while flying, the descent readout and the flight state, then
 * the HUD model.
 */
export function endFrame(g: Game): void {
  readFrame(g);
  pointContext(g);
  deriveHud(g, g.hud);
}

/** A whole frame: the samples, the commands, `ticks` ticks and the frame's end. */
export function gameFrame(
  g: Game,
  samples: readonly InputSample[],
  commands: readonly Command[],
  ticks: number,
): void {
  beginFrame(g);
  for (let i = 0; i < samples.length; i += 1) gameInput(g, samples[i]);
  for (let i = 0; i < commands.length; i += 1) gameCommand(g, commands[i]);
  for (let i = 0; i < ticks; i += 1) gameTick(g);
  endFrame(g);
}

/** A new screen size: the camera goes straight to its goal for it. */
export function setViewport(g: Game, vp: Viewport): void {
  g.viewport = vp;
  fillCamIn(g, false);
  snapCamera(g.camera, g.camIn, vp, g.feel.camera);
  g.camera.jumped = true;
}

function readFrame(g: Game): void {
  const l = g.lander;
  const flying = g.session.state === 'flying';
  if (flying) predictCoast(g.world, l, g.coast);
  g.coastValid = flying;
  readDescent(g.world, l, g.descent);
  g.flight = flying ? flightState(g.world, l) : FlightState.landed;
}

const landerScreen: ScreenPoint = { x: 0, y: 0 };

/** The point scheme's view of this tick: the lander where the camera draws it, and the turn. */
function pointContext(g: Game): void {
  const l = g.lander;
  const cam = g.camera;
  const t = g.world.tuning;
  worldToScreen(l.x, l.y, cam.x, cam.y, cam.zoom, g.viewport, landerScreen);
  g.point.setContext({
    landerX: landerScreen.x,
    landerY: landerScreen.y,
    heading: l.heading,
    spin: l.spin,
    turnRate: t.turnRate,
    turnAccel: t.turnAccel,
    h: t.h,
  });
}

function setToast(g: Game, id: ToastId, value: number, limit: number, ticks: number): void {
  g.toast = id;
  g.toastValue = value;
  g.toastLimit = limit;
  g.toastTicks = ticks;
  g.toastSerial += 1;
}

/** R: back on the checkpoint pad now, from any state. */
function respawnNow(g: Game): void {
  sessionRespawn(g.session, g.lander, g.journey, g.world);
  afterRespawn(g);
  fillCamIn(g, true);
  stepCamera(g.camera, g.camIn, g.viewport, g.feel.camera, g.world.tuning.h);
  g.prev.jumpLander = true;
}

function afterRespawn(g: Game): void {
  clearTrail(g.trail);
  clearWreck(g.wreck);
  if (g.toastTicks > 0 && g.toast !== 'landed' && g.toast !== 'perfect') {
    g.toast = 'none';
    g.toastTicks = 0;
  }
}

function setDev(g: Game, key: DevKey, value: number): void {
  if (!Number.isFinite(value)) return;
  applyDev(g, Object.freeze({ ...g.dev, [key]: value }));
}

/**
 * The flight carries on under new multipliers: a new tuning, and a world made with it and moved
 * to the old one's tick (core's `seek`: rails do not depend on the tuning, so the bodies are
 * where they were). The lander is kept; a tank smaller than its fuel is filled to the
 * brim. A tuning the config's invariants refuse changes nothing.
 */
function applyDev(g: Game, dev: DevTuning): void {
  let tuning: Tuning;
  try {
    tuning = resolveTuning(CONFIG, dev);
  } catch (error) {
    if (error instanceof RangeError) return;
    throw error;
  }
  const world = createWorld(g.system, tuning);
  // The bodies ride rails, so the new world at the old tick has them where they were.
  seek(world, g.world.tick);
  g.world = world;
  g.dev = dev;
  if (g.lander.fuel > tuning.fuelUnits) g.lander.fuel = tuning.fuelUnits;
  g.coast = createCoast(tuning);
  g.camIn.bodies = world.bodies;
  g.camIn.h = tuning.h;
  g.camIn.reachBelow = tuning.footY + tuning.footR;
  g.devVersion += 1;
}

function fillCamIn(g: Game, respawned: boolean): void {
  const c = g.camIn;
  const s = g.session;
  c.state = s.state;
  c.bodies = g.world.bodies;
  c.coast = g.coastValid ? g.coast : null;
  const pads = g.system.pads;
  const cp = g.journey.checkpoint;
  c.checkpointBody = cp >= 0 && cp < pads.length ? pads[cp].body : -1;
  c.wreckTicks = s.wreckTicks;
  c.respawned = respawned;
}

function copyPrev(g: Game, jumpAll: boolean): void {
  const p = g.prev;
  const l = g.lander;
  p.tick = g.world.tick;
  p.x = l.x;
  p.y = l.y;
  p.heading = l.heading;
  p.bodies.set(g.world.bodies);
  p.camX = g.camera.x;
  p.camY = g.camera.y;
  p.camZoom = g.camera.zoom;
  p.jumpLander = false;
  p.jumpAll = jumpAll;
}
