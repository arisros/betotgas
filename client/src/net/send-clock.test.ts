import { expect, test } from "vitest";
import { FriendMotion } from "./friend-motion";
import { secondsSince, SendClock } from "./send-clock";

const TIMER_DELAYS = [0, 22, 4, 31, 0, 12, 28, 7, 33, 2, 18, 25, 0, 30, 9, 15, 27, 3, 20, 11];

test("states count as sent at even moments, though the timer runs late", () => {
  const clock = new SendClock();
  const ticks = TIMER_DELAYS.map((delay, index) => clock.next(index * 100 + delay));
  for (let index = 1; index < ticks.length; index++) {
    expect(ticks[index]!.intervals).toBe(1);
    expect(Math.abs(ticks[index]!.moment - ticks[index - 1]!.moment - 100)).toBeLessThan(4);
  }
});

test("a stall counts every interval that passed", () => {
  const clock = new SendClock();
  clock.next(0);
  expect(clock.next(400)).toEqual({ moment: 400, intervals: 4 });
});

test("a clock that stood still for long starts again", () => {
  const clock = new SendClock();
  clock.next(0);
  expect(clock.next(90_000)).toEqual({ moment: 90_000, intervals: 1 });
});

test("a steady rider sends even places, whichever frame they were last drawn in", () => {
  const clock = new SendClock();
  const places = TIMER_DELAYS.map((delay, index) => {
    const now = index * 100 + delay;
    const frame = Math.floor(now / 33.3) * 33.3;
    return frame * 0.025 + 25 * secondsSince(frame, clock.next(now).moment);
  });
  for (let index = 1; index < places.length; index++) {
    expect(Math.abs(places[index]! - places[index - 1]! - 2.5)).toBeLessThan(0.1);
  }
});

test("a frame from long ago does not send the rider far ahead", () => {
  expect(secondsSince(0, 60_000)).toBe(0.1);
});

test.each([300, 500, 700])("a phone that sends nothing for %i ms is not drawn ahead of itself after that", (stall) => {
  const [speed, delay] = [25, 50];
  const clock = new SendClock();
  let [sequence, friend, sentAt] = [0, null as FriendMotion | null, 0];
  for (let index = 0; index < 40; index++) {
    const { moment, intervals } = clock.next(sentAt);
    sequence += intervals;
    const state = { flags: 0, sequence, s: (moment * speed) / 1000, d: 0, heading: 0, speed, lean: 0, wheelie: 0, steer: 0, gesture: 0, engine: 0 };
    friend ??= new FriendMotion(state, sentAt + delay, 5000);
    friend.receive(state, sentAt + delay);
    const shown = friend.poseAt(sentAt + delay + 90).s;
    expect(Math.abs(shown - ((sentAt + 90) * speed) / 1000)).toBeLessThan(0.5);
    sentAt += index === 10 ? stall : 100;
  }
});
