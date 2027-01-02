import { describe, expect, it } from "vitest";
import { BIKES } from "../../content/catalog";
import { autopilotInput } from "../ride/autopilot";
import { startingState, step } from "../ride/bike";
import { createRoad, TARMAC_HALF_WIDTH } from "./road";
import type { RouteSpec } from "./route";

const HALF_WIDTH = 7;
/** Two straights of 300 m and two half circles, with the last 160 m left open. */
const oval = {
  id: "oval", name: "Oval", startHeight: 60,
  segments: [[70, 0], [314, 99.95], [300, 0], [314, 99.95], [70, 0]],
  slope: { average: 0, waves: [] },
  banks: [{ start: 0, left: "flat", right: "flat" }],
  speedBumps: [], wetZone: { start: 0, end: 0 }, stops: [], circuit: { halfWidth: HALF_WIDTH },
} satisfies RouteSpec;
const road = createRoad(oval);

describe("a circuit", () => {
  it("meets itself without a step", () => {
    const [before, after] = [road.at(road.start), road.at(road.end)];
    expect(Math.hypot(before.x - after.x, before.z - after.z)).toBeLessThan(1);
    expect(before.y).toBeCloseTo(after.y);
    expect(Math.cos(before.heading - after.heading)).toBeCloseTo(1, 4);
  });

  it("has tarmac as wide as it says, and ground to run off on", () => {
    expect(road.halfWidthAt(300)).toBe(HALF_WIDTH);
    for (const side of [-1, 1]) {
      expect(road.surfaceAt(300, side * (HALF_WIDTH - 0.1))).toBe("dry");
      expect(road.surfaceAt(300, side * (HALF_WIDTH + 0.1))).toBe("verge");
      expect(road.edgeAt(300, side)).toBeGreaterThan(HALF_WIDTH + 4);
      expect(road.isWalled(300, side)).toBe(false);
    }
  });

  it("can be ridden to the finish", () => {
    const tuning = BIKES.all[0]!.tuning;
    let state = startingState();
    for (let count = 0; count < 120 * 240 && !state.finished; count++) {
      state = step(state, autopilotInput(state, road, tuning), road, tuning);
    }
    expect(state.finished).toBe(true);
    expect(state.crashes).toBe(0);
  });
});

it("a road stays as wide as it was", () => {
  const { circuit: _, ...plain } = oval;
  const { halfWidthAt, surfaceAt } = createRoad(plain);
  expect(halfWidthAt(300)).toBe(TARMAC_HALF_WIDTH);
  expect(surfaceAt(300, TARMAC_HALF_WIDTH + 0.1)).toBe("verge");
});
