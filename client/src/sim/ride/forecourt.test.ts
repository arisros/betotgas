import { expect, test } from "vitest";
import { BIKES } from "../../content/catalog";
import { BARRIER_OFFSET, createRoad, FORECOURT_OFFSET } from "../road/road";
import type { RouteSpec } from "../road/route";
import { startingState, step, STEP_SECONDS, type RideInput, type RideState } from "./bike";

const flat: RouteSpec = {
  id: "flat", name: "Flat", startHeight: 0, segments: [[400, 0]], slope: { average: 0, waves: [] },
  speedBumps: [], wetZone: { start: 0, end: 0 }, stops: [{ s: 200, side: -1, stall: "lapak_calo" }],
  // A rail along the whole road, save where the stop opens it.
  bridges: [{ start: -1000, end: 1400 }],
};
const road = createRoad(flat);
const matic = BIKES.get("matic").tuning;
const HANDS_OFF: RideInput = { throttle: 0, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };

/** A bike that keeps heading off the road on the side of the warung. */
function drift(s: number, d: number, speed: number, angle: number, seconds: number, on = road): RideState[] {
  let state: RideState = { ...startingState(s, d), speed, heading: -angle };
  return Array.from({ length: Math.round(seconds / STEP_SECONDS) }, () => {
    state = step(state, { ...HANDS_OFF, throttle: 0.3 }, on, matic);
    return state;
  });
}

test("a bike goes past the line of the rail onto a forecourt, without scraping, and stops short of the building", () => {
  const frames = drift(196, -4.5, 5, 0.3, 1.2);
  expect(Math.min(...frames.map(({ d }) => d))).toBeCloseTo(-FORECOURT_OFFSET);
  expect(frames.every(({ barrierTouch, crashes }) => barrierTouch === 0 && crashes === 0)).toBe(true);
});

test("the rail on the other side of the road stays", () => {
  expect(road.edgeAt(200, 1)).toBe(BARRIER_OFFSET);
});

test("riding off the end of a forecourt leads back behind the rail line without a fall", () => {
  const frames = drift(198, -FORECOURT_OFFSET, 8, 0, 2.5);
  const last = frames.at(-1)!;
  expect(last.s).toBeGreaterThan(210);
  expect(last.d).toBeGreaterThanOrEqual(-BARRIER_OFFSET);
  expect(last.crashes).toBe(0);
});

test("riding hard into a building front is a fall on the forecourt, not at the rail line", () => {
  const frames = drift(193, -3, 14, 0.6, 1);
  const fell = frames.find(({ fall }) => fall === "barrier")!;
  expect(fell.d).toBeCloseTo(-FORECOURT_OFFSET);
  expect(frames.every(({ d }) => d >= -FORECOURT_OFFSET)).toBe(true);
});

test("a bike rides onto the lot of a view, far from the tarmac, and back to the road at its end without a fall", () => {
  const withView = createRoad({ ...flat, photoSpots: [{ name: "View", s: 200, side: -1 }] });
  const [lot] = withView.lots;
  const inwards = drift(194, -5, 5, 0.5, 3, withView);
  // With the hands off the bars the bike straightens up before it gets to the far edge.
  expect(Math.min(...inwards.map(({ d }) => d))).toBeLessThan(-FORECOURT_OFFSET - 2);
  const onwards = drift(200, -lot!.edge, 8, 0, 6, withView);
  expect(onwards.at(-1)!.s).toBeGreaterThan(lot!.end);
  expect([...inwards, ...onwards].every(({ crashes }) => crashes === 0)).toBe(true);
});
