import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad } from "../road/road";
import { autopilotInput } from "./autopilot";
import { startingState, step, STEP_SECONDS, type RideInput, type RideState } from "./bike";
import { fullDrive, hasClutch } from "./engine";
import { telemetryOf } from "./telemetry";
import type { BikeTuning } from "./tuning";

const TOP_SPEED = 27;
const tuning: BikeTuning = {
  ...BIKES.get("matic").tuning, isElectric: true, maxDrive: 4, power: 40, engineBrake: 0.9, gearSpeeds: [TOP_SPEED], idleShare: 0, clutchSpeed: 0,
};
const roads = ROUTES.all.map(createRoad);
const flatRoad = {
  ...roads[0]!, length: 100_000, bumpHeight: () => 0, surfaceAt: () => "dry" as const, gripAt: () => 1, steadyGripAt: () => 1,
  at: () => ({ x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0 }),
};
const coast: RideInput = { throttle: 0, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };

function rideFor(seconds: number, from: Partial<RideState>, throttle: number): RideState {
  let state = { ...startingState(), ...from };
  for (let time = 0; time < seconds; time += STEP_SECONDS) state = step(state, { ...coast, throttle }, flatRoad, tuning);
  return state;
}

test("the motor pulls hardest from a standstill and is spent at its top speed", () => {
  const pulls = Array.from({ length: TOP_SPEED + 4 }, (_, speed) => fullDrive(speed, tuning));
  expect(pulls[0]).toBe(tuning.maxDrive);
  expect(pulls).toEqual([...pulls].sort((a, b) => b - a));
  expect(pulls[TOP_SPEED]).toBe(0);
  expect(rideFor(60, {}, 1).speed).toBeGreaterThan(TOP_SPEED * 0.85);
  expect(rideFor(60, {}, 1).speed).toBeLessThan(TOP_SPEED);
});

test("it answers at once from a standstill, without a clutch or a gear", () => {
  expect(rideFor(0.5, {}, 1).speed).toBeGreaterThan(1.5);
  expect(hasClutch(tuning)).toBe(false);
  let state = startingState();
  for (let time = 0; time < 20; time += STEP_SECONDS) {
    state = step(state, { ...coast, throttle: 1, isClutchIn: true }, flatRoad, tuning);
    expect([state.gear, state.shift, state.clutch]).toEqual([0, 0, 0]);
  }
});

test("the motor turns with the wheel and stands still with the bike", () => {
  expect(rideFor(0.2, { speed: TOP_SPEED / 2 }, 0.5).engineSpeed).toBeCloseTo(0.5, 1);
  const still = rideFor(5, {}, 0);
  expect([still.speed, still.engineSpeed]).toEqual([0, 0]);
});

test("with the throttle shut it brakes gently and rolls to a soft stop", () => {
  const lostAt = (speed: number) => speed - rideFor(1, { speed }, 0).speed;
  expect(lostAt(14)).toBeGreaterThan(0.8);
  expect(lostAt(14)).toBeLessThan(2);
  expect(lostAt(2)).toBeLessThan(lostAt(14));
  expect(telemetryOf({ ...startingState(), speed: 14 }, coast, flatRoad, tuning).engineBraking).toBe(1);
  expect(telemetryOf(startingState(), coast, flatRoad, tuning).engineBraking).toBe(0);
});

test.each(roads)("it climbs the steepest part of $route.id from a standstill", (road) => {
  let steepest = 20;
  for (let s = 20; s < road.length - 100; s += 5) if (road.at(s).grade > road.at(steepest).grade) steepest = s;
  let state = startingState(steepest);
  for (let time = 0; time < 4; time += STEP_SECONDS) state = step(state, { ...autopilotInput(state, road, tuning), throttle: 1 }, road, tuning);
  expect(state.speed).toBeGreaterThan(4);
});

test.each(roads)("the autopilot finishes $route.id without a fall", (road) => {
  let state = startingState();
  for (let count = 0; count < 15 * 60 * 120 && !state.finished; count++) state = step(state, autopilotInput(state, road, tuning), road, tuning);
  expect(state).toMatchObject({ finished: true, crashes: 0 });
}, 20_000);
