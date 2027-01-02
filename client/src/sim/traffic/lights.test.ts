import { expect, test } from "vitest";
import { lightAt, SIGNAL_CYCLE } from "./lights";

test("the lights go green, yellow, red and round again", () => {
  expect([0, 11.9, 12, 15, 29.9].map(lightAt)).toEqual(["green", "green", "yellow", "red", "red"]);
  expect(lightAt(1000 * SIGNAL_CYCLE + 13)).toBe("yellow");
});
