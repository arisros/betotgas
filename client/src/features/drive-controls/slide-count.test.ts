import { expect, test } from "vitest";
import { SlideCount } from "./slide-count";

test("a tap that barely moves does not count", () => {
  const count = new SlideCount();
  count.land(100);
  count.moveTo(105);
  count.lift();
  expect(count.slides).toBe(0);
});

test("one touch counts once, however far it slides", () => {
  const count = new SlideCount();
  count.land(100);
  for (const x of [120, 160, 90, 40]) count.moveTo(x);
  expect(count.slides).toBe(1);
  count.lift();
  count.land(50);
  count.moveTo(20);
  expect(count.slides).toBe(2);
});

test("moving without a finger down does not count", () => {
  const count = new SlideCount();
  count.moveTo(100);
  count.land(100);
  count.lift();
  count.moveTo(200);
  expect(count.slides).toBe(0);
});
