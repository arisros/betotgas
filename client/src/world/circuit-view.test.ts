import { expect, it } from "vitest";
import { ROUTES } from "../content/catalog";
import { createRoad, TARMAC_HALF_WIDTH } from "../sim/road/road";
import { circuitView } from "./circuit-view";

const track = createRoad(ROUTES.get("mandalika"));
const view = circuitView(track);
const fromMiddle = (d: number) => {
  const [middle, place] = [track.at(1000), view.toWorld(1000, d)];
  return Math.hypot(place.x - middle.x, place.z - middle.z);
};

it("draws the tarmac as wide as the circuit", () => {
  expect(fromMiddle(TARMAC_HALF_WIDTH)).toBeCloseTo(7.5);
  expect(fromMiddle(-TARMAC_HALF_WIDTH / 2)).toBeCloseTo(3.75);
});

it("moves what lies beside the tarmac out without stretching it", () => {
  expect(fromMiddle(10) - fromMiddle(6)).toBeCloseTo(4);
});

it("leaves a road as it is", () => {
  const road = createRoad(ROUTES.get("puncak"));
  expect(circuitView(road)).toBe(road);
});

it("lets the lap of Mandalika end where it starts", () => {
  const [before, after] = [track.at(track.start), track.at(track.end)];
  expect(Math.hypot(before.x - after.x, before.z - after.z)).toBeLessThan(0.5);
  expect(Math.cos(before.heading - after.heading)).toBeCloseTo(1, 4);
});
