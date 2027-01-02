import { describe, expect, it } from "vitest";
import { startingState, step, type RideInput } from "../ride/bike";
import { BIKES } from "../../content/catalog";
import { FORK_START } from "./fork";
import { createRoad, LANE_CENTER, TARMAC_HALF_WIDTH } from "./road";
import type { Fork, RouteSpec } from "./route";

/** The road goes round three sides of a square, and the fork cuts across. */
const fork: Fork = {
  name: "Pintas",
  at: 200,
  rejoin: 1142,
  side: 1,
  halfWidth: 2.4,
  segments: [[79, 50], [150, 0], [79, -50]],
  slope: { spacing: 100, heights: [0, -5, -10, -15] },
};
const route: RouteSpec = {
  id: "kotak",
  name: "Kotak",
  startHeight: 100,
  segments: [[300, 0], [157, 100], [200, 0], [157, 100], [486, 0]],
  slope: { average: -0.02, waves: [] },
  speedBumps: [],
  wetZone: { start: 0, end: 0 },
  stops: [],
  fork,
};
const road = createRoad(route);
const plain = createRoad({ ...route, fork: undefined });
const forkLength = (road.forkPlace(fork.rejoin) - FORK_START);

const gap = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe("a road with a fork", () => {
  it("meets the road where it leaves and where it comes back", () => {
    expect(gap(road.at(FORK_START), plain.at(fork.at))).toBeLessThan(0.01);
    expect(gap(road.at(FORK_START + forkLength), plain.at(fork.rejoin))).toBeLessThan(0.5);
    expect(road.at(FORK_START + forkLength).heading).toBeCloseTo(plain.at(fork.rejoin).heading, 1);
  });

  it("has no jump from one metre to the next, on and off the fork", () => {
    for (let s = FORK_START - 20; s < FORK_START + forkLength + 20; s++) {
      expect(gap(road.at(s), road.at(s + 1))).toBeLessThan(1.3);
    }
  });

  it("takes the fork only for a bike that moves towards it at the mouth", () => {
    expect(road.advance(fork.at - 1, 2, LANE_CENTER)).toBe(fork.at + 1);
    expect(road.advance(fork.at - 1, 2, 0)).toBe(FORK_START + 1);
    expect(road.advance(fork.at + 1, 2, 0)).toBe(fork.at + 3);
  });

  it("leads back onto the road, and backs out of the mouth", () => {
    expect(road.advance(FORK_START + forkLength - 1, 3, 0)).toBeCloseTo(fork.rejoin + 2);
    expect(road.advance(FORK_START + 1, -3, 0)).toBeCloseTo(fork.at - 2);
  });

  it("measures progress against the stretch it cuts off", () => {
    expect(road.progress(FORK_START)).toBe(fork.at);
    expect(road.progress(FORK_START + forkLength)).toBeCloseTo(fork.rejoin);
    expect(road.progress(road.forkPlace(700))).toBeCloseTo(700);
    expect(road.isOnFork(road.forkPlace(700))).toBe(true);
    expect(road.isOnFork(700)).toBe(false);
  });

  it("is narrower than the road away from its mouths", () => {
    const middle = FORK_START + forkLength / 2;
    expect(road.halfWidthAt(middle)).toBeCloseTo(fork.halfWidth);
    expect(road.halfWidthAt(FORK_START)).toBeCloseTo(TARMAC_HALF_WIDTH);
    expect(road.surfaceAt(middle, 2.8)).toBe("verge");
    expect(road.surfaceAt(100, 2.8)).toBe("dry");
    expect(road.edgeAt(middle, 1)).toBeLessThan(plain.edgeAt(100, 1));
  });

  it("is ridden through by a bike without finishing early", () => {
    const tuning = BIKES.all[0]!.tuning;
    let state = { ...startingState(fork.at - 20, 0), speed: 8 };
    const input: RideInput = { throttle: 0.3, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };
    for (let index = 0; index < 120 * 5; index++) state = step(state, input, road, tuning);
    expect(road.isOnFork(state.s)).toBe(true);
    expect(state.finished).toBe(false);
  });
});
