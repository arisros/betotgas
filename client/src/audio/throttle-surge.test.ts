import { expect, test } from "vitest";
import { ThrottleSurge } from "./throttle-surge";

test("a throttle that snaps open roars and then settles", () => {
  const surge = new ThrottleSurge();
  expect(surge.update(0, 10)).toBe(1);
  expect(surge.update(1, 10.02)).toBeGreaterThan(1.4);
  let level = 0;
  for (let now = 10.04; now < 12.5; now += 0.02) level = surge.update(1, now);
  expect(level).toBeCloseTo(1, 1);
});

test("a throttle that shuts never makes the engine louder", () => {
  const surge = new ThrottleSurge();
  for (let now = 10; now < 13; now += 0.02) surge.update(1, now);
  expect(surge.update(0, 13.02)).toBe(1);
});
