import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { BARRIER_OFFSET, createRoad, type Road, type Surface } from "../road/road";
import { startingState, step, STEP_SECONDS, type RideInput, type RideState } from "./bike";

const realRoad = createRoad(ROUTES.get("bukit-kopi"));
const matic = BIKES.get("matic").tuning;
const coast: RideInput = { throttle: 0, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };
const kmh = (value: number) => value / 3.6;

function plainRoad({ curvature = 0, grade = 0, surface = "dry" as Surface, grip = 1 } = {}): Road {
  return {
    ...realRoad, length: 100_000, bumpHeight: () => 0, edgeAt: () => BARRIER_OFFSET, isWalled: () => true, gripAt: () => grip, steadyGripAt: () => grip, surfaceAt: () => surface,
    at: () => ({ x: 0, y: 0, z: 0, heading: 0, curvature, grade }),
  };
}

const down = (speed: number, state: Partial<RideState> = {}): RideState =>
  ({ ...startingState(100, 0), speed, lean: 0.6, crashSecondsLeft: 60, crashes: 1, ...state });

/** Steps until the bike lies still, and gives every state on the way. */
function slideToRest(state: RideState, road = plainRoad()): RideState[] {
  const states = [state];
  while (states.at(-1)!.speed > 0 && states.length < 10_000) states.push(step(states.at(-1)!, coast, road, matic));
  return states;
}
const slideLength = (speed: number, road?: Road) => slideToRest(down(speed), road).at(-1)!.s - 100;

function hitBarrier(degrees: number, speed = kmh(60)): { before: RideState; after: RideState } {
  let before: RideState = { ...startingState(100, BARRIER_OFFSET - 0.3), speed, heading: (degrees * Math.PI) / 180 };
  for (let tick = 0; tick < 200; tick++) {
    const after = step(before, coast, plainRoad(), matic);
    if (after.crashes || after.scraping) return { before, after };
    before = after;
  }
  throw new Error("never reached the barrier");
}

test("a bike on its side slides as far as a measured one", () => {
  expect(slideLength(kmh(60))).toBeGreaterThan(29);
  expect(slideLength(kmh(60))).toBeLessThan(34);
  expect(slideLength(kmh(30))).toBeLessThan(slideLength(kmh(60)) / 3.5);
});

test("a wet road lets it slide further and the verge stops it sooner", () => {
  const dry = slideLength(kmh(60));
  expect(slideLength(kmh(60), plainRoad({ surface: "wet" }))).toBeGreaterThan(dry * 1.05);
  expect(slideLength(kmh(60), plainRoad({ surface: "verge" }))).toBeLessThan(dry * 0.75);
});

test("it slides further downhill", () => {
  expect(slideLength(kmh(40), plainRoad({ grade: -0.1 }))).toBeGreaterThan(slideLength(kmh(40), plainRoad({ grade: 0.1 })) * 1.3);
});

test("it slides on in the direction it was going, not along the bend", () => {
  expect(slideToRest(down(kmh(30), { heading: 0.3 })).at(-1)!.d).toBeGreaterThan(1.5);
  expect(slideToRest(down(kmh(40)), plainRoad({ curvature: 1 / 48 })).at(-1)!.d).toBeLessThan(-1.5);
});

test("the rider gets up after the bike has stopped, and never waits much over four seconds", () => {
  const secondsDown = (speed: number) => {
    let state = step({ ...startingState(100, 0), speed, lean: 0.6, frontSlide: 1.2, unsteadiness: 0.999 }, { ...coast, frontBrake: 1 }, plainRoad({ grip: 0.4 }), matic);
    expect(state.crashes).toBe(1);
    let seconds = 0;
    let lastSpeed = state.speed;
    for (; state.crashSecondsLeft > 0; seconds += STEP_SECONDS) {
      lastSpeed = state.speed;
      state = step(state, coast, plainRoad(), matic);
    }
    return { seconds, lastSpeed };
  };
  expect(secondsDown(kmh(30)).lastSpeed).toBe(0);
  expect(secondsDown(kmh(30)).seconds).toBeLessThan(3.2);
  expect(secondsDown(kmh(50)).lastSpeed).toBe(0);
  expect(secondsDown(kmh(100)).seconds).toBeLessThan(4.6);
});

test("a steeper hit on the barrier takes more speed", () => {
  const speeds = [20, 45, 85].map((degrees) => {
    const { before, after } = hitBarrier(degrees);
    expect(after).toMatchObject({ crashes: 1, fall: "barrier" });
    return after.speed / before.speed;
  });
  expect(speeds[0]).toBeGreaterThan(0.7);
  expect(speeds[1]).toBeLessThan(0.45);
  expect(speeds[2]).toBeLessThan(0.25);
});

test("the barrier throws the bike back onto the road", () => {
  const { after } = hitBarrier(30);
  const states = slideToRest(after);
  expect(states.at(-1)!.d).toBeLessThan(BARRIER_OFFSET - 0.3);
  for (const { d } of states) expect(Math.abs(d)).toBeLessThanOrEqual(BARRIER_OFFSET);
});

test("a bike that lies towards the barrier stays on this side of it", () => {
  const towards = slideToRest(down(kmh(40), { d: 4.5, heading: 0.1, lean: 0.6 })).at(-1)!;
  const away = slideToRest(down(kmh(40), { d: 4.5, heading: 0.1, lean: -0.6 })).at(-1)!;
  expect(towards.d).toBeLessThan(BARRIER_OFFSET - 0.7);
  expect(away.d).toBeGreaterThan(towards.d);
});

test("a glancing touch scrapes along the barrier without a crash", () => {
  expect(hitBarrier(8).after).toMatchObject({ crashes: 0, scraping: true, fall: null });
});

test("a sliding bike never gains speed from the barrier", () => {
  for (const heading of [-1.5, -0.8, -0.2, 0.2, 0.8, 1.5]) {
    const states = slideToRest(down(kmh(80), { heading, d: Math.sign(heading) * 3 }));
    states.slice(1).forEach((state, index) => expect(state.speed).toBeLessThanOrEqual(states[index]!.speed));
  }
});

const sliding = (rearSlide: number, lean = 0.5, unsteadiness = 0): RideState => ({ ...startingState(100, 0), speed: kmh(50), lean, rearSlide, unsteadiness });

test("shutting the throttle late in a deep rear slide throws the bike over to the other side", () => {
  for (const side of [-1, 1]) {
    const thrown = step(sliding(0.85, side * 0.5, 0.8), { ...coast, steer: side * 0.6 }, plainRoad(), matic);
    expect(thrown).toMatchObject({ crashes: 1, fall: "highside" });
    expect(Math.sign(slideToRest(thrown).at(-1)!.lean)).toBe(-side);
  }
});

test("a shallow rear slide is saved by easing off", () => {
  let state = sliding(0.5);
  for (let time = 0; time < 1; time += STEP_SECONDS) state = step(state, { ...coast, steer: 0.6 }, plainRoad(), matic);
  expect(state.crashes).toBe(0);
  expect(state.rearSlide).toBeLessThan(0.1);
});

test("a lost tyre drops the bike on the side it leans to, and only a lost rear swings the tail far", () => {
  const front = step({ ...sliding(0, 0.5, 0.999), frontSlide: 1.2 }, { ...coast, frontBrake: 1, steer: 0.6 }, plainRoad({ grip: 0.4 }), matic);
  const rear = step(sliding(1.2, 0.5, 0.999), { ...coast, throttle: 1, steer: 0.6 }, plainRoad({ grip: 0.5 }), matic);
  expect(front.fall).toBe("front");
  expect(rear.fall).toBe("rear");
  expect(slideToRest(front).at(-1)!.lean).toBeGreaterThan(1.2);
  expect(Math.abs(slideToRest(rear).at(-1)!.spin)).toBeGreaterThan(Math.abs(slideToRest(front).at(-1)!.spin));
});

/** Rides with a tyre that is already lost, and gives every state until the bike falls or the time is up. */
function rideLost(lost: Partial<RideState>, inputAt: (seconds: number) => Partial<RideInput>, grip: number, seconds = 2): RideState[] {
  const states: RideState[] = [{ ...sliding(0), ...lost }];
  for (let time = 0; time < seconds && !states.at(-1)!.crashes; time += STEP_SECONDS) {
    states.push(step(states.at(-1)!, { ...coast, steer: 0.9, ...inputAt(time) }, plainRoad({ grip }), matic));
  }
  return states;
}

test("a tyre that is barely lost makes the bike sway before it falls", () => {
  for (const side of [-1, 1]) {
    const states = rideLost({ rearSlide: 1, lean: side * 0.5 }, () => ({ throttle: 1, steer: side * 0.9 }), 0.5);
    expect(states.at(-1)!.fall).toBe("rear");
    expect(states.length * STEP_SECONDS).toBeGreaterThan(0.4);
    const turns = states.slice(1).filter(({ leanRate }, index) => leanRate * states[index]!.leanRate < 0);
    expect(turns.length).toBeGreaterThanOrEqual(2);
  }
});

test("easing off early in the wobble saves the bike", () => {
  const states = rideLost({ rearSlide: 1 }, (seconds) => (seconds < 0.2 ? { throttle: 1 } : { steer: 0.3 }), 0.5);
  expect(states.at(-1)!).toMatchObject({ crashes: 0, unsteadiness: 0, swayPhase: 0 });
});

test("a locked front wheel in a bend drops the bike at once", () => {
  const states = rideLost({ frontSlide: 1, frontLock: 1 }, () => ({ frontBrake: 1 }), 0.68);
  expect(states.at(-1)!.fall).toBe("front");
  expect(states.length * STEP_SECONDS).toBeLessThan(0.05);
});
