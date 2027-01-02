import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { autopilotInput } from "../../sim/ride/autopilot";
import { startingState, step, STEP_SECONDS } from "../../sim/ride/bike";
import { createRoad } from "../../sim/road/road";
import { bestScoresFrom, improvedBy } from "./best";
import { FlowScore } from "./flow";

const road = createRoad(ROUTES.get("bukit-kopi"));
const FULL_MULTIPLIER = 4;

/** Rides the whole road. Restless hands swing the bars left and right all the way. */
function ride(topSpeed: number, tuning = BIKES.get("matic").tuning, restlessness = 0, stepsPerFrame = 2) {
  let state = startingState(10);
  const score = new FlowScore(state.s);
  let seconds = 0;
  while (!state.finished && seconds < 300) {
    for (let index = 0; index < stepsPerFrame; index++) {
      const input = autopilotInput(state, road, tuning, topSpeed);
      const swing = Math.floor(seconds * 2.5) % 2 ? restlessness : -restlessness;
      state = step(state, { ...input, steer: input.steer + swing }, road, tuning);
      seconds += STEP_SECONDS;
    }
    score.update(state, stepsPerFrame * STEP_SECONDS);
  }
  return { points: score.points, seconds, metres: state.s - 10 };
}

const smooth = {
  s: 100, d: -1.6, speed: 12, acceleration: 0, leanRate: 0, frontSlide: 0, rearSlide: 0, barrierTouch: 0, crashSecondsLeft: 0,
};

function rideSmoothly(score: FlowScore, from: number, metres: number): void {
  for (let ridden = 0.2; ridden <= metres; ridden += 0.2) score.update({ ...smooth, s: from + ridden }, 1 / 60);
}

test.each(BIKES.all)("a smooth ride on $id earns more than a faster and restless one", ({ tuning }) => {
  const calm = ride(12.5, tuning);
  const wild = ride(24, tuning, 0.35);
  expect(wild.seconds).toBeLessThan(calm.seconds);
  expect(calm.points).toBeGreaterThan(wild.points * 1.5);
  expect(calm.points).toBeGreaterThan(calm.metres * 2);
});

test("speed alone hardly changes the points", () => {
  const [slow, quick] = [ride(9), ride(16)];
  expect(Math.abs(slow.points - quick.points)).toBeLessThan(slow.points * 0.1);
});

test("a slow phone counts the same as a fast one", () => {
  const [at60, at30] = [ride(12.5), ride(12.5, undefined, 0, 4)];
  expect(Math.abs(at60.points - at30.points)).toBeLessThan(at60.points * 0.01);
});

test("a crash ends the flow and keeps the points", () => {
  const score = new FlowScore(100);
  rideSmoothly(score, 100, 500);
  expect(score.multiplier).toBeCloseTo(FULL_MULTIPLIER, 1);
  const before = score.points;
  score.update({ ...smooth, s: 600, crashSecondsLeft: 2 }, 1 / 60);
  expect(score.flow).toBe(0);
  expect(score.points).toBe(before);
});

test("riding on the grass and along the barrier costs flow", () => {
  for (const mistake of [{ d: -4 }, { barrierTouch: 1 }, { leanRate: 1.2 }, { acceleration: -8 }, { rearSlide: 0.9 }]) {
    const score = new FlowScore(100);
    rideSmoothly(score, 100, 500);
    for (let frame = 1; frame <= 60; frame++) score.update({ ...smooth, ...mistake, s: 600 + frame * 0.2 }, 1 / 60);
    expect(score.flow, JSON.stringify(mistake)).toBeLessThan(0.5);
  }
});

test("a metre counts once, so going back and forth or jumping ahead earns nothing", () => {
  const score = new FlowScore(100);
  rideSmoothly(score, 100, 50);
  const before = score.points;
  rideSmoothly(score, 100, 50);
  score.update({ ...smooth, s: 900 }, 1 / 60);
  expect(score.points).toBe(before);
});

test("the best score of each road is kept apart, and only a better one replaces it", () => {
  const best = improvedBy({}, "lawu", 900)!;
  expect(best).toEqual({ lawu: 900 });
  expect(improvedBy(best, "lawu", 900)).toBeNull();
  expect(improvedBy(best, "puncak", 10)).toEqual({ lawu: 900, puncak: 10 });
  expect(improvedBy({}, "lawu", 0)).toBeNull();
});

test("damaged progress gives no best scores", () => {
  for (const saved of [undefined, null, 7, "x", {}, { best: null }, { best: [] }, { best: { lawu: "9", puncak: -1, pujon: 1.5 } }]) {
    expect(bestScoresFrom(saved)).toEqual({});
  }
  expect(bestScoresFrom({ best: { lawu: 9, puncak: "x" } })).toEqual({ lawu: 9 });
});
