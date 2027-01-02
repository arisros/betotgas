import { expect, test } from "vitest";
import { ROUTES } from "../../content/catalog";
import { createRoad, TARMAC_HALF_WIDTH } from "../road/road";
import { startingState } from "../ride/bike";
import { ContactWatch } from "./contact";
import { createFleet, isTruck, KINDS, type Vehicle, type VehicleKind } from "./fleet";
import { drivenLength, Traffic, type RoadUser } from "./traffic";

const ROADS = ROUTES.all.map(createRoad);
const [road] = ROADS as [ReturnType<typeof createRoad>];
const PUNCAK = createRoad(ROUTES.get("puncak"));
const ROOMS = Array.from({ length: 40 }, (_, index) => `puncak/ROOM${index}`);
const FRAME = 1 / 60;

const rider = (change: Partial<RoadUser>): RoadUser => ({ s: 0, d: -1.6, speed: 0, isDown: false, ...change });

/** A road with one vehicle on it, 100 m into the route. */
function lonely(kind: VehicleKind, direction: 1 | -1, change: Partial<Vehicle> = {}): { traffic: Traffic; vehicle: Vehicle } {
  const traffic = new Traffic(road, "lonely");
  const cruise = KINDS[kind].fastestCruise;
  const vehicle: Vehicle = {
    kind, direction, d: -direction * KINDS[kind].laneOffset, cruise, look: 0, sticker: 0, place: 100 + (direction > 0 ? -road.start : road.end - road.length), speed: cruise,
    isBraking: false, isOnRoad: true, sideSpeed: 0, drift: 0, ...change,
  };
  traffic.vehicles.splice(0, Infinity, vehicle);
  return { traffic, vehicle };
}

test("the same seed gives the same vehicles and another seed does not", () => {
  expect(createFleet(road, "ABC234")).toEqual(createFleet(road, "ABC234"));
  expect(createFleet(road, "ABC234")).not.toEqual(createFleet(road, "ABC235"));
});

test("two in five vehicles on Puncak are trucks, half of them box trucks, in every room", () => {
  for (const room of ROOMS) {
    const fleet = createFleet(PUNCAK, room);
    expect(createFleet(PUNCAK, room)).toEqual(fleet);
    const countOf = (kind: VehicleKind) => fleet.filter((vehicle) => vehicle.kind === kind).length;
    const shareOf = (kind: VehicleKind) => countOf(kind) / fleet.length;
    // The last hand of each lane may be cut short.
    for (const kind of ["truck", "boxTruck"] as const) expect(Math.abs(countOf(kind) - fleet.length / 5)).toBeLessThanOrEqual(2);
    expect(shareOf("angkot")).toBeGreaterThan(0.2);
    expect(shareOf("motorbike")).toBeGreaterThan(0.2);
  }
});

test("both lanes on Puncak have a chicken truck and a pickup with pigs, in every room", () => {
  for (const room of ROOMS) {
    for (const direction of [1, -1]) {
      const kinds = createFleet(PUNCAK, room).filter((vehicle) => vehicle.direction === direction).map(({ kind }) => kind);
      expect(kinds).toEqual(expect.arrayContaining(["chickenTruck", "pigPickup"]));
    }
  }
});

test("a truck is one of the first two vehicles of a lane on Puncak, and one of any five in a row, in every room", () => {
  for (const room of ROOMS) {
    for (const direction of [1, -1]) {
      const lane = createFleet(PUNCAK, room).filter((vehicle) => vehicle.direction === direction).map(({ kind }) => isTruck(kind));
      expect(lane.slice(0, 2)).toContain(true);
      for (let first = 0; first + 5 <= lane.length; first++) expect(lane.slice(first, first + 5)).toContain(true);
    }
  }
});

test("box trucks only drive on Puncak", () => {
  for (const road of ROADS.filter(({ route }) => route.id !== "puncak")) {
    expect(createFleet(road, "others").map(({ kind }) => kind)).not.toContain("boxTruck");
  }
});

test("each lane of every route has one tahu bulat pickup, and it is slow enough to catch", () => {
  for (const road of ROADS.filter(({ length }) => length > 1000)) {
    for (const direction of [1, -1]) {
      const sellers = createFleet(road, "tofu").filter((vehicle) => vehicle.direction === direction && vehicle.kind === "tofuPickup");
      expect(sellers, road.route.id).toHaveLength(1);
      expect(sellers[0]!.cruise).toBeLessThanOrEqual(KINDS.angkot.slowestCruise);
    }
  }
});

test("each truck has another sticker than the truck before it", () => {
  const stickers = createFleet(PUNCAK, "stickers").filter(({ kind }) => isTruck(kind)).map(({ sticker }) => sticker);
  stickers.slice(1).forEach((sticker, index) => expect(sticker).toBe(stickers[index]! + 1));
});

test.each([1, -1] as const)("a rider at 43 km/h passes a truck in each lane in the first minute, direction %i", (direction) => {
  for (const room of ROOMS.slice(0, 8)) {
    const traffic = new Traffic(PUNCAK, room);
    const user = rider({ s: direction > 0 ? 10 : PUNCAK.length - 10, d: 0, speed: 12 * direction });
    const isAhead = (vehicle: Vehicle) => (traffic.shownAt(vehicle) - user.s) * direction > 0;
    const trucksAhead = traffic.vehicles.filter((vehicle) => isTruck(vehicle.kind) && isAhead(vehicle));
    for (let time = 0; time < 60; time += FRAME) {
      user.s += user.speed * FRAME;
      traffic.update(FRAME, [user], false);
    }
    const passed = trucksAhead.filter((vehicle) => vehicle.isOnRoad && !isAhead(vehicle));
    expect(new Set(passed.map((vehicle) => vehicle.direction)), room).toEqual(new Set([1, -1]));
  }
}, 30_000);

test.each([0, 1, 2])("a rider can overtake everything on Puncak along the centre line, third %i of the road", (third) => {
  for (const room of ROOMS.slice(0, 3)) {
    const traffic = new Traffic(PUNCAK, room);
    const watch = new ContactWatch();
    const overtaken = new Set<Vehicle>();
    for (let s = 10 + (third * PUNCAK.length) / 3; s < ((third + 1) * PUNCAK.length) / 3; s += 16 * FRAME) {
      traffic.update(FRAME, [rider({ s, d: 0, speed: 16 })], true);
      const places = traffic.vehicles.map((vehicle) => traffic.shownAt(vehicle));
      if (watch.check({ ...startingState(s, 0), speed: 16 }, traffic.vehicles, places).crashes > 0) expect.fail(`${room} at ${s} m`);
      traffic.vehicles.forEach((vehicle, index) => {
        if (vehicle.isOnRoad && vehicle.direction > 0 && isTruck(vehicle.kind) && Math.abs(places[index]! - s) < 1) overtaken.add(vehicle);
      });
    }
    expect(overtaken.size).toBeGreaterThan(3);
  }
}, 30_000);

test("every vehicle fits in its own lane, and a rider fits between the two", () => {
  for (const { width, laneOffset } of Object.values(KINDS)) {
    expect(laneOffset + width / 2).toBeLessThan(TARMAC_HALF_WIDTH);
    expect(laneOffset - width / 2).toBeGreaterThan(0.7);
  }
  for (const { d, direction } of createFleet(road, "lanes")) expect(Math.sign(d)).toBe(-direction);
});

test.each(ROADS)("vehicles keep their lane and their distance for ten minutes on $route.id", (road) => {
  const traffic = new Traffic(road, "ten minutes");
  const lanes = traffic.vehicles.map(({ d }) => d);
  for (let frame = 0; frame < 600 / 0.05; frame++) {
    traffic.update(0.05, [], true);
    for (const direction of [1, -1]) {
      const lane = traffic.vehicles.filter((one) => one.isOnRoad && one.direction === direction).sort((a, b) => a.place - b.place);
      for (let index = 1; index < lane.length; index++) {
        const [behind, ahead] = [lane[index - 1]!, lane[index]!];
        const gap = ahead.place - behind.place - (KINDS[ahead.kind].length + KINDS[behind.kind].length) / 2;
        if (gap <= 1) expect(gap).toBeGreaterThan(1);
      }
    }
  }
  expect(traffic.vehicles.map(({ d }) => d)).toEqual(lanes);
  expect(traffic.vehicles.filter(({ isOnRoad }) => isOnRoad).length).toBeGreaterThan(traffic.vehicles.length * 0.7);
}, 30_000);

test.each(ROADS)("vehicles slow down for the bends of $route.id", (road) => {
  const traffic = new Traffic(road, "bends");
  let hardest = 0;
  let slowest = Infinity;
  for (let time = 0; time < 200; time += FRAME) {
    traffic.update(FRAME, [], true);
    for (const vehicle of traffic.vehicles) {
      if (!vehicle.isOnRoad) continue;
      const sideways = vehicle.speed ** 2 * Math.abs(road.at(traffic.shownAt(vehicle)).curvature);
      hardest = Math.max(hardest, sideways / KINDS[vehicle.kind].bendComfort);
      slowest = Math.min(slowest, vehicle.speed / vehicle.cruise);
    }
  }
  expect(hardest).toBeLessThan(1.15);
  expect(slowest).toBeLessThan(0.85);
});

test.each(["angkot", "truck", "boxTruck", "chickenTruck", "pigPickup", "tofuPickup", "motorbike"] as const)("a %s follows a slow rider without touching", (kind) => {
  const { traffic, vehicle } = lonely(kind, 1);
  const ahead = rider({ s: 130, d: vehicle.d, speed: 3 });
  let hasBraked = false;
  for (let time = 0; time < 30; time += FRAME) {
    ahead.s += ahead.speed * FRAME;
    traffic.update(FRAME, [ahead], false);
    hasBraked ||= vehicle.isBraking;
    expect(ahead.s - traffic.shownAt(vehicle)).toBeGreaterThan(KINDS[kind].length / 2 + 1);
  }
  expect(vehicle.speed).toBeCloseTo(3, 0);
  expect(hasBraked).toBe(true);
});

test.each([1, -1] as const)("a vehicle stops for a rider who lies in its lane, direction %i", (direction) => {
  const { traffic, vehicle } = lonely("truck", direction);
  const s = direction > 0 ? 118 : road.length - 118;
  for (let time = 0; time < 10; time += FRAME) traffic.update(FRAME, [rider({ s, d: vehicle.d, isDown: true })], false);
  expect(vehicle.speed).toBeLessThan(0.05);
  expect(Math.abs(traffic.shownAt(vehicle) - s)).toBeGreaterThan(KINDS.truck.length / 2 + 1);
});

test("a vehicle brakes for a rider who comes towards it in its lane", () => {
  const { traffic, vehicle } = lonely("angkot", -1);
  const oncoming = rider({ s: road.length - 160, d: vehicle.d, speed: 10 });
  for (let time = 0; time < 2.4; time += FRAME) {
    oncoming.s += oncoming.speed * FRAME;
    traffic.update(FRAME, [oncoming], false);
  }
  expect(vehicle.isBraking).toBe(true);
  expect(vehicle.speed).toBeLessThan(vehicle.cruise / 2);
});

test("a rider in the other lane or already past does not slow a vehicle down", () => {
  const alone = lonely("truck", -1);
  const met = lonely("truck", -1);
  const passed = lonely("angkot", 1);
  const free = lonely("angkot", 1);
  for (let time = 0; time < 3; time += FRAME) {
    alone.traffic.update(FRAME, [], false);
    met.traffic.update(FRAME, [rider({ s: road.length - 130, speed: 10 })], false);
    free.traffic.update(FRAME, [], false);
    passed.traffic.update(FRAME, [rider({ s: 95, d: passed.vehicle.d })], false);
  }
  expect(met.vehicle.place).toBe(alone.vehicle.place);
  expect(passed.vehicle.place).toBe(free.vehicle.place);
});

test("a vehicle comes back in where no rider can see it", () => {
  const { traffic, vehicle } = lonely("angkot", 1, { place: drivenLength(road) - 1 });
  const riders = [rider({ s: 10 })];
  for (let frame = 0; frame < 60; frame++) traffic.update(FRAME, riders, false);
  expect(vehicle.isOnRoad).toBe(false);
  traffic.update(FRAME, riders, true);
  expect(vehicle.isOnRoad).toBe(true);
  expect(traffic.shownAt(vehicle) - 10).toBeGreaterThanOrEqual(220);
});

test.each([1, -1] as const)("vehicles drive in and out where the road is out of sight, direction %i", (direction) => {
  const { traffic, vehicle } = lonely("angkot", direction, { place: 0 });
  expect(traffic.shownAt(vehicle)).toBe(direction > 0 ? road.start : road.end);
  vehicle.place = drivenLength(road) - 0.01;
  expect(traffic.shownAt(vehicle)).toBeCloseTo(direction > 0 ? road.end : road.start, 1);
});

test("a slow phone drives the same traffic as a fast one", () => {
  const [fast, slow] = [new Traffic(road, "phones"), new Traffic(road, "phones")];
  for (let frame = 0; frame < 60 * 60; frame++) fast.update(1 / 60, [], true);
  for (let frame = 0; frame < 60 * 15; frame++) slow.update(1 / 15, [], true);
  fast.vehicles.forEach((vehicle, index) => {
    expect(Math.abs(fast.shownAt(vehicle) - slow.shownAt(slow.vehicles[index]!))).toBeLessThan(0.5);
  });
});

test("a small correction blends in and a large one jumps", () => {
  const { traffic, vehicle } = lonely("angkot", 1);
  traffic.correct(0, vehicle.place + 2, 5);
  expect(traffic.shownAt(vehicle)).toBeCloseTo(100, 5);
  for (let time = 0; time < 1; time += FRAME) traffic.update(FRAME, [], false);
  expect(Math.abs(vehicle.drift)).toBeLessThan(0.05);
  traffic.correct(0, vehicle.place + 300, 5);
  expect(vehicle.drift).toBe(0);
  traffic.correct(0, null, 0);
  expect(vehicle.isOnRoad).toBe(false);
});

test("a bike that rides itself does not run into the vehicle in front", () => {
  const { traffic, vehicle } = lonely("truck", 1);
  const bike = rider({ s: 40, speed: 16 });
  for (let time = 0; time < 40; time += FRAME) {
    traffic.update(FRAME, [bike], false);
    bike.speed = Math.max(Math.min(16, traffic.followingSpeed(bike)), bike.speed - 8 * FRAME);
    bike.s += bike.speed * FRAME;
    expect(traffic.shownAt(vehicle) - bike.s).toBeGreaterThan(KINDS.truck.length / 2 + 1);
  }
});
