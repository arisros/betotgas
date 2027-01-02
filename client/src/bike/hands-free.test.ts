import { expect, test } from "vitest";
import { HandsFree, type HandsFreeRide } from "./hands-free";

const STRAIGHT: HandsFreeRide = { speed: 12, steer: 0, lean: 0, isBraking: false, isFallen: false };

function after(seconds: number, ride: Partial<HandsFreeRide>, hands = new HandsFree()): HandsFree {
  for (let time = 0; time < seconds; time += 1 / 60) hands.update({ ...STRAIGHT, ...ride }, 1 / 60);
  return hands;
}

test("the hands leave the bars on a straight, but not at once", () => {
  expect(after(0.25, {}).share).toBe(0);
  expect(after(1, {}).share).toBe(1);
});

test.each<Partial<HandsFreeRide>>([{ steer: 0.3 }, { steer: -0.3 }, { lean: 0.3 }, { isBraking: true }, { isFallen: true }, { speed: 0 }])(
  "the hands are back on the bars within a moment with %o", (ride) => {
    expect(after(0.2, ride, after(1, {})).share).toBe(0);
  });

test("the hands stay on the bars between two quick bends", () => {
  const hands = after(0.5, { steer: 0.5 });
  expect(after(0.25, {}, hands).share).toBe(0);
  expect(after(0.5, { steer: -0.5 }, hands).share).toBe(0);
});
