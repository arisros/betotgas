import { expect, test } from "vitest";
import { convoyPlace } from "./convoy";

test("a friend beside the rider stands in the middle", () => {
  expect(convoyPlace(500, 500)).toBe(0.5);
});

test("a friend ahead stands to the right and one behind to the left", () => {
  expect(convoyPlace(500, 650)).toBeCloseTo(0.75);
  expect(convoyPlace(500, 350)).toBeCloseTo(0.25);
});

test("a friend far away stays at the end of the line", () => {
  expect(convoyPlace(500, 9000)).toBe(1);
  expect(convoyPlace(9000, 500)).toBe(0);
});
