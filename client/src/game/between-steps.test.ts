import { expect, test } from "vitest";
import { startingState, STEP_SECONDS } from "../sim/ride/bike";
import { betweenSteps } from "./between-steps";

const riding = (s: number) => ({ ...startingState(s), speed: 24 });

test("the drawn bike moves as evenly as the frames, not in whole steps", () => {
  let [before, last, leftover, shown] = [riding(100), riding(100), 0, 100];
  const speeds: number[] = [];
  for (const frame of [0.033, 0.034, 0.0333, 0.031, 0.036, 0.033, 0.017, 0.05, 0.0333]) {
    leftover += frame;
    while (leftover >= STEP_SECONDS) {
      [before, last] = [last, riding(last.s + 24 * STEP_SECONDS)];
      leftover -= STEP_SECONDS;
    }
    const { s } = betweenSteps(before, last, leftover / STEP_SECONDS);
    speeds.push((s - shown) / frame);
    shown = s;
  }
  for (const speed of speeds.slice(1)) expect(speed).toBeCloseTo(24, 6);
});

test("a bike that was put somewhere else is drawn there at once", () => {
  expect(betweenSteps(riding(900), riding(6), 0.1).s).toBe(6);
});
