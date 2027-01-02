import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad } from "../road/road";
import { startingState, step, STEP_SECONDS, type RideInput, type RideState } from "./bike";
import type { BikeTuning } from "./tuning";

const ENGINE_BIKES = BIKES.all.filter(({ tuning }) => !tuning.isPedalled && !tuning.isElectric);
const GEARED_BIKES = ENGINE_BIKES.filter(({ tuning }) => !tuning.hasSteplessGearbox);
const adventure = BIKES.get("adventure").tuning;
const realRoad = createRoad(ROUTES.get("bukit-kopi"));
const coast: RideInput = { throttle: 0, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };
const kmh = (value: number) => value / 3.6;

const plainRoad = (grade = 0) => ({
  ...realRoad,
  length: 100_000,
  at: () => ({ x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade }),
  bumpHeight: () => 0,
  surfaceAt: () => "dry" as const,
  gripAt: () => 1,
  steadyGripAt: () => 1,
  edgeAt: () => 1000,
});

function rideFor(seconds: number, state: RideState, input: Partial<RideInput>, tuning: BikeTuning, grade = 0): RideState {
  for (let time = 0; time < seconds; time += STEP_SECONDS) state = step(state, { ...coast, ...input }, plainRoad(grade), tuning);
  return state;
}

/** Cruising in the gear that the bike picks by itself. */
const cruising = (speed: number, tuning: BikeTuning): RideState =>
  ({ ...rideFor(3, { ...startingState(), speed: kmh(speed), gear: tuning.gearSpeeds.length - 1 }, { throttle: 0.2 }, tuning), speed: kmh(speed) });

/** Brakes with both levers from half of the last gear's speed to less than a third, and keeps the highest revs of the way. */
function brake(lever: number, tuning: BikeTuning, { heat = 0, grade = 0 } = {}) {
  const fastest = tuning.gearSpeeds.at(-1)!;
  let state: RideState = { ...cruising(fastest * 0.5 * 3.6, tuning), frontHeat: heat, rearHeat: heat };
  if (tuning.hasSteplessGearbox) state.gear = 0;
  let revs = 0;
  for (let time = 0; time < 20 && state.speed > fastest * 0.3; time += STEP_SECONDS) {
    state = step(state, { ...coast, frontBrake: lever, rearBrake: lever }, plainRoad(grade), tuning);
    revs = Math.max(revs, state.engineSpeed);
  }
  return { state, revs };
}

test.each(ENGINE_BIKES)("a hard stop of $id revs the engine to help the brakes, and never past the limiter", ({ tuning }) => {
  const gentle = brake(0.2, tuning);
  const hard = brake(1, tuning);
  expect(hard.state.engineSpeed).toBeGreaterThan(gentle.state.engineSpeed + 0.1);
  expect(hard.revs).toBeLessThan(0.95);
  expect(hard.state.crashes).toBe(0);
});

test.each(GEARED_BIKES)("$id is in a lower gear after a hard stop than after a gentle one", ({ tuning }) => {
  expect(brake(1, tuning).state.gear).toBeLessThan(brake(0.2, tuning).state.gear);
});

test("the engine also helps when the brakes are hot or the hill is steep", () => {
  const gentle = brake(0.3, adventure);
  expect(brake(0.3, adventure, { heat: 1 }).revs).toBeGreaterThan(gentle.revs + 0.1);
  expect(brake(0.3, adventure, { grade: -0.1 }).revs).toBeGreaterThan(gentle.revs + 0.1);
});

test("letting the brakes go after a hard stop does not make the gearbox hunt", () => {
  let { state } = brake(1, adventure);
  const ways: number[] = [];
  for (let time = 0; time < 5; time += STEP_SECONDS) {
    const { gear } = state;
    state = step(state, { ...coast, throttle: 0.3 }, plainRoad(), adventure);
    if (state.gear !== gear) ways.push(Math.sign(state.gear - gear));
  }
  expect(ways.filter((way) => way < 0)).toEqual([]);
  expect(ways.length).toBeLessThanOrEqual(3);
});

test("gears picked by hand stay where they are in a hard stop", () => {
  const state = rideFor(0.8, { ...cruising(70, adventure), gear: 4 }, { frontBrake: 1, rearBrake: 1, gearLever: 0 }, adventure);
  expect(state.gear).toBe(4);
});
