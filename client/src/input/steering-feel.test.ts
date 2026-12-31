import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../content/catalog";
import { startingState, step, STEP_SECONDS, type RideState } from "../sim/ride/bike";
import type { BikeTuning } from "../sim/ride/tuning";
import { createRoad, type Road } from "../sim/road/road";
import { nextSteer, type SteerSource } from "./steer-ramp";
import { SteerTouch } from "./steer-touch";

const FRAME_SECONDS = 1 / 60;
const SPEED = 40 / 3.6;
const HANDS_OFF: SteerSource = { touch: null, tilt: null, keys: 0, sensitivity: "medium" };
const openRoad: Road = {
  ...createRoad(ROUTES.get("bukit-kopi")), length: 100_000, bumpHeight: () => 0, gripAt: () => 1, steadyGripAt: () => 1,
  edgeAt: () => 1000, surfaceAt: () => "dry", at: () => ({ x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0 }),
};
const arrow = () => new SteerTouch(1, 188, 114);

interface Frame { time: number; state: RideState; steer: number }

/** Rides a straight, open road at a held speed, with the steering read once a frame as the game does. */
function rider(tuning: BikeTuning) {
  let state: RideState = { ...startingState(1000), speed: SPEED };
  let steer = 0;
  let time = 0;
  return (seconds: number, source: (time: number) => Partial<SteerSource> = () => ({})): Frame[] => {
    const frames: Frame[] = [];
    for (let frame = 0; frame < Math.round(seconds / FRAME_SECONDS); frame++) {
      steer = nextSteer(steer, { ...HANDS_OFF, ...source(frame * FRAME_SECONDS) }, FRAME_SECONDS);
      for (let count = 0; count < FRAME_SECONDS / STEP_SECONDS; count++) {
        const input = { throttle: 0, frontBrake: 0, rearBrake: 0, steer, isLifting: false, isStanding: false };
        state = { ...step(state, input, openRoad, tuning), speed: SPEED };
      }
      time += FRAME_SECONDS;
      frames.push({ time, state, steer });
    }
    return frames;
  };
}

function measure(tuning: BikeTuning) {
  const ride = rider(tuning);
  const touch = arrow();
  const leaning = ride(1.5, () => ({ touch }));
  const settled = leaning.at(-1)!.state.lean;
  const toLean = leaning.find(({ state }) => state.lean >= settled * 0.9)!.time;
  const overshoot = Math.max(...leaning.map(({ state }) => state.lean)) / settled - 1;
  const released = ride(2);
  const lastLeaning = released.findLastIndex(({ state }) => Math.abs(state.lean) > settled * 0.1);
  const toStand = (lastLeaning + 2) * FRAME_SECONDS;
  const otherSide = -Math.min(0, ...released.map(({ state }) => state.lean)) / settled;

  const tapper = rider(tuning);
  const tapTouch = arrow();
  const tap = [...tapper(0.15, () => ({ touch: tapTouch })), ...tapper(4)];
  const tapLean = Math.max(...tap.map(({ state }) => state.lean));
  const tapOffset = tap.at(-1)!.state.d - startingState().d;

  // A thumb a quarter of the way across the pad.
  const held = rider(tuning)(4, () => ({ touch: { steer: 0.4, steerPerSecond: () => 12 } }));
  const headingAt = (seconds: number) => held[Math.round(seconds / FRAME_SECONDS) - 1]!.state.heading;
  const earlyTurn = (headingAt(1.5) - headingAt(1)) / 0.5;
  const lateTurn = (headingAt(3) - headingAt(2.5)) / 0.5;

  // A phone held 8 degrees over by hands that shake by 1.5 degrees either way.
  const shaken = rider(tuning)(3, (time) => ({ tilt: 8 + 1.5 * Math.sin(time * 2 * Math.PI * 9) })).slice(90);
  const leans = shaken.map(({ state }) => state.lean);
  const steers = shaken.map(({ steer }) => steer);
  const wobble = Math.max(...leans) - Math.min(...leans);
  const steerWobble = Math.max(...steers) - Math.min(...steers);

  return { toLean, overshoot, toStand, otherSide, tapLean, tapOffset, earlyTurn, lateTurn, wobble, steerWobble };
}

test.each(BIKES.all)("$id leans and stands up without twitching", ({ tuning }) => {
  const feel = measure(tuning);
  expect(feel.overshoot).toBeLessThan(0.02);
  expect(feel.otherSide).toBeLessThan(0.02);
  expect(feel.toLean).toBeLessThan(1.1);
  expect(feel.toStand).toBeLessThan(1.1);
});

test.each(BIKES.all)("a short tap on an arrow only nudges $id", ({ tuning }) => {
  const feel = measure(tuning);
  expect(feel.tapLean).toBeLessThan(0.12);
  expect(Math.abs(feel.tapOffset)).toBeLessThan(0.6);
});

test.each(BIKES.all)("a steady input keeps $id turning at a steady radius", ({ tuning }) => {
  const { earlyTurn, lateTurn } = measure(tuning);
  expect(lateTurn).toBeGreaterThan(0.03);
  expect(lateTurn / earlyTurn).toBeGreaterThan(0.95);
  expect(lateTurn / earlyTurn).toBeLessThan(1.05);
});

test.each(BIKES.all)("shaking hands do not wobble a tilted $id", ({ tuning }) => {
  expect(measure(tuning).steerWobble).toBeLessThan(0.05);
});
