import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad } from "../road/road";
import { autopilotInput } from "./autopilot";
import { startingState, step, STEP_SECONDS, type RideInput, type RideState } from "./bike";

const road = createRoad(ROUTES.get("bukit-kopi"));
const matic = BIKES.get("matic").tuning;
const flatRoad = {
  ...road,
  length: 100_000,
  at: () => ({ x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0 }),
  bumpHeight: () => 0,
  gripAt: () => 1,
  steadyGripAt: () => 1,
};
const wetGrip = () => road.steadyGripAt(road.route.wetZone.start + 1, 0);
const wetRoad = { ...flatRoad, gripAt: wetGrip, steadyGripAt: wetGrip };
const coast: RideInput = { throttle: 0, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };
const kmh = (value: number) => value / 3.6;

function rideFor(seconds: number, state: RideState, input: Partial<RideInput>, on = flatRoad): RideState {
  for (let time = 0; time < seconds; time += STEP_SECONDS) state = step(state, { ...coast, ...input }, on, matic);
  return state;
}

function stoppingDistance(input: Partial<RideInput>, on = flatRoad): number {
  let state = { ...startingState(), speed: kmh(60) };
  while (state.speed > 0.01) state = step(state, { ...coast, ...input }, on, matic);
  expect(state.crashes).toBe(0);
  return state.s - 10;
}

test("waiting on the brakes does not load the tyres, so the bike pulls away straight", () => {
  const bend = { ...flatRoad, at: () => ({ ...flatRoad.at(), curvature: -0.005 }) };
  const waited = rideFor(3, startingState(), { frontBrake: 1, rearBrake: 1 }, bend);
  expect(waited).toMatchObject({ speed: 0, frontSlide: 0, rearSlide: 0, frontGripUse: 0, rearGripUse: 0 });
  const away = (state: RideState) => rideFor(1, state, { throttle: 1 }, bend).d;
  expect(away(waited)).toBeCloseTo(away(startingState()), 3);
});

test("reaches 60 km/h in 5 to 8 seconds and tops out near 110 km/h", () => {
  expect(rideFor(5, startingState(), { throttle: 1 }).speed).toBeLessThan(kmh(60));
  expect(rideFor(8, startingState(), { throttle: 1 }).speed).toBeGreaterThan(kmh(60));
  const topSpeed = rideFor(90, startingState(), { throttle: 1 }).speed;
  expect(topSpeed).toBeGreaterThan(kmh(95));
  expect(topSpeed).toBeLessThan(kmh(120));
});

test("both brakes stop sooner than the rear alone", () => {
  const both = stoppingDistance({ frontBrake: 0.8, rearBrake: 0.35 });
  expect(both).toBeGreaterThan(15);
  expect(both).toBeLessThan(30);
  expect(stoppingDistance({ rearBrake: 0.8 })).toBeGreaterThan(both * 1.4);
});

test("braking dips the front of the bike", () => {
  const state = rideFor(0.6, { ...startingState(), speed: kmh(60) }, { frontBrake: 0.8 });
  expect(state.frontHeight).toBeLessThan(state.rearHeight - 0.01);
});

test("the front rises and the rear sinks when the bike pulls away", () => {
  for (const { tuning } of BIKES.all) {
    let state = startingState();
    for (let count = 0; count < 72; count++) state = step(state, { ...coast, throttle: 1 }, flatRoad, tuning);
    expect(state.frontHeight).toBeGreaterThan(state.rearHeight + 0.005);
  }
});

test("steering right leans and moves right", () => {
  const state = rideFor(0.8, { ...startingState(), speed: kmh(40) }, { steer: 0.3 });
  expect(state.lean).toBeGreaterThan(0.05);
  expect(state.heading).toBeGreaterThan(0);
  expect(state.d).toBeGreaterThan(startingState().d);
});

test("full front brake while leaned over slides in the wet and holds in the dry", () => {
  const leaning = { ...startingState(), speed: kmh(50), lean: 0.55 };
  const input = { steer: 0.95, frontBrake: 1 };
  expect(rideFor(0.8, leaning, input, wetRoad).frontSlide).toBeGreaterThan(0.7);
  expect(rideFor(0.8, leaning, input)).toMatchObject({ crashes: 0, frontSlide: 0 });
});

test("full front brake in a straight line slides in the wet without crashing", () => {
  let state = { ...startingState(), speed: kmh(50) };
  let peakSlide = 0;
  while (state.speed > 0.01) {
    state = step(state, { ...coast, frontBrake: 1 }, wetRoad, matic);
    peakSlide = Math.max(peakSlide, state.frontSlide);
  }
  expect(state.crashes).toBe(0);
  expect(peakSlide).toBeGreaterThan(0.15);
});

test("only pulling up with the throttle open lifts the front", () => {
  const rolling = { ...startingState(), speed: kmh(30) };
  expect(rideFor(1, rolling, { throttle: 1 }).wheelie).toBe(0);
  expect(rideFor(1, rolling, { isLifting: true }).wheelie).toBe(0);
  expect(rideFor(1, rolling, { throttle: 1, isLifting: true }).wheelie).toBeGreaterThan(0.35);
});

test("tapping the throttle holds a wheelie, and holding it open flips the bike", () => {
  let state: RideState = { ...startingState(), speed: kmh(30) };
  let secondsUp = 0;
  for (let time = 0; time < 8; time += STEP_SECONDS) {
    const throttle = state.wheelie < 0.6 ? 1 : 0;
    state = step(state, { ...coast, throttle, isLifting: true }, flatRoad, matic);
    if (state.wheelie > 0.2) secondsUp += STEP_SECONDS;
  }
  expect(state.crashes).toBe(0);
  expect(secondsUp).toBeGreaterThan(6);
  expect(rideFor(3, { ...startingState(), speed: kmh(10) }, { throttle: 1, isLifting: true }).crashes).toBe(1);
});

test("a scooter lifts its front only while its engine has power to spare", () => {
  const pull = (speed: number, tuning = matic) => {
    let state: RideState = { ...startingState(), speed: kmh(speed) };
    for (let time = 0; time < 1; time += STEP_SECONDS) state = step(state, { ...coast, throttle: 1, isLifting: true }, flatRoad, tuning);
    return state.wheelie;
  };
  expect(pull(50)).toBeGreaterThan(0);
  expect(pull(50)).toBeLessThan(pull(25) * 0.6);
  expect(pull(70)).toBe(0);
  expect(pull(70, { ...matic, power: matic.power * 2 })).toBeGreaterThan(0.3);
  expect(pull(40, { ...matic, power: matic.power * 0.6 })).toBe(0);
});

test("a raised front sinks again when the speed has used up the power", () => {
  const up = { ...startingState(), speed: kmh(85), wheelie: 0.5 };
  const state = rideFor(1.5, up, { throttle: 1, isLifting: true });
  expect(state.wheelie).toBeLessThan(0.3);
  expect(state.crashes).toBe(0);
});

test("the rear brake drops a wheelie within half a second", () => {
  const up = { ...startingState(), speed: kmh(40), wheelie: 0.9 };
  const state = rideFor(0.5, up, { rearBrake: 1, isLifting: true });
  expect(state).toMatchObject({ wheelie: 0, crashes: 0 });
});

test("standing helps on the verge and costs top speed", () => {
  const onVerge = { ...flatRoad };
  const verge = { ...startingState(10, 4), speed: kmh(40) };
  expect(rideFor(1, verge, { isStanding: true }, onVerge).speed).toBeGreaterThan(rideFor(1, verge, {}, onVerge).speed);
  const topSpeed = (isStanding: boolean) => rideFor(60, startingState(), { throttle: 1, isStanding }).speed;
  expect(topSpeed(true)).toBeLessThan(topSpeed(false));
});

test("a crash ends with the bike back in its lane", () => {
  const crashed = { ...startingState(300), speed: 10, crashSecondsLeft: 1, crashes: 1 };
  const state = rideFor(1.1, crashed, {});
  expect(state).toMatchObject({ crashSecondsLeft: 0, crashes: 1, speed: 0, d: startingState().d });
});

test("a careful rider finishes the real road without crashing", () => {
  let state = startingState();
  let seconds = 0;
  while (!state.finished && seconds < 240) {
    state = step(state, autopilotInput(state, road, matic), road, matic);
    expect(Math.abs(state.d)).toBeLessThan(3.2);
    seconds += STEP_SECONDS;
  }
  expect(state).toMatchObject({ finished: true, crashes: 0 });
  expect(seconds).toBeGreaterThan(70);
  expect(seconds).toBeLessThan(150);
});

test("wild input never breaks the state", () => {
  let state = startingState();
  for (let tick = 0; tick < 60_000; tick++) {
    const wave = Math.sin(tick * 0.37);
    state = step(state, {
      throttle: tick % 7 ? 1 : -4, frontBrake: tick % 113 ? 0 : 9, rearBrake: tick % 31 ? 0 : 5, steer: wave * 3,
      isLifting: tick % 900 < 300, isStanding: tick % 500 < 200,
    }, road, matic);
    const isFinite = Object.values(state).every((value) => typeof value !== "number" || Number.isFinite(value));
    if (!isFinite || state.speed < 0) throw new Error(`broken at tick ${tick}: ${JSON.stringify(state)}`);
    if (state.finished) state = startingState();
  }
});
