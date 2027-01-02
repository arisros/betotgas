import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad, FINISH_MARGIN, type Road } from "../road/road";
import { arrivalInput, autopilotInput } from "./autopilot";
import { startingState, step, STEP_SECONDS, type RideInput, type RideState } from "./bike";
import { brakePower, FADE_START } from "./brakes";
import type { BikeTuning } from "./tuning";

const [anyRoute] = ROUTES.all;
const realRoad = createRoad(anyRoute!);
const WET_GRIP = realRoad.gripAt(realRoad.route.wetZone.start + 1, 0);
const LONGEST_RIDE_SECONDS = 900;
/** A bicycle climbs slowly. */
const LONGEST_PEDALLED_SECONDS = 1300;
const HOT = { frontHeat: 1, rearHeat: 1 };
const coast: RideInput = { throttle: 0, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };
const kmh = (value: number) => value / 3.6;
const approach = (value: number, target: number, change: number) =>
  value < target ? Math.min(value + change, target) : Math.max(value - change, target);

function plainRoad({ grade = 0, grip = 1 } = {}): Road {
  return {
    ...realRoad, length: 100_000, bumpHeight: () => 0, gripAt: () => grip, steadyGripAt: () => grip,
    at: () => ({ x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade }),
  };
}

function stop(tuning: BikeTuning, brakes: Partial<RideInput>, { grip = 1, ...from }: Partial<RideState> & { grip?: number } = {}) {
  const road = plainRoad({ grip });
  let state: RideState = { ...startingState(), speed: kmh(60), ...from };
  let deepestLock = 0;
  while (state.speed > 0.01 && state.crashes === 0) {
    state = step(state, { ...coast, ...brakes }, road, tuning);
    deepestLock = Math.max(deepestLock, state.frontLock, state.rearLock);
  }
  return { state, metres: state.s - startingState().s, deepestLock };
}

/** Holds the bike at one speed on a hill, so only the brakes change. */
function dragFor(seconds: number, state: RideState, tuning: BikeTuning, lever = 0.3): RideState {
  const road = plainRoad({ grade: -0.08 });
  for (let time = 0; time < seconds; time += STEP_SECONDS) {
    state = { ...step(state, { ...coast, throttle: lever, frontBrake: lever, rearBrake: lever }, road, tuning), speed: kmh(50), s: 10 };
  }
  return state;
}

test("brakes with more room for heat stay cooler", () => {
  const { tuning } = BIKES.all[0]!;
  const heatAfterStop = (brakeHeatRoom?: number) => stop({ ...tuning, brakeHeatRoom }, { frontBrake: 1 }, { speed: kmh(200) }).state.frontHeat;
  expect(heatAfterStop(5)).toBeLessThan(heatAfterStop() / 3);
});

const ROAD_BRAKES = BIKES.all.filter(({ tuning }) => !tuning.brakeHeatRoom);

test.each(ROAD_BRAKES)("dragging the brakes of $id down a long hill makes them fade, and riding on cools them", ({ tuning }) => {
  const dragging: RideState = { ...startingState(), speed: kmh(50) };
  const early = dragFor(10, dragging, tuning);
  expect(brakePower(early.frontHeat)).toBe(1);
  expect(brakePower(early.rearHeat)).toBe(1);
  const late = dragFor(45, dragging, tuning);
  expect(brakePower(late.frontHeat)).toBeLessThan(0.8);
  expect(brakePower(late.rearHeat)).toBeLessThan(0.8);
  const rested = dragFor(45, late, tuning, 0);
  expect(brakePower(rested.frontHeat)).toBe(1);
  expect(brakePower(rested.rearHeat)).toBe(1);
});

test.each(BIKES.all)("hot brakes of $id stop later, but always stop", ({ tuning }) => {
  const levers = { frontBrake: 0.8, rearBrake: 0.35 };
  const cold = stop(tuning, levers).metres;
  const hot = stop(tuning, levers, HOT).metres;
  expect(hot).toBeGreaterThan(cold * 1.3);
  expect(hot).toBeLessThan(cold * 2);
});

test.each(BIKES.all)("one hard stop does not fade the brakes of $id", ({ tuning }) => {
  const { state } = stop(tuning, { frontBrake: 1, rearBrake: 1 }, { speed: kmh(90) });
  expect(Math.max(state.frontHeat, state.rearHeat)).toBeLessThan(FADE_START);
});

test("brakes that hold a still bike make no heat", () => {
  let state = startingState();
  for (let time = 0; time < 5; time += STEP_SECONDS) state = step(state, { ...coast, frontBrake: 1, rearBrake: 1 }, plainRoad(), BIKES.all[0]!.tuning);
  expect(state).toMatchObject({ frontHeat: 0, rearHeat: 0, frontLock: 0, rearLock: 0 });
});

test.each(BIKES.all)("both brakes of $id held fully on an upright bike lock a wheel in the wet without a fall", ({ tuning }) => {
  for (const heat of [{}, HOT]) for (const speed of [30, 60, 100]) {
    expect(stop(tuning, { frontBrake: 1, rearBrake: 1 }, { grip: WET_GRIP, speed: kmh(speed), ...heat }).state.crashes).toBe(0);
  }
  expect(stop(tuning, { frontBrake: 1, rearBrake: 1 }, { grip: WET_GRIP }).deepestLock).toBe(1);
});

test.each(BIKES.all)("a locked rear wheel of $id stops later than one that still turns", ({ tuning }) => {
  const locked = stop(tuning, { rearBrake: 1 }, { grip: WET_GRIP });
  const turning = stop(tuning, { rearBrake: 0.7 }, { grip: WET_GRIP });
  expect(locked.deepestLock).toBe(1);
  expect(turning.deepestLock).toBe(0);
  expect(locked.metres).toBeGreaterThan(turning.metres);
});

/** Pulls one brake of a leaned bike like a button does, and lets go some time after the tyre has begun to slide. */
function brakeInWetBend(tuning: BikeTuning, wheel: "front" | "rear", secondsSliding: number, speed = kmh(50)) {
  const lean = 0.45;
  const road = plainRoad({ grip: WET_GRIP });
  const steer = lean / Math.min(tuning.maxLean, Math.atan(tuning.tyreGrip * WET_GRIP * 0.97));
  let state: RideState = { ...startingState(), speed, lean };
  let lever = 0;
  let sliding = 0;
  let isReleased = false;
  for (let time = 0; time < 4 && state.crashes === 0; time += STEP_SECONDS) {
    if (state[`${wheel}Slide`] > 0.5) sliding += STEP_SECONDS;
    isReleased ||= sliding > secondsSliding;
    lever = approach(lever, isReleased ? 0 : 1, (isReleased ? 6 : 2) * STEP_SECONDS);
    state = { ...step(state, { ...coast, steer, [`${wheel}Brake`]: lever }, road, tuning), d: 0, heading: 0 };
  }
  return { state, isReleased, sliding };
}

test.each(BIKES.all)("a braked tyre of $id slides in a wet bend and is caught by letting go", ({ tuning }) => {
  for (const wheel of ["front", "rear"] as const) {
    const { state, isReleased } = brakeInWetBend(tuning, wheel, 0.25);
    expect(isReleased).toBe(true);
    expect(state.crashes).toBe(0);
    expect(state[`${wheel}Lock`]).toBe(0);
    expect(state[`${wheel}Slide`]).toBeLessThan(0.1);
  }
});

test.each(BIKES.all)("a brake of $id that is held through a wet bend drops it, after a warning", ({ tuning }) => {
  for (const wheel of ["front", "rear"] as const) {
    const { state, sliding } = brakeInWetBend(tuning, wheel, 4, kmh(80));
    expect(state).toMatchObject({ crashes: 1, fall: wheel });
    expect(sliding).toBeGreaterThan(0.6);
  }
});

/** Presses the buttons of a phone fully or not at all, and lets the levers follow as `input` does. */
function pressButtons(wanted: RideInput, last: RideInput): RideInput {
  const isBraking = wanted.frontBrake > (last.frontBrake > 0 ? 0 : 0.12);
  const lever = (value: number) => approach(value, isBraking ? 1 : 0, (isBraking ? 2 : 6) * STEP_SECONDS);
  const isOpen = !isBraking && wanted.throttle > 0;
  return {
    ...wanted, frontBrake: lever(last.frontBrake), rearBrake: lever(last.rearBrake),
    throttle: approach(last.throttle, isOpen ? 1 : 0, (isOpen ? 4 : 6) * STEP_SECONDS),
  };
}

const RIDES = ROUTES.all.flatMap((route) => BIKES.all.map(({ id, tuning }) => ({ route, id, tuning })));

test.each(RIDES)("a careful rider finishes $route.id on $id, with gentle levers, full buttons or hot brakes", ({ route, tuning }) => {
  const road = createRoad(route);
  for (const isOnButtons of [false, true]) for (const heat of [{}, HOT]) for (const topSpeed of [16, 25]) {
    let state: RideState = { ...startingState(), ...heat };
    let input = coast;
    for (let seconds = 0; !state.finished && seconds < (tuning.isPedalled ? LONGEST_PEDALLED_SECONDS : LONGEST_RIDE_SECONDS); seconds += STEP_SECONDS) {
      const wanted = autopilotInput(state, road, tuning, topSpeed);
      input = isOnButtons ? pressButtons(wanted, input) : wanted;
      state = step(state, input, road, tuning);
    }
    expect(state).toMatchObject({ finished: true, crashes: 0 });
  }
}, 30_000);

test.each(RIDES)("hot brakes still park $id beside the plaza of $route.id", ({ route, tuning }) => {
  const road = createRoad(route);
  for (const speed of [45, 80]) {
    let state: RideState = { ...startingState(road.length - FINISH_MARGIN), ...HOT, speed: kmh(speed), finished: true };
    for (let seconds = 0; seconds < 25 && (seconds < 1 || state.speed > 0); seconds += STEP_SECONDS) {
      state = step(state, arrivalInput(state, road, tuning), road, tuning);
    }
    expect(state).toMatchObject({ speed: 0, crashes: 0 });
    expect(state.s).toBeLessThan(road.plazas.finish.end);
  }
});
