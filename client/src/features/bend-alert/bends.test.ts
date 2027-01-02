import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { autopilotInput } from "../../sim/ride/autopilot";
import { type RideState, startingState, step } from "../../sim/ride/bike";
import type { BikeTuning } from "../../sim/ride/tuning";
import { createRoad, LANE_CENTER, TARMAC_HALF_WIDTH } from "../../sim/road/road";
import { type Bend, bendAhead, bendsOn, limitAt, planBends, shapeOf } from "./bends";

const MOST_STEPS = 3000;
const REACTION_STEPS = 48;
const puncak = createRoad(ROUTES.get("puncak"));
const bends = bendsOn(puncak);
const alone = bends.filter(({ start, turn }, index) => turn >= 0.5 && start - (bends[index - 1]?.end ?? 0) > 60);
const hairpin = alone.find((bend) => shapeOf(bend) === "hairpin")!;
const { tuning } = BIKES.get("matic");
const plan = planBends(puncak, tuning, bends);
const hairpinOnly = planBends(puncak, tuning, [hairpin]);
const before = (bend: Bend, metres: number, speed: number): RideState => ({ ...startingState(bend.start - metres), d: LANE_CENTER, speed });
const isOffTheRoad = ({ crashSecondsLeft, d }: RideState) => crashSecondsLeft > 0 || Math.abs(d) > TARMAC_HALF_WIDTH;

/** Rides at full throttle, brakes only while the alert is on, and holds back in the bend. */
function obeys(bend: Bend, bike: BikeTuning): boolean {
  const bikePlan = planBends(puncak, bike, bends);
  let ride = before(bend, 60, 22);
  let isAlertOn = false;
  let wait = 0;
  for (let steps = 0; ride.s < bend.end && steps < MOST_STEPS; steps++) {
    const wasAlertOn: boolean = isAlertOn;
    isAlertOn = bendAhead(bikePlan, ride, wasAlertOn)?.isTooFast ?? false;
    wait = isAlertOn && !wasAlertOn ? REACTION_STEPS : Math.max(wait - 1, 0);
    const brake = isAlertOn && wait === 0 ? 0.5 : 0;
    const throttle = isAlertOn ? 0 : ride.s > bend.start - 5 ? 0.25 : 1;
    ride = step(ride, { ...autopilotInput(ride, puncak, bike, 99), throttle, frontBrake: brake, rearBrake: brake * 0.5 }, puncak, bike);
    if (isOffTheRoad(ride)) return false;
  }
  return ride.s >= bend.end;
}

/** Rides through the bend at one speed, without braking. */
function holds(bend: Bend, speed: number, bike: BikeTuning): boolean {
  let ride = before(bend, 30, speed);
  for (let steps = 0; ride.s < bend.end && steps < MOST_STEPS; steps++) {
    ride = { ...step(ride, { ...autopilotInput(ride, puncak, bike, 99), throttle: 0.3, frontBrake: 0, rearBrake: 0 }, puncak, bike), speed };
    if (isOffTheRoad(ride)) return false;
  }
  return true;
}

test.each(BIKES.all.map(({ id, tuning: bike }) => [id, bike] as const))("a rider on %s who brakes when the alert says so stays on the road", (_, bike) => {
  expect(alone.length).toBeGreaterThan(10);
  expect(alone.filter((bend) => !obeys(bend, bike)).map(({ start }) => start)).toEqual([]);
});

test.each(BIKES.all.map(({ id, tuning: bike }) => [id, bike] as const))("the alert leaves %s alone until it is close to what it can hold", (_, bike) => {
  const tight = alone.filter((bend) => shapeOf(bend) !== "slight" && bend.radius <= 45);
  expect(tight.length).toBeGreaterThan(5);
  for (const bend of tight) expect(holds(bend, limitAt(bend.peak, puncak, bike) * 0.9 * 1.3, bike)).toBe(false);
});

test("a rider at a safe speed sees the bend and no alert", () => {
  const speed = limitAt(hairpin.peak, puncak, tuning) * 0.85;
  for (let metres = 25; metres >= 0; metres--) {
    expect(bendAhead(hairpinOnly, before(hairpin, metres, speed))).toEqual({ shape: "hairpin", side: hairpin.side, isTooFast: false });
  }
});

test("the alert points at the curve that is too fast, not at a bend further on", () => {
  const baduy = createRoad(ROUTES.get("baduy"));
  const ahead = bendAhead(planBends(baduy, tuning), { ...startingState(2358), speed: 100 / 3.6 });
  expect(ahead).toEqual({ shape: "slight", side: baduy.at(2380).curvature > 0 ? "right" : "left", isTooFast: true });
});

test("hot brakes bring the alert on earlier", () => {
  const speeds = Array.from({ length: 200 }, (_, index) => 15 + index * 0.1);
  const firstAlert = (heat: number) =>
    speeds.find((speed) => bendAhead(plan, { ...before(hairpin, 30, speed), frontHeat: heat, rearHeat: heat })?.isTooFast)!;
  expect(firstAlert(1)).toBeLessThan(firstAlert(0));
});

test("less grip asks for a lower speed", () => {
  expect(limitAt(hairpin.peak, puncak, { ...tuning, tyreGrip: 0.5 })).toBeLessThan(limitAt(hairpin.peak, puncak, tuning));
});

test("a bend turns to the side the road turns to", () => {
  for (const { peak, side } of bends) expect(puncak.at(peak).curvature > 0).toBe(side === "right");
});

test("nothing is shown at walking pace", () => {
  expect(bendAhead(hairpinOnly, before(hairpin, 10, 1))).toBeNull();
});

test("on a fork the alert and the sign follow the bends of the fork", () => {
  const batu = createRoad(ROUTES.get("batu"));
  const batuPlan = planBends(batu, tuning);
  const onFork = bendsOn(batu).filter(({ start, turn }) => batu.isOnFork(start) && turn >= 0.5);
  expect(onFork.length).toBeGreaterThan(2);
  for (const bend of onFork) {
    const ride = { ...before(bend, 20, limitAt(bend.peak, batu, tuning) * 0.5), d: LANE_CENTER };
    expect(bendAhead(batuPlan, ride)).not.toBeNull();
    expect(bendAhead(batuPlan, { ...ride, speed: 25 })?.isTooFast).toBe(true);
  }
});

test("a rider turning into the fork is shown its bends, not the bend of the road at the mouth", () => {
  const batu = createRoad(ROUTES.get("batu"));
  const { at, side } = batu.route.fork!;
  // Without limits nothing is too fast, which leaves only the sign for the next bend.
  const signsOnly = { ...planBends(batu, tuning), limits: new Float64Array(0), forkLimits: new Float64Array(0) };
  const first = bendsOn(batu).find(({ start, turn }) => batu.isOnFork(start) && turn >= 0.5)!;
  const speed = (first.start - batu.forkPlace(at) + 30) / 3;
  const ride = { ...startingState(at - 10), speed };
  const turningIn = { ...ride, d: LANE_CENTER + side * 1.5 };
  expect(bendAhead(signsOnly, { ...ride, d: LANE_CENTER })).toEqual({ shape: "sharp", side: "right", isTooFast: false });
  expect(bendAhead(signsOnly, turningIn)).toEqual({ shape: shapeOf(first), side: first.side, isTooFast: false });
});
