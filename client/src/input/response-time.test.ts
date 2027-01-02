import { PerspectiveCamera, Vector3 } from "three";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { BIKES, ROUTES } from "../content/catalog";
import { betweenSteps } from "../game/between-steps";
import { CameraRig } from "../render/camera-rig";
import { startingState, step, STEP_SECONDS, type RideInput, type RideState } from "../sim/ride/bike";
import type { BikeTuning } from "../sim/ride/tuning";
import { createRoad, type Road } from "../sim/road/road";
import { nextLever, nextThrottle } from "./lever-ramp";
import { nextSteer, type SteerSource } from "./steer-ramp";
import { SteerTouch } from "./steer-touch";

/*
 * Time from a touch to what the rider sees, through the same steps as a frame of the game: the input ramps, the
 * physics, the drawn ride between two steps and the chase camera. It leaves out the phone's own touch and screen delay.
 * Print the table with: VITE_RESPONSE=1 npx vitest run src/input/response-time.test.ts --disableConsoleIntercept
 */
const FRAME_SECONDS = 1 / 60;
const FRAMES = 180;
const START = 1000;
/** CSS pixels on a phone held sideways. */
const SCREEN = { width: 844, height: 390 };
const VISIBLE_PIXELS = 2;
const flat = { x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0 };
const openRoad: Road = {
  ...createRoad(ROUTES.get("bukit-kopi")), length: 100_000, bumpHeight: () => 0, gripAt: () => 1, steadyGripAt: () => 1,
  edgeAt: () => 1000, surfaceAt: () => "dry", at: () => flat, toWorld: (s, d) => ({ x: d, y: 0, z: -s }),
};
const HANDS_OFF: SteerSource = { touch: null, tilt: null, keys: 0, sensitivity: "medium" };

interface Thumbs { steer?: Partial<SteerSource>; isThrottle?: boolean; isBraking?: boolean }
interface Frame { state: RideState; drawn: RideState; screen: number[] }

function ride(tuning: BikeTuning, speed: number, thumbs: Thumbs, { isSpeedHeld = false, isCameraInstant = false } = {}): Frame[] {
  const camera = new PerspectiveCamera(58, SCREEN.width / SCREEN.height, 0.1, 1000);
  const rig = new CameraRig(camera);
  const input: RideInput = { throttle: 0, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };
  let state: RideState = { ...startingState(START), speed };
  // The gear and engine a bike has after riding at this speed for a while.
  for (let count = 0; count < 600; count++) state = { ...step(state, input, openRoad, tuning), speed, s: START, acceleration: 0 };
  let before = state;
  let leftover = 0;
  rig.snapTo({ ...state, steer: 0, isBraking: false, isFallen: false });
  return Array.from({ length: FRAMES }, () => {
    input.throttle = nextThrottle(input.throttle, thumbs.isThrottle ? 1 : 0, FRAME_SECONDS);
    input.frontBrake = nextLever(input.frontBrake, Boolean(thumbs.isBraking), FRAME_SECONDS);
    input.rearBrake = nextLever(input.rearBrake, Boolean(thumbs.isBraking), FRAME_SECONDS);
    input.steer = nextSteer(input.steer, { ...HANDS_OFF, ...thumbs.steer }, FRAME_SECONDS);
    leftover += FRAME_SECONDS;
    while (leftover >= STEP_SECONDS) {
      before = state;
      state = step(state, input, openRoad, tuning);
      if (isSpeedHeld) state.speed = speed;
      leftover -= STEP_SECONDS;
    }
    const drawn = betweenSteps(before, state, leftover / STEP_SECONDS);
    const pose = { ...drawn, steer: input.steer, isBraking: input.frontBrake > 0.05, isFallen: false, controls: { ...input, engineLoad: input.throttle } };
    if (isCameraInstant) rig.follow(pose as never, openRoad, 100);
    else rig.follow(pose as never, openRoad, FRAME_SECONDS);
    return { state, drawn, screen: onScreen(camera, drawn) };
  });
}

/** Where the rider's head, the front mudguard and two posts beside the road ahead appear, in pixels. */
function onScreen(camera: PerspectiveCamera, { s, d, lean, frontHeight }: RideState): number[] {
  camera.updateMatrixWorld();
  return [
    new Vector3(d + Math.sin(lean) * 1.5, Math.cos(lean) * 1.5, -s),
    new Vector3(d + Math.sin(lean) * 0.6, Math.cos(lean) * 0.6 + frontHeight, -s - 0.7),
    new Vector3(4, 1, -START - 15),
    new Vector3(4, 1, -START - 40),
  ].flatMap((point) => {
    const { x, y } = point.project(camera);
    return [(x * SCREEN.width) / 2, (y * SCREEN.height) / 2];
  });
}

const milliseconds = (frame: number) => (frame < 0 ? Infinity : Math.round((frame + 1) * FRAME_SECONDS * 1000));

/** The first frame where the screen differs from that of a rider who touched nothing. */
function firstSeen(touched: Frame[], untouched: Frame[]): number {
  return milliseconds(touched.findIndex(({ screen }, frame) => {
    const still = untouched[frame]!.screen;
    return screen.some((value, at) => at % 2 === 0 && Math.hypot(value - still[at]!, screen[at + 1]! - still[at + 1]!) >= VISIBLE_PIXELS);
  }));
}

const reaches = (frames: Frame[], value: (frame: Frame, at: number) => number, goal: number) =>
  milliseconds(frames.findIndex((frame, at) => value(frame, at) >= goal));

const ARROW = () => new SteerTouch(1, 188, 114);
/** A finger that lands on the pad and is already a full slide away. */
function slid(): SteerTouch {
  const touch = new SteerTouch(1, 114, null);
  touch.moveTo(184);
  return touch;
}
const STEERING: Record<string, () => Partial<SteerSource>> = {
  drag: () => ({ touch: slid() }),
  arrow: () => ({ touch: ARROW() }),
  tilt: () => ({ tilt: 26 }),
};

function steering(tuning: BikeTuning, kilometresPerHour: number, source: Partial<SteerSource>) {
  const speed = kilometresPerHour / 3.6;
  const held = { isSpeedHeld: true };
  const touched = ride(tuning, speed, { steer: source }, held);
  const untouched = ride(tuning, speed, {}, held);
  const settled = touched.at(-1)!.drawn.lean;
  const instant = ride(tuning, speed, { steer: source }, { ...held, isCameraInstant: true });
  return {
    first: firstSeen(touched, untouched),
    firstWithInstantCamera: firstSeen(instant, ride(tuning, speed, {}, { ...held, isCameraInstant: true })),
    most: reaches(touched, ({ drawn }) => drawn.lean, settled * 0.9),
    settled,
    peakRate: Math.max(...touched.slice(1).map(({ drawn }, at) => (drawn.lean - touched[at]!.drawn.lean) / FRAME_SECONDS)),
    overshoot: Math.max(...touched.map(({ drawn }) => drawn.lean)) / settled - 1,
  };
}

/** `most` is when the bike speeds up or slows down at 90 % of its best, and `change` when it has gained or lost 5 km/h. */
function pedals(tuning: BikeTuning, kilometresPerHour: number, thumbs: Thumbs) {
  const speed = kilometresPerHour / 3.6;
  const touched = ride(tuning, speed, thumbs);
  const untouched = ride(tuning, speed, {});
  const extra = touched.map(({ state }, at) => Math.abs(state.acceleration - untouched[at]!.state.acceleration));
  return {
    first: firstSeen(touched, untouched),
    firstWithInstantCamera: firstSeen(
      ride(tuning, speed, thumbs, { isCameraInstant: true }), ride(tuning, speed, {}, { isCameraInstant: true }),
    ),
    // The best of the first second, before the engine runs out of power or the bike out of speed.
    most: reaches(touched, (_, at) => extra[at]!, Math.max(...extra.slice(0, 60)) * 0.9),
    change: reaches(touched, ({ state }, at) => Math.abs(state.speed - untouched[at]!.state.speed), 5 / 3.6),
  };
}

beforeAll(() => {
  // The camera's shake would read as movement.
  vi.spyOn(Math, "random").mockReturnValue(0.5);
});
afterAll(() => {
  vi.restoreAllMocks();
});

const table: Record<string, unknown>[] = [];
afterAll(() => {
  if (import.meta.env.VITE_RESPONSE) console.table(table);
});

test.each(BIKES.all)("$id answers the thumbs", ({ id, tuning }) => {
  for (const [name, source] of Object.entries(STEERING)) {
    for (const speed of [40, 80]) {
      const result = steering(tuning, speed, source());
      expect(result.most).toBeLessThan(1000);
      // Quicker must not mean twitchy at speed: no lean past the target and at most about 170° of roll a second.
      expect(result.overshoot).toBeLessThan(0.02);
      if (speed === 80) expect(result.peakRate).toBeLessThan(3);
      table.push({ bike: id, control: `${name} ${speed}`, ...result, settled: +result.settled.toFixed(2), peakRate: +result.peakRate.toFixed(2), overshoot: +result.overshoot.toFixed(3) });
    }
  }
  const throttle = pedals(tuning, 20, { isThrottle: true });
  const brake = pedals(tuning, 50, { isBraking: true });
  table.push({ bike: id, control: "throttle 20", ...throttle }, { bike: id, control: "brake 50", ...brake });
  expect(throttle.most).toBeLessThanOrEqual(150);
  expect(brake.first).toBeLessThanOrEqual(150);
  expect(brake.most).toBeLessThanOrEqual(250);
});

test("each bike still leans at its own pace", () => {
  const most = (id: string) => steering(BIKES.get(id).tuning, 40, { touch: slid() }).most;
  expect(most("matic-sport")).toBeLessThan(most("matic"));
  expect(most("matic")).toBeLessThan(most("adventure"));
  expect(most("adventure")).toBeLessThan(most("chopper"));
});
