import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad } from "../road/road";
import { startingState, step, STEP_SECONDS, type RideInput, type RideState } from "./bike";
import { gearedEngineSpeed } from "./engine";
import { telemetryOf } from "./telemetry";

const manual = BIKES.get("adventure").tuning;
const scooter = BIKES.get("matic").tuning;
const flatRoad = {
  ...createRoad(ROUTES.get("bukit-kopi")),
  length: 100_000,
  at: () => ({ x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0 }),
  bumpHeight: () => 0,
  surfaceAt: () => "dry" as const,
  gripAt: () => 1,
  steadyGripAt: () => 1,
};
const coast: RideInput = { throttle: 0, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };
const rolling = (speed: number): RideState => ({ ...startingState(), speed: speed / 3.6, engineSpeed: 0.3 });

function rideFor(seconds: number, state: RideState, input: Partial<RideInput>, tuning = manual): RideState {
  for (let time = 0; time < seconds; time += STEP_SECONDS) state = step(state, { ...coast, ...input }, flatRoad, tuning);
  return state;
}

/** Revs the engine with the clutch in, lets the clutch go and returns the highest the front gets. */
function popClutch(speed: number, throttle: number, tuning = manual): number {
  let state = rideFor(0.8, rolling(speed), { throttle, isClutchIn: true }, tuning);
  let highest = 0;
  for (let time = 0; time < 0.5; time += STEP_SECONDS) {
    state = step(state, { ...coast, throttle }, flatRoad, tuning);
    highest = Math.max(highest, state.wheelie);
  }
  return highest;
}

test("with the clutch in, the throttle revs the engine and does not drive the bike", () => {
  const before = rolling(20);
  const revving = rideFor(0.8, before, { throttle: 1, isClutchIn: true });
  expect(revving.engineSpeed).toBeGreaterThan(0.95);
  expect(revving.speed).toBeLessThan(before.speed);
  expect(revving).toMatchObject({ wheelie: 0, clutch: 1 });
  expect(rideFor(1.5, revving, { isClutchIn: true }).engineSpeed).toBeLessThan(0.1);
});

test("the engine is heard under load while it revs, and not braking", () => {
  const input = { ...coast, throttle: 1, isClutchIn: true };
  const state = rideFor(0.8, rolling(30), input);
  expect(telemetryOf(state, input, flatRoad, manual)).toMatchObject({ engineLoad: 1, engineBraking: 0 });
});

test("letting the clutch go at high revs lifts the front, and more revs lift it further", () => {
  const gentle = popClutch(20, 0.75);
  const hard = popClutch(20, 1);
  expect(gentle).toBeGreaterThan(0.1);
  expect(hard).toBeGreaterThan(gentle + 0.15);
  expect(hard).toBeLessThan(manual.wheelieLimit);
});

/** Made up to compare engines. No bike in the game uses them. */
const biggerBikes = {
  quarterLitre: { ...manual, maxDrive: 5.5, power: 114, gearSpeeds: [14, 21, 28, 34, 40, 46] },
  litre: { ...manual, maxDrive: 11.5, power: 520, gearSpeeds: [38, 50, 60, 70, 78, 85] },
};

test("a clutch wheelie gets harder with speed and ends near 60 km/h, with no dead spot between the gears", () => {
  const speeds = Array.from({ length: 11 }, (_, index) => 15 + index * 4);
  const heights = speeds.map((speed) => popClutch(speed, 1));
  heights.forEach((height, index) => {
    expect(height, `${speeds[index]} km/h`).toBeGreaterThan(0.08);
    if (index > 0) expect(height, `${speeds[index]} km/h`).toBeLessThan(heights[index - 1]! + 0.02);
  });
  expect(popClutch(68, 1)).toBe(0);
});

test("a stronger engine lifts the front further and at higher speed", () => {
  const { quarterLitre, litre } = biggerBikes;
  expect(popClutch(40, 1, quarterLitre)).toBeGreaterThan(popClutch(40, 1) + 0.1);
  expect(popClutch(80, 1, quarterLitre)).toBeGreaterThan(0.1);
  expect(popClutch(130, 1, litre)).toBeGreaterThan(0.1);
  for (const bike of [quarterLitre, litre]) expect(popClutch(20, 1, bike)).toBeLessThan(bike.wheelieLimit);
});

test("only a big engine lifts the front on the throttle alone, and half the throttle keeps it down", () => {
  const { quarterLitre, litre } = biggerBikes;
  expect(rideFor(0.8, rolling(40), { throttle: 1 }, litre).wheelie).toBeGreaterThan(0.15);
  expect(rideFor(2, rolling(40), { throttle: 0.5 }, litre).wheelie).toBe(0);
  expect(rideFor(2, rolling(40), { throttle: 1 }, quarterLitre).wheelie).toBe(0);
});

test("low revs, high speed and the throttle alone keep the front down", () => {
  expect(popClutch(20, 0.35)).toBe(0);
  expect(popClutch(90, 1)).toBe(0);
  expect(rideFor(3, rolling(20), { throttle: 1 }).wheelie).toBe(0);
});

test("the engine falls to the road speed within a third of a second after the clutch bites", () => {
  const revving = rideFor(0.8, rolling(30), { throttle: 1, isClutchIn: true });
  const after = rideFor(0.33, revving, { throttle: 1 });
  expect(after.engineSpeed).toBeLessThan(revving.engineSpeed - 0.15);
  expect(Math.abs(after.engineSpeed - gearedEngineSpeed(after.gear, after.speed, manual))).toBeLessThan(0.05);
});

test("the throttle holds a clutch wheelie, the rear brake drops it and too much throttle flips it", () => {
  const popped = rideFor(0.2, rideFor(0.8, rolling(20), { throttle: 1, isClutchIn: true }), { throttle: 1 });
  let held = popped;
  let secondsUp = 0;
  for (let time = 0; time < 5; time += STEP_SECONDS) {
    held = step(held, { ...coast, throttle: held.wheelie < 0.6 ? 1 : 0 }, flatRoad, manual);
    if (held.wheelie > 0.2) secondsUp += STEP_SECONDS;
  }
  expect(held.crashes).toBe(0);
  expect(secondsUp).toBeGreaterThan(4);
  expect(rideFor(0.6, popped, { rearBrake: 1 })).toMatchObject({ wheelie: 0, crashes: 0 });
  expect(rideFor(3, popped, { throttle: 1 }).crashes).toBe(1);
});

test("blipping the throttle does not pull the clutch or change gear, at any speed", () => {
  for (const speed of [8, 15, 35, 50, 70]) {
    let state = rideFor(1.5, { ...rolling(speed), effort: 1 }, { throttle: 0.5 });
    let shifts = 0;
    for (let time = 0; time < 4; time += STEP_SECONDS) {
      const next = step(state, { ...coast, throttle: time % 0.8 < 0.4 ? 1 : 0 }, flatRoad, manual);
      if (next.gear !== state.gear) shifts++;
      if (next.gear === state.gear && next.shift === 0) expect(next.clutch, `${speed} km/h`).toBeLessThanOrEqual(state.clutch);
      state = next;
    }
    expect(shifts, `${speed} km/h`).toBeLessThanOrEqual(2);
  }
});

test("the front also lifts from a standstill", () => {
  expect(popClutch(0, 1)).toBeGreaterThan(0.2);
});

test("the finish puts the front down, also when the clutch is still in", () => {
  const revving = rideFor(0.8, rolling(20), { throttle: 1, isClutchIn: true });
  const popped = rideFor(0.2, revving, { throttle: 1 });
  const rollOut = { throttle: 0.6 };
  expect(rideFor(0.1, { ...revving, finished: true }, rollOut).wheelie).toBe(0);
  expect(popped.wheelie).toBeGreaterThan(0.1);
  expect(rideFor(1, { ...popped, finished: true }, rollOut)).toMatchObject({ wheelie: 0, crashes: 0 });
});

test("a scooter has no clutch to pull", () => {
  expect(rideFor(2, rolling(20), { throttle: 1, isClutchIn: true }, scooter)).toEqual(rideFor(2, rolling(20), { throttle: 1 }, scooter));
});

test("a bicycle changes gear without a clutch, and only lifts its front when asked", () => {
  const bicycle = BIKES.get("sepeda").tuning;
  const ridden = rideFor(12, startingState(), { throttle: 1 }, bicycle);
  const pulled = rideFor(12, startingState(), { throttle: 1, isClutchIn: true }, bicycle);
  expect(ridden.gear).toBeGreaterThan(2);
  expect(pulled).toEqual(ridden);
  expect(ridden).toMatchObject({ isClutchIn: false, clutch: 0, wheelie: 0 });
});
