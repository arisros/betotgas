import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad, GRIP } from "../road/road";
import { startingState, step, STEP_SECONDS, type RideInput, type RideState } from "./bike";
import { hasClutch } from "./engine";

const CLUTCH_BIKES = BIKES.all.filter(({ tuning }) => hasClutch(tuning));
const adventure = BIKES.get("adventure").tuning;
const realRoad = createRoad(ROUTES.get("bukit-kopi"));
const coast: RideInput = { throttle: 0, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false, gearLever: 0 };
const kmh = (value: number) => value / 3.6;

const plainRoad = ({ grade = 0, grip = 1, curvature = 0 } = {}) => ({
  ...realRoad,
  length: 100_000,
  at: () => ({ x: 0, y: 0, z: 0, heading: 0, curvature, grade }),
  bumpHeight: () => 0,
  surfaceAt: () => "dry" as const,
  gripAt: () => grip,
  steadyGripAt: () => grip,
  edgeAt: () => 1000,
});

interface Ride { road?: ReturnType<typeof plainRoad>; tuning?: typeof adventure }

/** Rides on and returns the last state with the deepest slide and lock of the rear tyre on the way. */
function ride(seconds: number, from: Partial<RideState>, input: Partial<RideInput> = {}, { road = plainRoad(), tuning = adventure }: Ride = {}) {
  let state: RideState = { ...startingState(), ...from };
  let rearSlide = 0;
  let rearLock = 0;
  for (let time = 0; time < seconds; time += STEP_SECONDS) {
    state = step(state, { ...coast, ...input }, road, tuning);
    rearSlide = Math.max(rearSlide, state.rearSlide);
    rearLock = Math.max(rearLock, state.rearLock);
  }
  return { state, rearSlide, rearLock };
}

const rolling = (speed: number, gear: number): Partial<RideState> => ({ speed: kmh(speed), gear, engineSpeed: 0.4 });

test("one press is one gear, however long the foot stays on the pedal", () => {
  const pressed = ride(0.5, rolling(40, 3), { gearLever: -1 }).state;
  expect(pressed.gear).toBe(2);
  const again = ride(0.1, ride(0.1, pressed).state, { gearLever: -1 }).state;
  expect(again.gear).toBe(1);
  expect(ride(0.1, ride(0.1, again).state, { gearLever: 1 }).state.gear).toBe(2);
});

test("the gears end at the first and the last", () => {
  expect(ride(0.1, rolling(30, 0), { gearLever: -1 }).state.gear).toBe(0);
  expect(ride(0.1, rolling(90, 5), { gearLever: 1 }).state.gear).toBe(5);
});

test("the bike keeps the picked gear at any throttle, and stands in first", () => {
  for (const throttle of [0, 0.5, 1]) expect(ride(1.5, rolling(50, 3), { throttle }).state.gear).toBe(3);
  expect(ride(6, rolling(40, 3), { frontBrake: 0.6 }).state).toMatchObject({ gear: 0, speed: 0 });
});

test("leaving the lever out hands the gearbox back to the bike", () => {
  expect(ride(2, rolling(80, 0), { gearLever: undefined }).state.gear).toBeGreaterThan(3);
});

test("each lower gear holds the bike back more on a descent", () => {
  const road = plainRoad({ grade: -0.08 });
  const speeds = [5, 4, 3, 2, 1].map((gear) => ride(4, rolling(60, gear), {}, { road }).state.speed);
  speeds.forEach((speed, index) => index > 0 && expect(speed).toBeLessThan(speeds[index - 1]! - 0.3));
  expect(speeds[0]! - speeds.at(-1)!).toBeGreaterThan(kmh(10));
});

test.each(CLUTCH_BIKES)("the limiter of $id ends the pull of a gear, and a tall gear pulls weakly", ({ tuning }) => {
  const [first] = tuning.gearSpeeds;
  const held = ride(12, {}, { throttle: 1 }, { tuning }).state.speed;
  expect(held).toBeGreaterThan(first! * 0.9);
  expect(held).toBeLessThan(first! * 1.03);
  const gain = (gear: number) => ride(2, { speed: first! * 0.7, gear, engineSpeed: 0.3 }, { throttle: 1 }, { tuning }).state.speed;
  expect(gain(tuning.gearSpeeds.length - 1)).toBeLessThan(gain(1) - 0.5);
});

test.each(CLUTCH_BIKES)("$id shifted by hand near the limiter is about as quick as by itself", ({ tuning }) => {
  let state = startingState();
  for (let time = 0; time < 12; time += STEP_SECONDS) {
    const isReady = state.speed > tuning.gearSpeeds[state.gear]! * 0.93 && state.gearLever === 0;
    state = step(state, { ...coast, throttle: 1, gearLever: isReady ? 1 : 0 }, plainRoad(), tuning);
  }
  const bySelf = ride(12, {}, { throttle: 1, gearLever: undefined }, { tuning }).state.speed;
  expect(state.speed / bySelf).toBeGreaterThan(0.9);
  expect(state.speed / bySelf).toBeLessThan(1.05);
});

test.each(CLUTCH_BIKES)("one gear too low makes the rear tyre of $id slip on the move, and a fitting one does not", ({ tuning }) => {
  const speed = tuning.gearSpeeds[1]! * 0.9;
  const from = { speed, gear: 2, engineSpeed: 0.5 };
  expect(ride(1, { ...from, gear: 1 }, {}, { tuning })).toMatchObject({ rearSlide: 0, rearLock: 0 });
  const tooLow = ride(1, { ...from, gear: 0 }, {}, { tuning });
  expect(tooLow.rearSlide).toBeGreaterThan(0.1);
  expect(tooLow.state.crashes).toBe(0);
});

test("a wet road slips with a gear that a dry one holds", () => {
  const fast = rolling(64, 1);
  expect(ride(1, fast).rearSlide).toBe(0);
  expect(ride(1, fast, {}, { road: plainRoad({ grip: GRIP.wet }) }).rearSlide).toBeGreaterThan(0.02);
});

const LEANED = { steer: 0.8 };
const intoBend = (speed: number, gear: number) => ride(1.5, rolling(speed, gear), { ...LEANED, throttle: 0.3 }).state;

test("far too low a gear in a deep bend drops the bike, and a fitting one or both brakes with it do not", () => {
  const leaned = intoBend(75, 3);
  expect(Math.abs(leaned.lean)).toBeGreaterThan(0.4);
  expect(ride(3, { ...leaned, gear: 0 }, LEANED).state).toMatchObject({ crashes: 1, fall: "rear" });
  const saved = ride(1, { ...leaned, gear: 0 }, LEANED).state;
  expect(ride(3, saved, { ...LEANED, isClutchIn: true }).state.crashes).toBe(0);
  for (const gear of [2, 3]) {
    expect(ride(3, { ...leaned, gear }, LEANED).state.crashes).toBe(0);
    expect(ride(3, { ...leaned, gear }, { ...LEANED, frontBrake: 1, rearBrake: 1 }).state.crashes).toBe(0);
  }
});

test("shutting the throttle at full lean on a wet road slides in a fitting gear, and never drops the bike", () => {
  const road = plainRoad({ grip: GRIP.wet });
  const leaned = ride(1.5, rolling(90, 4), { steer: 1, throttle: 0.3 }, { road }).state;
  expect(leaned.crashes).toBe(0);
  for (const gear of [3, 4, 5]) {
    const { state, rearSlide } = ride(3, { ...leaned, gear }, { steer: 1 }, { road });
    expect(state.crashes).toBe(0);
    expect(rearSlide).toBeGreaterThan(0);
    expect(rearSlide).toBeLessThan(0.5);
  }
});

test("pulling the clutch lets a dragged tyre turn again", () => {
  const dragged = ride(0.5, rolling(60, 0)).state;
  expect(dragged.rearLock).toBeGreaterThan(0);
  expect(ride(0.5, dragged, { isClutchIn: true }).state.rearLock).toBe(0);
});

test("a bike without a clutch ignores the lever", () => {
  for (const id of ["matic", "kilat", "sepeda"]) {
    const { tuning } = BIKES.get(id);
    const { gearLever: _, ...untouched } = ride(5, {}, { throttle: 1, gearLever: 1 }, { tuning }).state;
    expect(ride(5, {}, { throttle: 1, gearLever: undefined }, { tuning }).state).toMatchObject(untouched);
  }
});
