import { expect, test } from "vitest";
import { isLeftBehind, joinBehind, rearOf } from "./group";

const at = (along: number, speed = 15) => ({ along, speed });

test("finds the last rider of the group, and not another one who was left behind", () => {
  expect(rearOf([at(1900), at(2000), at(1800, 12), at(40)])).toEqual(at(1800, 12));
  expect(rearOf([at(500), at(3000)])).toEqual(at(3000));
  expect(rearOf([])).toBeNull();
});

test("offers a lift far behind only, and does not flicker at the edge", () => {
  expect(isLeftBehind(1000, at(1290), false)).toBe(false);
  expect(isLeftBehind(1000, at(1310), false)).toBe(true);
  expect(isLeftBehind(1000, at(1250), true)).toBe(true);
  expect(isLeftBehind(1000, at(1190), true)).toBe(false);
  expect(isLeftBehind(3000, at(1000), false)).toBe(false);
  expect(isLeftBehind(1000, null, true)).toBe(false);
});

test("joins behind the last rider at their speed, and never ahead of them", () => {
  const joined = joinBehind(at(2000, 20), 0);
  expect(joined.speed).toBe(20);
  expect(joined.along).toBeLessThan(1970);
  expect(joined.along).toBeGreaterThan(1950);
  expect(joinBehind(at(2000, 20), 1).along).toBeLessThan(joined.along - 8);
  expect(joinBehind(at(2000, 0), 0).speed).toBeGreaterThan(3);
});
