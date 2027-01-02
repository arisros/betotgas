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
