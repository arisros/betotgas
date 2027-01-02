import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad } from "../road/road";
import { gearedEngineSpeed, gearPedal, isShiftingUp, nextGear } from "./engine";
import { startingState, step, STEP_SECONDS, type RideInput, type RideState } from "./bike";

const { tuning } = BIKES.get("matic");
const road = createRoad(ROUTES.get("bukit-kopi"));
const roadWithGrade = (grade: number) => ({
  ...road,
  length: 100_000,
  at: () => ({ x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade }),
  bumpHeight: () => 0,
  surfaceAt: () => "dry" as const,
  gripAt: () => 1,
  steadyGripAt: () => 1,
});
const coast: RideInput = { throttle: 0, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };
const kmh = (value: number) => value / 3.6;

function rideFor(seconds: number, from: Partial<RideState>, throttle: number, grade = 0, bike = tuning): RideState {
  let state = { ...startingState(), ...from };
  for (let time = 0; time < seconds; time += STEP_SECONDS) {
    state = step(state, { ...coast, throttle }, roadWithGrade(grade), bike);
  }
  return state;
}

/** Metres per second lost each second, on top of what the slope does. */
function heldBack(engineSpeed: number, grade = 0): number {
  const before = { speed: kmh(50), engineSpeed };
  const after = rideFor(0.1, before, 0, grade);
  return (before.speed - after.speed) / 0.1 - 9.81 * (1 + 0.6 * Math.min(before.speed / 10, 1)) * grade;
}

test("the gearbox holds the engine at one speed while the bike gains road speed", () => {
  const early = rideFor(4, {}, 1);
  const late = rideFor(8, {}, 1);
  expect(late.speed).toBeGreaterThan(early.speed * 1.4);
  expect(Math.abs(late.engineSpeed - early.engineSpeed)).toBeLessThan(0.03);
});

test("a gentle throttle cruises at a lower engine speed than a full one", () => {
  const rolling = { speed: kmh(45), engineSpeed: 0.4 };
  expect(rideFor(1.5, rolling, 0.25).engineSpeed).toBeLessThan(0.45);
  expect(rideFor(1.5, rolling, 1).engineSpeed).toBeGreaterThan(0.75);
});

test("closing the throttle at 50 km/h slows the bike by about 1 m/s every second, and more just after a hard pull", () => {
  const settled = heldBack(0.37);
  const afterPull = heldBack(0.85);
  expect(settled).toBeGreaterThan(0.9);
  expect(settled).toBeLessThan(1.8);
  expect(afterPull).toBeGreaterThan(settled + 0.7);
});

test("engine braking is stronger on a descent", () => {
  const flat = rideFor(3, { speed: kmh(40), engineSpeed: 0.4 }, 0, 0);
  const descent = rideFor(3, { speed: kmh(40), engineSpeed: 0.4 }, 0, -0.1);
  expect(descent.engineSpeed).toBeGreaterThan(flat.engineSpeed + 0.1);
});

test("the clutch lets go at walking pace, so the bike rolls to a stop with the engine idling", () => {
  const slow = rideFor(1, { speed: 2.5, engineSpeed: 0.2 }, 0);
  expect(slow.speed).toBeGreaterThan(2.2);
  expect(slow.engineSpeed).toBe(0);
});

test("engine speed stays between idle and the limiter", () => {
  let state = startingState();
  for (let tick = 0; tick < 20_000; tick++) {
    const throttle = Math.sin(tick / 90) > 0 ? 1 : 0;
    state = step(state, { ...coast, throttle }, roadWithGrade(Math.sin(tick / 700) * 0.15), tuning);
    if (!(state.engineSpeed >= 0 && state.engineSpeed <= 1)) throw new Error(`${state.engineSpeed} at ${tick}`);
  }
});

const manual = BIKES.get("adventure").tuning;

test("a manual bike shifts up one gear at a time, and the engine drops at every shift", () => {
  let state = startingState();
  const gears = [0];
  for (let time = 0; time < 25; time += STEP_SECONDS) {
    const before = state;
    state = step(state, { ...coast, throttle: 1 }, roadWithGrade(0), manual);
    if (state.gear === before.gear) continue;
    gears.push(state.gear);
    expect(before.engineSpeed).toBeGreaterThan(0.8);
    expect(gearedEngineSpeed(state.gear, state.speed, manual)).toBeLessThan(before.engineSpeed - 0.08);
  }
  expect(gears).toEqual(gears.map((_, index) => index));
  expect(state.gear).toBeGreaterThanOrEqual(4);
});

/** The clutch and the gear pedal over a ride, one reading for each step. */
function watchControls(seconds: number, from: Partial<RideState>, input: Partial<RideInput>, bike = manual) {
  let state: RideState = { ...startingState(), ...from };
  const readings = [];
  for (let time = 0; time < seconds; time += STEP_SECONDS) {
    const { gear } = state;
    state = step(state, { ...coast, ...input }, roadWithGrade(0), bike);
    readings.push({ gearChange: state.gear - gear, clutch: state.clutch, pedal: gearPedal(state.shift) });
  }
  return readings;
}

test("the clutch is pulled for every gear and let out again, and the foot lifts the pedal", () => {
  const readings = watchControls(12, {}, { throttle: 1 });
  const shifts = readings.flatMap(({ gearChange }, index) => (gearChange > 0 ? [index] : []));
  expect(shifts.length).toBeGreaterThanOrEqual(2);
  for (const shift of shifts) {
    const during = readings.slice(shift, shift + 0.4 / STEP_SECONDS);
    expect(Math.max(...during.map(({ clutch }) => clutch))).toBeCloseTo(1);
    expect(Math.max(...during.map(({ pedal }) => pedal))).toBeGreaterThan(0.95);
    expect(during.at(-1)).toMatchObject({ clutch: 0 });
    expect(during.at(-1)!.pedal).toBeCloseTo(0);
  }
});

test("slowing down presses the pedal, and the clutch stays in at a standstill", () => {
  const readings = watchControls(8, { speed: 20, gear: 5, engineSpeed: 0.42 }, { frontBrake: 0.6 });
  expect(Math.min(...readings.map(({ pedal }) => pedal))).toBeLessThan(-0.95);
  expect(Math.max(...readings.map(({ pedal }) => pedal))).toBeLessThan(0.01);
  expect(readings.at(-1)!.clutch).toBe(1);
});

test("a scooter has no clutch lever and no gear pedal", () => {
  for (const { clutch, pedal } of watchControls(8, {}, { throttle: 1 }, tuning)) expect([clutch, Math.abs(pedal)]).toEqual([0, 0]);
});

test("a manual bike never shifts back and forth at a steady speed", () => {
  for (const throttle of [0, 0.3, 0.6, 1]) {
    for (let speed = 1; speed < 38; speed += 0.5) {
      let gear = 0;
      for (let shift = 0; shift < 6; shift++) gear = nextGear(gear, throttle, speed, manual);
      expect(nextGear(gear, throttle, speed, manual), `${speed} m/s at throttle ${throttle}`).toBe(gear);
    }
  }
});

test("a manual bike comes back to first gear when it stops", () => {
  let state = rideFor(12, {}, 1, 0, manual);
  while (state.speed > 0.5) state = step(state, { ...coast, frontBrake: 0.5 }, roadWithGrade(0), manual);
  expect(state.gear).toBe(0);
});

test("between shifts the engine speed of a manual bike follows the road speed exactly", () => {
  let state = startingState();
  let shiftingSteps = 0;
  let steps = 0;
  for (let time = 0; time < 20; time += STEP_SECONDS) {
    const { speed } = state;
    state = step(state, { ...coast, throttle: 1 }, roadWithGrade(0), manual);
    if (state.gear === 0) continue;
    steps++;
    if (isShiftingUp(state.engineSpeed, state.gear, speed, manual)) shiftingSteps++;
    else expect(Math.abs(state.engineSpeed - gearedEngineSpeed(state.gear, speed, manual))).toBeLessThan(0.031);
  }
  expect(shiftingSteps / steps).toBeLessThan(0.1);
});

test("the sound and the gearbox agree on the idle and the limiter", () => {
  for (const { sound, tuning: { idleShare } } of BIKES.all) expect(idleShare).toBeCloseTo(sound.idleRpm / sound.limiterRpm, 2);
});

test("lets a hill be felt: the bike runs away downhill and loses speed uphill", () => {
  const coasting = (grade: number) => rideFor(3, { speed: 12 }, 0, grade).speed;
  expect(coasting(-0.1)).toBeGreaterThan(coasting(0) + 3);
  expect(coasting(0.1)).toBeLessThan(coasting(0) - 3);
});
