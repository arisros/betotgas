import { expect, test } from "vitest";
import { ROUTES } from "../../content/catalog";
import { startingState, type RideState } from "../ride/bike";
import { slideDown } from "../ride/crash";
import { Knocks } from "../ride/knocks";
import { createRoad } from "../road/road";
import { ContactWatch, touchOf } from "./contact";
import { isTruck, KINDS, type Vehicle, type VehicleKind } from "./fleet";

const road = createRoad(ROUTES.get(undefined));
const KIND_NAMES = Object.keys(KINDS) as VehicleKind[];
const BIKE_HALF_WIDTH = 0.3;
const BIKE_HALF_LENGTH = 0.95;

const vehicleOf = (kind: VehicleKind, direction: 1 | -1, speed: number): Vehicle => ({
  kind, direction, d: -direction * KINDS[kind].laneOffset, cruise: speed, look: 0, sticker: 0, place: 0, speed,
  isBraking: false, isOnRoad: true, sideSpeed: 0, drift: 0,
});

const rideOf = (change: Partial<RideState>): RideState => ({ ...startingState(100), ...change });

/** Rides straight on past or into one vehicle, frame by frame. */
function meet(ride: RideState, vehicle: Vehicle, vehicleS: number, seconds: number, frame: number): RideState {
  const watch = new ContactWatch();
  let place = vehicleS;
  for (let time = 0; time < seconds; time += frame) {
    ride = watch.check(ride, [vehicle], [place]);
    if (ride.crashes > 0) return ride;
    place += vehicle.speed * vehicle.direction * frame;
    ride = {
      ...ride, s: ride.s + ride.speed * Math.cos(ride.heading) * frame, d: ride.d + ride.speed * Math.sin(ride.heading) * frame,
    };
  }
  return ride;
}

const FRAMES = [1 / 60, 1 / 10];
const cases = KIND_NAMES.flatMap((kind) => FRAMES.map((frame) => ({ kind, frame })));

test.each(cases)("running into the back of a $kind crashes, at $frame s per frame", ({ kind, frame }) => {
  const vehicle = vehicleOf(kind, 1, 7);
  const ride = meet(rideOf({ d: vehicle.d, speed: 16 }), vehicle, 120, 5, frame);
  expect(ride).toMatchObject({ crashes: 1, fall: "barrier" });
  expect(ride.speed).toBeGreaterThan(0);
  expect(ride.speed).toBeLessThan(7);
});

test.each(cases)("meeting a $kind head-on crashes, at $frame s per frame", ({ kind, frame }) => {
  const vehicle = vehicleOf(kind, -1, 9);
  const ride = meet(rideOf({ d: vehicle.d, speed: 28 }), vehicle, 160, 5, frame);
  expect(ride.crashes).toBe(1);
  expect(Math.abs(ride.heading)).toBeLessThan(0.7);
});

test.each(cases)("turning into the side of a $kind crashes, at $frame s per frame", ({ kind, frame }) => {
  const vehicle = vehicleOf(kind, 1, 8);
  const ride = meet(rideOf({ d: vehicle.d + 2.5, speed: 11, heading: -0.35 }), vehicle, 102, 3, frame);
  expect(ride.crashes).toBe(1);
  expect(ride.d).toBeGreaterThan(vehicle.d + KINDS[kind].width / 2);
});

test.each(cases)("passing a $kind by a hand's width does not crash, at $frame s per frame", ({ kind, frame }) => {
  for (const direction of [1, -1] as const) {
    const vehicle = vehicleOf(kind, direction, 8);
    const d = vehicle.d + direction * (KINDS[kind].width / 2 + BIKE_HALF_WIDTH + 0.1);
    const ride = rideOf({ d, speed: 20 });
    const after = meet(ride, vehicle, direction > 0 ? 120 : 200, 5, frame);
    expect(after).toMatchObject({ crashes: 0, speed: 20, d });
  }
});

const TRUCKS = KIND_NAMES.filter(isTruck);
test.each(TRUCKS.flatMap((one) => TRUCKS.map((other) => ({ one, other }))))("a rider fits between a $one and a $other side by side", ({ one, other }) => {
  const watch = new ContactWatch();
  const pair = [vehicleOf(one, 1, 0), vehicleOf(other, -1, 0)];
  for (const d of [-0.4, 0, 0.4]) {
    watch.reset();
    for (let s = 90; s < 110; s += 0.2) expect(watch.check(rideOf({ s, d, speed: 12 }), pair, [100, 100]).crashes).toBe(0);
  }
});

test("rolling up to a vehicle at walking pace stops the bike without a crash", () => {
  const vehicle = vehicleOf("angkot", 1, 0);
  const ride = meet(rideOf({ d: vehicle.d, speed: 1 }), vehicle, 104, 5, 1 / 60);
  expect(ride.crashes).toBe(0);
  expect(ride.speed).toBeCloseTo(0, 5);
  expect(ride.s).toBeLessThan(104 - KINDS.angkot.length / 2 - BIKE_HALF_LENGTH + 0.05);
});

test("a bike put inside a vehicle gets out first, and can hit it after that", () => {
  const watch = new ContactWatch();
  const vehicle = vehicleOf("truck", 1, 0);
  const at = (s: number) => watch.check(rideOf({ s, d: vehicle.d, speed: 10 }), [vehicle], [100]).crashes;
  expect([99, 101, 103, 105].map(at)).toEqual([0, 0, 0, 0]);
  expect(at(103.2)).toBe(1);
});

test("a jump along the road is not a hit on what was in between", () => {
  const watch = new ContactWatch();
  const vehicle = vehicleOf("truck", 1, 0);
  watch.check(rideOf({ s: 60, d: vehicle.d }), [vehicle], [100]);
  expect(watch.check(rideOf({ s: 140, d: vehicle.d }), [vehicle], [100]).crashes).toBe(0);
});

test("a fallen bike stays outside the vehicle, counts one crash and is felt once", () => {
  const watch = new ContactWatch();
  const knocks = new Knocks();
  const vehicle = vehicleOf("truck", -1, 8);
  const felt = (ride: RideState) => knocks.read({
    gearPedal: 0, clutch: 0, frontBrake: 0, rearBrake: 0, frontJolt: 0, rearJolt: 0,
    isDown: ride.crashSecondsLeft > 0, speed: ride.speed,
  });
  let ride = rideOf({ d: vehicle.d, speed: 15 });
  let place = 112;
  let crashKnocks: number[] = [];
  for (let frame = 0; frame < 180; frame++) {
    ride = watch.check(ride, [vehicle], [place]);
    crashKnocks = [...crashKnocks, ...felt(ride).filter(({ kind }) => kind === "crash").map(({ strength }) => strength)];
    vehicle.speed = Math.max(vehicle.speed - 0.1, 0);
    place -= vehicle.speed / 60;
    if (ride.crashSecondsLeft > 0) {
      expect(touchOf(ride, vehicle, place + vehicle.speed / 60)?.depth ?? 0).toBeLessThan(0.05);
      ride = slideDown(ride, road, 1 / 60);
    } else ride = { ...ride, s: ride.s + ride.speed / 60 };
  }
  expect(ride.crashes).toBe(1);
  expect(crashKnocks).toHaveLength(1);
  expect(crashKnocks[0]).toBeGreaterThan(0.55);
});
