import { expect, test, vi } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad } from "../../sim/road/road";
import { startingState, step } from "../../sim/ride/bike";
import { brakePower } from "../../sim/ride/brakes";

vi.stubGlobal("matchMedia", () => ({ matches: false }));
const { beatGlow, heatRing, nextBeat } = await import("./brake-heat");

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

function beatsIn(seconds: number, heat: number, framesPerSecond = 60): number {
  let beat = 0;
  for (let frame = 0; frame < seconds * framesPerSecond; frame++) beat = nextBeat(beat, heat, 1 / framesPerSecond);
  return beat;
}

test("the ring is steady until the brake fades, and then beats faster with the heat", () => {
  expect(beatsIn(5, 0.5)).toBe(0);
  const beats = [0.55, 0.7, 0.85, 1].map((heat) => beatsIn(5, heat));
  beats.forEach((count, index) => index > 0 && expect(count).toBeGreaterThan(beats[index - 1]! + 1));
  expect(beatsIn(5, 0.8, 30)).toBeCloseTo(beatsIn(5, 0.8, 120));
});

test("the ring never flashes more than three times a second, and never goes out", () => {
  expect(beatsIn(1, 1)).toBeLessThan(3);
  const glows = Array.from({ length: 101 }, (_, index) => beatGlow(index / 100));
  expect(Math.min(...glows)).toBeCloseTo(0.3);
  expect(Math.max(...glows)).toBe(1);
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
