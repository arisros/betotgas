import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad } from "../road/road";
import { autopilotInput } from "./autopilot";
import { startingState, step, type RideInput, type RideState } from "./bike";

const realRoad = createRoad(ROUTES.get("bukit-kopi"));
const HOLE = { s: 150, d: 0, length: 1, width: 0.8, depth: 0.06 };
const road = createRoad({
  ...realRoad.route, segments: [[300, 0]], slope: { average: 0, waves: [] }, speedBumps: [100], potholes: [HOLE],
  wetZone: { start: 298, end: 299 },
});
const { tuning } = BIKES.get("matic");
const coast: RideInput = { throttle: 0.1, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };

function rideOver(place: number, kmh: number, { d = 0, frontBrake = 0, bike = tuning } = {}): RideState[] {
  let state: RideState = { ...startingState(place - 3, d), speed: kmh / 3.6 };
  const steps: RideState[] = [];
  while (state.s < place + 6 && steps.length < 600 && state.speed > 0.5) {
    state = step(state, { ...coast, frontBrake }, road, bike);
    steps.push(state);
  }
  return steps;
}
const hardest = (steps: RideState[]) => Math.max(...steps.map(({ frontPush }) => frontPush));
const lightest = (steps: RideState[]) => Math.min(...steps.map(({ frontPush }) => frontPush));
const firstPush = (steps: RideState[]) => Math.sign(steps.find(({ frontPush }) => Math.abs(frontPush) > 0.5)!.frontPush);

test("a speed bump hits harder the faster the bike goes", () => {
  expect(hardest(rideOver(100, 10))).toBeLessThan(5);
  expect(hardest(rideOver(100, 30))).toBeGreaterThan(hardest(rideOver(100, 15)) * 2);
  expect(hardest(rideOver(100, 50))).toBeGreaterThan(hardest(rideOver(100, 30)) * 1.3);
});

test("a speed bump pushes up first, and a pothole drops away first", () => {
  expect(firstPush(rideOver(100, 40))).toBe(1);
  expect(firstPush(rideOver(150, 40))).toBe(-1);
});

test("the trail bike is hit less by bumps and holes than a road bike, and dives further under the brake", () => {
  const [trail, adventure] = [BIKES.get("trail").tuning, BIKES.get("adventure").tuning];
  const hitOf = (place: number, bike: typeof trail) => hardest(rideOver(place, 40, { bike }));
  expect(hitOf(100, trail)).toBeLessThan(hitOf(100, adventure) * 0.8);
  expect(hitOf(150, trail)).toBeLessThan(hitOf(150, adventure));
  const diveOf = (bike: typeof trail) => -Math.min(...rideOver(50, 40, { frontBrake: 0.7, bike }).map(({ frontHeight }) => frontHeight));
  expect(diveOf(trail)).toBeGreaterThan(diveOf(adventure) * 1.4);
});

test("the front wheel is hit before the rear", () => {
  const steps = rideOver(150, 30);
  const hitAt = (jolt: "frontJolt" | "rearJolt") => steps.findIndex((state) => state[jolt] > 0.2);
  expect(hitAt("frontJolt")).toBeGreaterThan(-1);
  expect(hitAt("rearJolt")).toBeGreaterThan(hitAt("frontJolt") + 5);
  expect(steps.at(-1)!.frontJolt).toBeLessThan(0.1);
});

test("riding beside a pothole is not felt", () => {
  expect(rideOver(150, 40, { d: 0.6 }).every(({ frontJolt }) => frontJolt === 0)).toBe(true);
});

test("the edge of a pothole pulls the bike towards the hole", () => {
  const leanOf = (d: number) => rideOver(150, 25, { d }).reduce((most, { lean }) => (Math.abs(lean) > Math.abs(most) ? lean : most), 0);
  expect(leanOf(-0.25)).toBeGreaterThan(0.01);
  expect(leanOf(0.25)).toBeLessThan(-0.01);
  expect(leanOf(0)).toBeCloseTo(0);
});

test("a thrown up wheel loses its grip, so braking over a bump slides more than braking on smooth road", () => {
  expect(lightest(rideOver(100, 50))).toBeLessThan(-5);
  const slideOf = (place: number) => Math.max(...rideOver(place, 50, { frontBrake: 0.8 }).map(({ frontSlide }) => frontSlide));
  expect(slideOf(50)).toBe(0);
  expect(slideOf(100)).toBeGreaterThan(0.02);
});

test.each(BIKES.all)("$id gets over every bump and pothole of the route without falling", (bike) => {
  for (const speed of [8, 14]) {
    let state = startingState();
    for (let count = 0; !state.finished && count < 120 * 300; count++) {
      state = step(state, autopilotInput(state, realRoad, bike.tuning, speed), realRoad, bike.tuning);
    }
    expect(state).toMatchObject({ finished: true, crashes: 0 });
  }
});
