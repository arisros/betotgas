import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad } from "../road/road";
import { startingState, step, STEP_SECONDS, type RideInput, type RideState } from "./bike";

const climb = {
  ...createRoad(ROUTES.get("bukit-kopi")),
  length: 100_000,
  at: () => ({ x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0.05 }),
  bumpHeight: () => 0,
  surfaceAt: () => "dry" as const,
  gripAt: () => 1,
  steadyGripAt: () => 1,
};
const seated: RideInput = { throttle: 1, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };
const sprint: RideInput = { ...seated, isStanding: true };

function rideFor(seconds: number, state: RideState, input: RideInput, bike = "sepeda"): RideState {
  for (let time = 0; time < seconds; time += STEP_SECONDS) state = step(state, input, climb, BIKES.get(bike).tuning);
  return state;
}

test("a cyclist who stands on the pedals climbs much faster, until they are out of breath", () => {
  const cruising = rideFor(40, startingState(), seated);
  const sprinting = rideFor(9, cruising, sprint);
  expect(sprinting.speed).toBeGreaterThan(cruising.speed * 1.25);
  const spent = rideFor(40, sprinting, sprint);
  expect(spent.breath).toBe(0);
  expect(spent.speed).toBeLessThan(cruising.speed * 1.02);
});

test("a seated cyclist gets their breath back", () => {
  const spent = { ...startingState(), breath: 0 };
  expect(rideFor(20, spent, seated).breath).toBe(1);
});

test("standing up does not make a motorbike faster", () => {
  const [sitting, standing] = [seated, sprint].map((input) => rideFor(10, startingState(), input, "adventure"));
  expect(standing!.speed).toBeLessThanOrEqual(sitting!.speed);
  expect(standing!.breath).toBe(1);
});
