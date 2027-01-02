import { expect, test } from "vitest";
import { Presence } from "./presence";

test("a rider counts from the moment their phone says so until it says otherwise", () => {
  const presence = new Presence();
  presence.hear(true, 2);
  presence.hear("yes", 3);
  expect([...presence.riders(0, false)]).toEqual([2]);
  expect([...presence.riders(0, true)].sort()).toEqual([0, 2]);
  presence.hear(false, 2);
  expect(presence.riders(0, false).size).toBe(0);
});

test("a new rider does not inherit the mark of the one who had their id", () => {
  const presence = new Presence();
  presence.hear(true, 1);
  presence.keepOnly([{ id: 0 }]);
  presence.keepOnly([{ id: 0 }, { id: 1 }]);
  expect(presence.riders(0, false).size).toBe(0);
});
