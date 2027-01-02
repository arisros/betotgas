import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad } from "../road/road";
import { startingState, type RideInput } from "./bike";
import { telemetryOf } from "./telemetry";

const road = createRoad(ROUTES.get("bukit-kopi"));
const { tuning } = BIKES.get("matic");
const coast: RideInput = { throttle: 0, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };
const read = (state = {}, input = {}) =>
  telemetryOf({ ...startingState(100), speed: 12, engineSpeed: 0.5, ...state }, { ...coast, ...input }, road, tuning);

test("a closed throttle brakes with the engine and an open one pulls", () => {
  expect(read()).toMatchObject({ engineSpeed: 0.5, engineBraking: 0.5, engineLoad: 0 });
  expect(read({}, { throttle: 1 })).toMatchObject({ engineBraking: 0, engineLoad: 1 });
  expect(read({ speed: 0 }).engineBraking).toBe(0);
});

test("a fallen bike makes no power", () => {
  expect(read({ crashSecondsLeft: 1 }, { throttle: 1 })).toMatchObject({ engineLoad: 0, engineBraking: 0 });
});

test("bumps and the barrier are felt while riding, not while lying down", () => {
  const hit = { frontJolt: 0.6, barrierTouch: 1 };
  expect(read(hit)).toMatchObject({ frontJolt: 0.6, barrierScrape: 1, isDown: false });
  expect(read({ ...hit, crashSecondsLeft: 1 })).toMatchObject({ frontJolt: 0, barrierScrape: 0, isDown: true });
});

test("the surface follows the road", () => {
  expect(read().surface).toBe("dry");
  expect(read({ s: road.route.wetZone.start + 5 }).surface).toBe("wet");
  expect(read({ d: 4 }).surface).toBe("verge");
});

test("each brake tells its own heat, also while the bike lies down", () => {
  expect(read()).toMatchObject({ frontBrakeHeat: 0, rearBrakeHeat: 0 });
  const hot = { frontHeat: 0.8, rearHeat: 0.3 };
  for (const crashSecondsLeft of [0, 1]) expect(read({ ...hot, crashSecondsLeft })).toMatchObject({ frontBrakeHeat: 0.8, rearBrakeHeat: 0.3 });
});

test("a locked wheel is told apart from one that only slides", () => {
  expect(read({ rearSlide: 0.6 })).toMatchObject({ frontLock: 0, rearLock: 0 });
  const locked = { frontLock: 1, rearLock: 0.5 };
  expect(read(locked)).toMatchObject(locked);
  expect(read({ ...locked, crashSecondsLeft: 1 })).toMatchObject({ frontLock: 0, rearLock: 0 });
});
