import { expect, test } from "vitest";
import { isLeftBehind, joinBehind, rearOf } from "./group";

const at = (along: number, speed = 15) => ({ along, speed });

test("finds the last rider of the group, and not another one who was left behind", () => {
  expect(rearOf([at(1900), at(2000), at(1800, 12), at(40)], at(0))).toEqual(at(1800, 12));
  expect(rearOf([at(500), at(3000)], at(0))).toEqual(at(3000));
  expect(rearOf([], at(0))).toBeNull();
});

test("leaves a rider alone who is in the largest group already", () => {
  expect(rearOf([at(1000), at(1400)], at(1000))).toBeNull();
  expect(rearOf([at(1400)], at(1000))).toEqual(at(1400));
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
  const joined = joinBehind(at(2000, 20), 0, 40);
  expect(joined.speed).toBe(20);
  expect(joined.along).toBeLessThan(1970);
  expect(joined.along).toBeGreaterThan(1950);
  expect(joinBehind(at(2000, 20), 1, 40).along).toBeLessThan(joined.along - 8);
  expect(joinBehind(at(2000, 0), 0, 40).speed).toBeGreaterThan(3);
});

test("puts a bicycle behind fast motorbikes no faster than it goes", () => {
  expect(joinBehind(at(2000, 33), 0, 19).speed).toBe(19);
});
