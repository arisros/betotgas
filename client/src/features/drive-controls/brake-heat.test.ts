import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad } from "../../sim/road/road";
import { startingState, step } from "../../sim/ride/bike";
import { brakePower } from "../../sim/ride/brakes";
import { heatRing } from "./brake-heat";

const road = createRoad(ROUTES.get("bukit-kopi"));

test("a cold brake shows no ring", () => {
  expect(heatRing(0).opacity).toBe(0);
});

test.each(["matic", "adventure"])("one hard stop of %s from 60 km/h already shows on the front brake", (id) => {
  let state = { ...startingState(), speed: 60 / 3.6 };
  const input = { throttle: 0, frontBrake: 1, rearBrake: 1, steer: 0, isLifting: false, isStanding: false };
  while (state.speed > 0.1) state = step(state, input, road, BIKES.get(id).tuning);
  const { opacity, filled, isFading } = heatRing(state.frontHeat);
  expect(opacity).toBe(1);
  expect(filled).toBeGreaterThan(0.15);
  expect(isFading).toBe(false);
});

test("the ring is full and red as soon as the brake loses force, and not before", () => {
  for (let percent = 0; percent <= 100; percent += 5) {
    const heat = percent / 100;
    const { filled, isFading } = heatRing(heat);
    expect(isFading, `heat ${heat}`).toBe(brakePower(heat) < 1);
    if (isFading) expect(filled).toBe(1);
  }
  expect(heatRing(0.4).filled).toBeLessThan(1);
});
