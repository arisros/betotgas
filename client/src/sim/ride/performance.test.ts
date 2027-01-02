import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad } from "../road/road";
import { startingState, step, STEP_SECONDS } from "./bike";
import { performanceOf } from "./performance";

const flatRoad = {
  ...createRoad(ROUTES.get("bukit-kopi")),
  length: 100_000,
  at: () => ({ x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0 }),
  advance: (s: number, metres: number) => s + metres,
  bumpHeight: () => 0,
  gripAt: () => 1,
  steadyGripAt: () => 1,
};
const fullThrottle = { throttle: 1, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };

test.each(BIKES.all.map(({ id }) => id))("the menu promises what the %s does on a flat road", (id) => {
  const { tuning } = BIKES.get(id);
  const promised = performanceOf(tuning);
  let state = startingState();
  let fastest = 0;
  let secondsToHundred: number | null = null;
  for (let seconds = 0; seconds < 90; seconds += STEP_SECONDS) {
    state = step(state, fullThrottle, flatRoad, tuning);
    fastest = Math.max(fastest, state.speed);
    if (state.speed * 3.6 >= 100) secondsToHundred ??= seconds;
  }
  expect(state.crashes).toBe(0);
  expect(Math.abs(promised.topSpeed - fastest) * 3.6).toBeLessThan(2);
  expect(promised.secondsToHundred === null).toBe(secondsToHundred === null);
  expect(Math.abs((promised.secondsToHundred ?? 0) - (secondsToHundred ?? 0))).toBeLessThan(0.5);
});

test("the race bike is at least 1.75 times as fast as any other, and steady flat out", () => {
  const { tuning } = BIKES.get("elang");
  const { topSpeed } = performanceOf(tuning);
  const others = BIKES.all.filter(({ id }) => id !== "elang").map((bike) => performanceOf(bike.tuning).topSpeed);
  expect(topSpeed).toBeGreaterThan(Math.max(...others) * 1.75);

  const { bumpHeight, gripAt, steadyGripAt } = createRoad(ROUTES.get("mandalika"));
  const circuit = { ...flatRoad, bumpHeight, gripAt, steadyGripAt };
  let onBumps = { ...startingState(), speed: topSpeed };
  let flicked = { ...startingState(), speed: topSpeed };
  for (let seconds = 0; seconds < 20; seconds += STEP_SECONDS) {
    onBumps = { ...step(onBumps, fullThrottle, circuit, tuning), d: 0, heading: 0 };
    const steer = Math.floor(seconds / 0.75) % 2 ? 1 : -1;
    flicked = { ...step(flicked, { ...fullThrottle, steer }, flatRoad, tuning), d: 0, heading: 0 };
  }
  expect(onBumps.crashes).toBe(0);
  expect(flicked.crashes).toBe(0);
});
