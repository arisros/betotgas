import { expect, test } from "vitest";
import { Suspension, type Springs } from "./suspension";

const PARKED: Springs = { frontHeight: 0, rearHeight: 0, frontRoad: 0, rearRoad: 0, wheelie: 0, isFallen: false };
const WHEELBASE = 1.32;

function settle(springs: Partial<Springs>, seconds = 2, suspension = new Suspension(WHEELBASE)) {
  for (let time = 0; time < seconds; time += 1 / 60) suspension.update({ ...PARKED, ...springs }, 1 / 60);
  return suspension.travel;
}

test("braking presses the fork in visibly and stretches the rear", () => {
  const { frontAxle, rearAxle } = settle({ frontHeight: -0.034, rearHeight: 0.02 });
  expect(frontAxle).toBeGreaterThan(0.055);
  expect(rearAxle).toBeLessThan(-0.025);
});

test("both wheels stay on the road however the springs move", () => {
  for (const springs of [{}, { frontHeight: -0.05 }, { frontRoad: 0.08, rearRoad: -0.1 }, { frontHeight: 0.2, rearHeight: -0.2 }]) {
    const { frontAxle, rearAxle, frontBody, rearBody, frontTyre, rearTyre } = settle(springs);
    const { frontHeight, rearHeight, frontRoad, rearRoad } = { ...PARKED, ...springs };
    expect(frontHeight + frontBody + frontAxle + frontTyre).toBeCloseTo(frontRoad);
    expect(rearHeight + rearBody + rearAxle + rearTyre).toBeCloseTo(rearRoad);
    expect(Math.max(Math.abs(frontAxle), Math.abs(rearAxle))).toBeLessThanOrEqual(0.1);
  }
});

test("in a wheelie the front hangs down before it leaves the road, and the rear squats on a flatter tyre", () => {
  const starting = { ...settle({ wheelie: 0.03 }) };
  expect(starting.frontAxle).toBeCloseTo(-WHEELBASE * Math.sin(0.03));
  const parked = { ...settle({}) };
  const up = settle({ wheelie: 0.6 });
  expect(up.frontAxle).toBeCloseTo(-0.06);
  expect(up.frontTyre).toBe(0);
  expect(up.rearAxle).toBeGreaterThan(0.04);
  expect(up.rearTyre).toBeGreaterThan(parked.rearTyre + 0.01);
});

test("long springs move further than usual over the same bump, and both wheels stay on the road", () => {
  const bump = { frontRoad: 0.08, rearRoad: 0.08 };
  const usual = { ...settle(bump) };
  const long = settle(bump, 2, new Suspension(WHEELBASE, { travel: 1.6 }));
  expect(usual.frontAxle).toBeLessThanOrEqual(0.1);
  expect(long.frontAxle).toBeGreaterThan(0.12);
  expect(long.rearAxle).toBeGreaterThan(0.12);
  expect(long.frontBody + long.frontAxle + long.frontTyre).toBeCloseTo(bump.frontRoad);
  expect(long.rearBody + long.rearAxle + long.rearTyre).toBeCloseTo(bump.rearRoad);
});

test("the rear sinks past its rest and comes back, at any frame rate", () => {
  for (const frame of [1 / 120, 1 / 30]) {
    const suspension = new Suspension(WHEELBASE);
    let deepest = 0;
    for (let time = 0; time < 2; time += frame) {
      suspension.update({ ...PARKED, wheelie: 0.6 }, frame);
      deepest = Math.max(deepest, suspension.travel.rearAxle);
    }
    expect(deepest).toBeGreaterThan(suspension.travel.rearAxle + 0.005);
    expect(suspension.travel.rearAxle).toBeCloseTo(0.05, 2);
  }
});
