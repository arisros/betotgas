import { expect, test } from "vitest";
import { GearPedal } from "./gear-pedal";

/** The presses that physics sees at a frame rate, each counted once. */
function pressesSeen(pedal: GearPedal, framesPerSecond: number, seconds = 1): number[] {
  const seen: number[] = [];
  let before = 0;
  for (let time = 0; time < seconds; time += 1 / framesPerSecond) {
    const lever = pedal.read(1 / framesPerSecond);
    if (lever !== 0 && lever !== before) seen.push(lever);
    before = lever;
  }
  return seen;
}

test.each([20, 60, 144])("every quick tap is one press at %i frames a second", (framesPerSecond) => {
  const pedal = new GearPedal();
  for (const way of [-1, -1, 1] as const) pedal.press(way);
  expect(pressesSeen(pedal, framesPerSecond)).toEqual([-1, -1, 1]);
  expect(pressesSeen(pedal, framesPerSecond)).toEqual([]);
});

test("a press lasts longer than a physics step on a fast screen", () => {
  const pedal = new GearPedal();
  pedal.press(1);
  expect([pedal.read(1 / 144), pedal.read(1 / 144), pedal.read(1 / 144)]).toEqual([1, 1, 1]);
});

test("letting go forgets the taps that wait", () => {
  const pedal = new GearPedal();
  pedal.press(1);
  pedal.release();
  expect(pressesSeen(pedal, 60)).toEqual([]);
});
