import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad, type Road } from "../road/road";
import { autopilotInput } from "./autopilot";
import { pegScrape, startingState, step, STEP_SECONDS, type RideInput, type RideState } from "./bike";
import type { BikeTuning } from "./tuning";

const realRoad = createRoad(ROUTES.get("bukit-kopi"));
const WET_GRIP = realRoad.gripAt(realRoad.route.wetZone.start + 1, 0);
const TIGHT_BEND = 1 / 48;
const coast: RideInput = { throttle: 0, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };
const kmh = (value: number) => value / 3.6;
const [matic, sport, adventure] = ["matic", "matic-sport", "adventure"].map((id) => BIKES.get(id).tuning) as [BikeTuning, BikeTuning, BikeTuning];

function bendingRoad(curvature: number, grip = 1): Road {
  return {
    ...realRoad, length: 100_000, bumpHeight: () => 0, gripAt: () => grip, steadyGripAt: () => grip,
    at: () => ({ x: 0, y: 0, z: 0, heading: 0, curvature, grade: 0 }),
  };
}

interface Ride {
  input: Partial<RideInput>;
  tuning?: BikeTuning;
  curvature?: number;
  grip?: number;
  speed?: number;
  seconds?: number;
}

/** Holds the bike in the middle of the road at full lean first, then gives the input. */
function cornerWith({ input, tuning = matic, curvature = 0, grip = 1, speed = kmh(60), seconds = 1.2 }: Ride) {
  const road = bendingRoad(curvature, grip);
  let state: RideState = { ...startingState(), speed };
  let deepestSlide = 0;
  const steps = (duration: number, given: Partial<RideInput>, isHeldAtSpeed: boolean) => {
    for (let time = 0; time < duration && state.crashSecondsLeft === 0; time += STEP_SECONDS) {
      state = { ...step(state, { ...coast, steer: 1, ...given }, road, tuning), d: 0, heading: 0 };
      if (isHeldAtSpeed) state.speed = speed;
      deepestSlide = Math.max(deepestSlide, state.frontSlide, state.rearSlide);
    }
  };
  steps(1, {}, true);
  deepestSlide = 0;
  steps(seconds, input, false);
  return { state, deepestSlide };
}

test("entering a tight bend too fast slides the front without dropping the bike", () => {
  for (const { id, tuning } of BIKES.all) {
    const { state, deepestSlide } = cornerWith({ input: {}, tuning, curvature: TIGHT_BEND, speed: kmh(85), seconds: 0.5 });
    expect(state.crashes, id).toBe(0);
    expect(deepestSlide, id).toBeGreaterThan(0.1);
    expect(cornerWith({ input: {}, tuning, curvature: TIGHT_BEND, speed: kmh(45) }).deepestSlide, id).toBeLessThan(0.25);
  }
});

test("a sliding front runs wide and grips again when the rider eases off", () => {
  const road = bendingRoad(0);
  const leaning = { ...startingState(), speed: kmh(60), lean: 0.5 };
  const turned = (frontSlide: number) => step({ ...leaning, frontSlide }, { ...coast, steer: 0.7 }, road, matic).heading;
  expect(turned(0.8)).toBeLessThan(turned(0) * 0.8);

  let state: RideState = { ...leaning, frontSlide: 0.8 };
  for (let time = 0; time < 1; time += STEP_SECONDS) state = step(state, { ...coast, steer: 0.3 }, road, matic);
  expect(state.frontSlide).toBeLessThan(0.1);
  expect(state.crashes).toBe(0);
});

test.each(BIKES.all)("full brakes in the middle of a dry bend slow $id and hold it", ({ tuning }) => {
  for (const speed of [40, 60, 90]) for (const curvature of [0, TIGHT_BEND]) {
    for (const brakes of [{ frontBrake: 1 }, { rearBrake: 1 }, { frontBrake: 1, rearBrake: 1 }]) {
      const { state, deepestSlide } = cornerWith({ input: brakes, tuning, curvature, speed: kmh(speed), seconds: 1 });
      expect(state.crashes).toBe(0);
      expect(deepestSlide).toBeLessThan(0.7);
    }
    const coasted = cornerWith({ input: {}, tuning, curvature, speed: kmh(speed), seconds: 1 }).state.speed;
    const braked = cornerWith({ input: { frontBrake: 1, rearBrake: 1 }, tuning, curvature, speed: kmh(speed), seconds: 1 }).state;
    expect(coasted - braked.speed).toBeGreaterThan(kmh(8));
    expect(braked.lean).toBeGreaterThan(tuning.maxLean * 0.5);
  }
});

/** Brakes fully on a straight, keeps the levers in and turns into a bend. */
function trailBrake(tuning: BikeTuning, speed: number, secondsUpright: number): RideState {
  let state: RideState = { ...startingState(), speed };
  for (let time = 0; time < 3 && state.speed > 3 && state.crashes === 0; time += STEP_SECONDS) {
    const isIn = time > secondsUpright;
    const input = { ...coast, steer: isIn ? 1 : 0, frontBrake: 1, rearBrake: 1 };
    state = { ...step(state, input, bendingRoad(isIn ? TIGHT_BEND : 0), tuning), d: 0, heading: 0 };
  }
  return state;
}

test.each(BIKES.all)("$id turns into a dry bend with the brakes still on", ({ tuning }) => {
  for (const speed of [50, 80, 110, 140]) for (const secondsUpright of [0, 0.4, 1]) {
    expect(trailBrake(tuning, kmh(speed), secondsUpright).crashes, `${speed} km/h after ${secondsUpright} s`).toBe(0);
  }
});

test("a wet bend forgives a little throttle and punishes a lot of it", () => {
  for (const { id, tuning } of BIKES.all) {
    expect(cornerWith({ input: { throttle: 0.3 }, tuning, grip: WET_GRIP }).state.crashes, id).toBe(0);
    // Legs are too weak to spin the wheel at this speed.
    expect(cornerWith({ input: { throttle: 1 }, tuning, grip: WET_GRIP, speed: kmh(40), seconds: 2.5 }).state.crashes, id).toBe(tuning.isPedalled ? 0 : 1);
  }
});

function secondsToLean(tuning: BikeTuning): number {
  let state: RideState = { ...startingState(), speed: kmh(60) };
  let seconds = 0;
  for (; state.lean < 0.5; seconds += STEP_SECONDS) state = step(state, { ...coast, steer: 1 }, bendingRoad(0), tuning);
  return seconds;
}

test("the sport scooter leans quickest and the adventure bike slowest", () => {
  expect(secondsToLean(sport)).toBeLessThan(secondsToLean(matic) * 0.85);
  expect(secondsToLean(adventure)).toBeGreaterThan(secondsToLean(matic) * 1.03);
});

test("the touring scooter drags its footrest where the tall adventure bike stays clear", () => {
  const scrapeOf = (tuning: BikeTuning, grip = 1) => pegScrape(cornerWith({ input: {}, tuning, grip, seconds: 0.2 }).state.lean, tuning);
  expect(scrapeOf(matic)).toBeGreaterThan(0.5);
  expect(scrapeOf(adventure)).toBe(0);
  expect(scrapeOf(matic, WET_GRIP)).toBe(0);
});

test("a careful rider finishes the real road on every bike", () => {
  for (const { id, tuning } of BIKES.all) {
    let state = startingState();
    for (let seconds = 0; !state.finished && seconds < 240; seconds += STEP_SECONDS) {
      state = step(state, autopilotInput(state, realRoad, tuning), realRoad, tuning);
    }
    expect(state, id).toMatchObject({ finished: true, crashes: 0 });
  }
});

test("traction control holds a strong bike on full throttle in a dry bend, and lets it slide in the wet", () => {
  const strong: BikeTuning = { ...sport, maxDrive: 9.5, power: 330, tyreGrip: 1.5, maxLean: 0.98 };
  const exit = (tuning: BikeTuning, grip: number) => cornerWith({ input: { throttle: 1 }, tuning, grip, seconds: 2 });
  expect(exit(strong, 1).state.crashes).toBe(1);
  const held = exit({ ...strong, hasTractionControl: true }, 1);
  expect(held.state.crashes).toBe(0);
  expect(held.deepestSlide).toBeLessThan(0.1);
  expect(held.state.speed).toBeGreaterThan(kmh(60));
  expect(exit({ ...strong, hasTractionControl: true }, WET_GRIP).deepestSlide).toBeGreaterThan(0.5);
});
