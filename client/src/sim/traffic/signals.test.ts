import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad } from "../road/road";
import { autopilotInput } from "../ride/autopilot";
import { startingState, step } from "../ride/bike";
import { Bus } from "./bus";
import { ContactWatch } from "./contact";
import { KINDS, type Vehicle, type VehicleKind } from "./fleet";
import { lightAt, SIGNAL_CYCLE, SIGNALS } from "./lights";
import { alongRoad, Traffic, type RoadUser } from "./traffic";

const road = createRoad(ROUTES.get("batu"));
const [signal] = SIGNALS.batu!;
const FRAME = 1 / 60;
/** Seconds into the cycle at which red begins. */
const RED_FROM = 15;

/** A road with one vehicle on it, `back` metres before the first stop line, and a clock that runs with the test. */
function approaching(kind: VehicleKind, direction: 1 | -1, back: number, startAt: number) {
  const time = { now: startAt };
  const traffic = new Traffic(road, "signals", () => time.now);
  const speed = KINDS[kind].fastestCruise;
  const line = signal!.s - direction * signal!.stop;
  const s = line - direction * (back + KINDS[kind].length / 2);
  const vehicle: Vehicle = {
    kind, direction, d: -direction * KINDS[kind].laneOffset, cruise: speed, look: 0, sticker: 0,
    place: direction > 0 ? s - road.start : road.end - s, speed, isBraking: false, isOnRoad: true, sideSpeed: 0, drift: 0,
  };
  traffic.vehicles.splice(0, Infinity, vehicle);
  /** How far the front is past the line. */
  const past = () => (alongRoad(road, direction, vehicle.place) - line) * direction + KINDS[kind].length / 2;
  const run = (seconds: number) => {
    for (let frame = 0; frame < seconds / FRAME; frame++) {
      time.now += FRAME;
      traffic.update(FRAME, [], false);
    }
  };
  return { vehicle, past, run };
}

test.each(["angkot", "truck", "motorbike"] as const)("an %s stops at the line on red, either way, and leaves on green", (kind) => {
  for (const direction of [1, -1] as const) {
    const { vehicle, past, run } = approaching(kind, direction, 60, RED_FROM);
    run(SIGNAL_CYCLE - RED_FROM - 0.5);
    expect(vehicle.speed).toBeLessThan(0.3);
    expect(past()).toBeLessThan(0.5);
    expect(past()).toBeGreaterThan(-4);
    run(8);
    expect(past()).toBeGreaterThan(5);
  }
});

test("a vehicle too close to stop when the light turns yellow drives on", () => {
  const { vehicle, past, run } = approaching("angkot", 1, 3, RED_FROM - 3);
  run(2);
  expect(past()).toBeGreaterThan(0);
  expect(vehicle.speed).toBeGreaterThan(8);
});

test("vehicles queue behind each other at red", () => {
  const time = { now: RED_FROM };
  const traffic = new Traffic(road, "queue", () => time.now);
  const vehicles = [30, 50, 70].map((back): Vehicle => ({
    kind: "angkot", direction: 1, d: -KINDS.angkot.laneOffset, cruise: 9, look: 0, sticker: 0,
    place: signal!.s - back - road.start, speed: 9, isBraking: false, isOnRoad: true, sideSpeed: 0, drift: 0,
  }));
  traffic.vehicles.splice(0, Infinity, ...vehicles);
  for (let frame = 0; frame < 14 / FRAME; frame++) traffic.update(FRAME, [], false);
  const [first, second, third] = vehicles.map(({ place }) => place);
  expect(first! - second!).toBeGreaterThan(KINDS.angkot.length);
  expect(second! - third!).toBeGreaterThan(KINDS.angkot.length);
  expect(first! - second!).toBeLessThan(KINDS.angkot.length + 4);
  for (const { speed } of vehicles) expect(speed).toBeLessThan(0.3);
});

// No bus runs this road today, so one is put on it here.
test("the fast bus never crosses a stop line on red", () => {
  const line = signal!.s - signal!.stop;
  const front = (bus: Bus) => bus.s + KINDS.bus.length / 2;
  let waits = 0;
  // Start times across a whole cycle, so it meets the light in every phase.
  for (let start = 0; start < SIGNAL_CYCLE; start++) {
    const bus = new Bus(road, "bus");
    // A rider far ahead keeps it at full speed.
    const rider: RoadUser = { s: signal!.s + 190, d: -3, speed: 34, isDown: false };
    Object.assign(bus.vehicle, { place: line - 260 - road.start, speed: 40, isOnRoad: true });
    for (let now = start; now < start + 40; now += FRAME) {
      const before = front(bus);
      bus.step(FRAME, [rider], [], false, now);
      if (before <= line + 1 && front(bus) > line + 1) expect(lightAt(now), `start ${start}`).not.toBe("red");
      if (bus.vehicle.speed < 0.3) waits++;
    }
    expect(front(bus), `start ${start}`).toBeGreaterThan(line);
  }
  expect(waits).toBeGreaterThan(0);
}, 60_000);

test.each(["ROOM1", "ROOM2", "ROOM3"])("the autopilot finishes through the traffic at the lights without a fall, room %s", (room) => {
  const bike = BIKES.all[0]!;
  const time = { now: 0 };
  const traffic = new Traffic(road, room, () => time.now);
  const contacts = new ContactWatch();
  let ride = startingState();
  for (let frame = 0; frame < 30 * 60 / FRAME && !ride.finished; frame++) {
    for (let substep = 0; substep < 2; substep++) ride = step(ride, autopilotInput(ride, road, bike.tuning), road, bike.tuning);
    time.now += FRAME;
    traffic.update(FRAME, [{ s: ride.s, d: ride.d, speed: ride.speed * Math.cos(ride.heading), isDown: false }], true);
    const fastest = Math.max(traffic.followingSpeed({ ...ride, isDown: false }), ride.speed - 8 * FRAME);
    if (fastest < ride.speed) ride = { ...ride, speed: fastest };
    ride = contacts.check(ride, traffic.everyVehicle, traffic.everyVehicle.map((vehicle) => traffic.shownAt(vehicle)));
  }
  expect(ride.finished).toBe(true);
  expect(ride.crashes).toBe(0);
}, 60_000);
