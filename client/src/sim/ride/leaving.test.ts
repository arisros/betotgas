import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { BARRIER_OFFSET, createRoad, TARMAC_HALF_WIDTH } from "../road/road";
import { startingState, step, STEP_SECONDS, type RideInput, type RideState } from "./bike";
import type { BikeTuning } from "./tuning";

/** On a steeper climb half throttle barely holds a bike, on tarmac too. */
const STEEP_GRADE = 0.08;
const HANDS_OFF: RideInput = { throttle: 0, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };
const roads = ROUTES.all.map(createRoad);
const [road] = roads as [ReturnType<typeof createRoad>];
const matic = BIKES.get("matic").tuning;

function ride(state: RideState, input: Partial<RideInput>, seconds: number, on = road, tuning: BikeTuning = matic): RideState {
  for (let time = 0; time < seconds; time += STEP_SECONDS) state = step(state, { ...HANDS_OFF, ...input }, on, tuning);
  return state;
}

test.each(BIKES.all)("$id gets away from the barrier from a standstill, with half throttle and on a steep climb with full", ({ tuning }) => {
  for (const on of roads) for (let s = 60; s < on.length - 150; s += 97) for (const side of [-1, 1]) {
    let state = startingState(s, side * BARRIER_OFFSET);
    const throttle = on.at(s).grade > STEEP_GRADE ? 1 : 0.5;
    for (let seconds = 0; seconds < 10 && Math.abs(state.d) > TARMAC_HALF_WIDTH; seconds += 0.5) {
      state = ride(state, { throttle, steer: -side }, 0.5, on, tuning);
    }
    expect(Math.abs(state.d), `${on.route.id} at ${s} m`).toBeLessThanOrEqual(TARMAC_HALF_WIDTH);
  }
});

test("the feet push a still bike back at a walking pace and stop it when they rest", () => {
  const back = ride(startingState(200), { isBackingUp: true }, 4);
  expect(back.speed).toBe(-1);
  expect(back.s).toBeGreaterThan(196);
  expect(back.s).toBeLessThan(197);
  expect(ride(back, { rearBrake: 1 }, 0.5).speed).toBe(0);
  expect(ride(back, { throttle: 1 }, 2).speed).toBeGreaterThan(2);
});

test("a moving bike and an open throttle do not back up", () => {
  expect(ride({ ...startingState(200), speed: 5 }, { isBackingUp: true }, 0.5).speed).toBeGreaterThan(3);
  expect(ride(startingState(200), { isBackingUp: true, throttle: 1 }, 1).speed).toBeGreaterThan(0);
});

test("backing up steers the bike away from the barrier on either side", () => {
  const railed = createRoad({ ...road.route, stops: [], buildings: [], bridges: [{ start: road.start, end: road.end }] });
  for (const side of [-1, 1]) {
    const away = ride(startingState(200, side * BARRIER_OFFSET), { isBackingUp: true, steer: -side }, 4, railed);
    expect(Math.abs(away.d)).toBeLessThan(BARRIER_OFFSET - 0.5);
    const against = ride(startingState(200, side * BARRIER_OFFSET), { isBackingUp: true, steer: side }, 4, railed);
    expect(Math.abs(against.d)).toBeLessThanOrEqual(BARRIER_OFFSET);
    expect(against.crashes).toBe(0);
  }
});

test("backing up ends at the start of the road", () => {
  expect(ride(startingState(road.start + 2), { isBackingUp: true }, 5).s).toBe(road.start + 1);
});
