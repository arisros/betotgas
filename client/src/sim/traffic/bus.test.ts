import { expect, test } from "vitest";
import { ROUTES } from "../../content/catalog";
import { startingState } from "../ride/bike";
import { createRoad, LANE_CENTER, type Road } from "../road/road";
import { BUS_ROUTES, FASTEST_BUS, warns } from "./bus";
import { ContactWatch } from "./contact";
import { KINDS, type Vehicle } from "./fleet";
import { Traffic, type RoadUser } from "./traffic";

const EAST_JAVA = BUS_ROUTES.map((id) => createRoad(ROUTES.get(id)));
const [selorejo] = EAST_JAVA as [Road];
const FRAME = 1 / 60;

const rider = (change: Partial<RoadUser> = {}): RoadUser => ({ s: 10, d: LANE_CENTER, speed: 0, isDown: false, ...change });

interface Ride {
  /** Seconds from the first warning to the bus drawing level. */
  warned: number[];
  /** Times the bus went past the rider. */
  passes: number;
  crashes: number;
  widest: number;
  fastest: number;
}

/** A rider holds a speed to the finish, and slows behind vehicles as the autopilot does when `isCareful`. */
function ride(traffic: Traffic, road: Road, speed: number, isCareful: boolean, check?: () => void): Ride {
  const user = rider();
  const watch = new ContactWatch();
  const result: Ride = { warned: [], passes: 0, crashes: 0, widest: -Infinity, fastest: 0 };
  let warnedAt: number | null = null;
  let wasBehind = false;
  for (let time = 0; time < 600 && user.s < road.length; time += FRAME) {
    user.speed = Math.max(isCareful ? Math.min(speed, traffic.followingSpeed(user)) : speed, user.speed - 8 * FRAME);
    user.s += user.speed * FRAME;
    traffic.update(FRAME, [user], true);
    const vehicles = traffic.everyVehicle;
    const places = vehicles.map((vehicle) => traffic.shownAt(vehicle));
    const state = watch.check({ ...startingState(user.s, user.d), speed: user.speed }, vehicles, places);
    result.crashes += state.crashes;
    check?.();
    const bus = traffic.bus!.vehicle;
    if (!bus.isOnRoad) {
      wasBehind = false;
      continue;
    }
    const s = traffic.bus!.s;
    result.fastest = Math.max(result.fastest, bus.speed);
    if (warns(s, user.s)) warnedAt ??= time;
    if (wasBehind && s > user.s) {
      result.passes++;
      result.widest = Math.max(result.widest, bus.d);
      result.warned.push(warnedAt === null ? 0 : time - warnedAt);
      warnedAt = null;
    }
    wasBehind = s < user.s;
  }
  return result;
}

/** How far two vehicles are into each other, or less than 0 while there is air between them. */
function overlap(road: Road, one: Vehicle, other: Vehicle): number {
  const sOf = ({ direction, place }: Vehicle) => (direction > 0 ? road.start + place : road.end - place);
  const along = (KINDS[one.kind].length + KINDS[other.kind].length) / 2 - Math.abs(sOf(one) - sOf(other));
  const across = (KINDS[one.kind].width + KINDS[other.kind].width) / 2 - Math.abs(one.d - other.d);
  return Math.min(along, across);
}

test("the bus runs the East Java roads and never Puncak", () => {
  for (const route of ROUTES.all) {
    const traffic = new Traffic(createRoad(route), "routes");
    expect(traffic.bus !== null, route.id).toBe(["selorejo", "pujon", "lawu"].includes(route.id));
  }
});

test.each(EAST_JAVA.flatMap((road) => [8, 16, 32].map((speed) => ({ road, speed, id: road.route.id }))))(
  "on $id the bus warns a rider at $speed m/s and overtakes before the finish", ({ road, speed }) => {
    const traffic = new Traffic(road, "overtaking");
    traffic.vehicles.length = 0;
    const result = ride(traffic, road, speed, false);
    expect(result.passes).toBeGreaterThan(0);
    expect(result.crashes).toBe(0);
    expect(Math.min(...result.warned)).toBeGreaterThan(3);
    expect(result.widest).toBeGreaterThan(0);
    expect(result.fastest).toBeGreaterThan(speed);
    expect(result.fastest).toBeLessThanOrEqual(FASTEST_BUS);
  });

test.each(EAST_JAVA.flatMap((road) => [10, 22].map((speed) => ({ road, speed, id: road.route.id }))))(
  "on $id the bus never drives through other traffic or a rider at $speed m/s", ({ road, speed }) => {
    for (const room of ["ABC234", "DEF567", "GHJ892"]) {
      const traffic = new Traffic(road, `${road.route.id}/${room}`);
      let deepest = -Infinity;
      const result = ride(traffic, road, speed, true, () => {
        const bus = traffic.bus!.vehicle;
        if (!bus.isOnRoad) return;
        for (const other of traffic.vehicles) if (other.isOnRoad) deepest = Math.max(deepest, overlap(road, bus, other));
      });
      expect(deepest, room).toBeLessThanOrEqual(0);
      expect(result.crashes, room).toBe(0);
      expect(result.passes, room).toBeGreaterThan(0);
    }
  }, 60_000);

/** A bus on an empty road, a little behind the rider who is 500 m into the route. */
function behind(user: RoadUser, gap: number, speed: number): Traffic {
  const traffic = new Traffic(selorejo, "behind");
  traffic.vehicles.length = 0;
  Object.assign(traffic.bus!.vehicle, { isOnRoad: true, place: user.s - gap - selorejo.start, speed });
  return traffic;
}

test.each([0, -0.4, 0.8])("the bus waits behind a rider who holds the passing line at d=%f, and never touches", (d) => {
  const user = rider({ s: 500, d, speed: 12 });
  const traffic = behind(user, 80, 25);
  let closest = Infinity;
  for (let time = 0; time < 20; time += FRAME) {
    user.s += user.speed * FRAME;
    traffic.update(FRAME, [user], false);
    closest = Math.min(closest, user.s - traffic.bus!.s - KINDS.bus.length / 2 - 0.95);
  }
  expect(closest).toBeGreaterThan(1);
  expect(traffic.bus!.vehicle.speed).toBeCloseTo(12, 0);
});

test("a rider who brakes hard right in front of the bus is not driven into", () => {
  const user = rider({ s: 500, d: 0, speed: 25 });
  const traffic = behind(user, 40, 30);
  for (let time = 0; time < 20; time += FRAME) {
    if (time > 8) user.speed = Math.max(user.speed - 9 * FRAME, 0);
    user.s += user.speed * FRAME;
    traffic.update(FRAME, [user], false);
    expect(user.s - traffic.bus!.s).toBeGreaterThan(KINDS.bus.length / 2 + 0.95);
  }
  expect(traffic.bus!.vehicle.speed).toBeLessThan(0.1);
});

test("the bus does not steer into a rider who rides beside it", () => {
  const user = rider({ s: 500, d: 0.6, speed: 15 });
  const traffic = behind(user, 0, 15);
  const bus = traffic.bus!.vehicle;
  for (let time = 0; time < 3; time += FRAME) {
    user.s = traffic.bus!.s;
    traffic.update(FRAME, [user], false);
    expect(Math.abs(bus.d - user.d)).toBeGreaterThan((KINDS.bus.width + 0.64) / 2);
  }
});

test("riding into the bus is a crash", () => {
  const user = rider({ s: 500, d: 0, speed: 0 });
  const traffic = behind(user, -30, 0);
  const bus = traffic.bus!.vehicle;
  const watch = new ContactWatch();
  const places = () => traffic.everyVehicle.map((vehicle) => traffic.shownAt(vehicle));
  let state = { ...startingState(500, bus.d), speed: 20 };
  for (let time = 0; time < 3 && state.crashes === 0; time += FRAME) {
    state = { ...state, s: state.s + 20 * FRAME };
    state = watch.check(state, traffic.everyVehicle, places());
  }
  expect(state.crashes).toBe(1);
  expect(traffic.bus!.s - state.s).toBeGreaterThan(KINDS.bus.length / 2);
});

test("the bus comes in out of sight behind the last rider, and leaves out of sight ahead", () => {
  const traffic = new Traffic(selorejo, "in and out");
  traffic.vehicles.length = 0;
  const [last, first] = [rider({ s: 900 }), rider({ s: 1000 })];
  while (!traffic.bus!.vehicle.isOnRoad) traffic.update(FRAME, [first, last], true);
  expect(last.s - traffic.bus!.s).toBeGreaterThanOrEqual(219);
  let farthest = 0;
  for (let time = 0; time < 60 && traffic.bus!.vehicle.isOnRoad; time += FRAME) {
    traffic.update(FRAME, [first, last].map((user) => ({ ...user, d: -3 })), true);
    farthest = traffic.bus!.s - first.s;
  }
  expect(traffic.bus!.vehicle.isOnRoad).toBe(false);
  expect(farthest).toBeGreaterThan(215);
});

test("drivers move over for the bus and go back to their lane once it has passed", () => {
  const user = rider({ s: 600, speed: 10 });
  const traffic = behind(user, 100, 25);
  const [truck] = new Traffic(selorejo, "a truck").vehicles;
  const lane = -KINDS[truck!.kind].laneOffset;
  Object.assign(truck!, { d: lane, place: 640 - selorejo.start, speed: 7, cruise: 7 });
  traffic.vehicles.push(truck!);
  let farthest = lane;
  for (let time = 0; time < 30; time += FRAME) {
    user.s += user.speed * FRAME;
    traffic.update(FRAME, [user], false);
    farthest = Math.min(farthest, truck!.d);
  }
  expect(farthest).toBeLessThan(lane - 1);
  expect(truck!.d).toBeCloseTo(lane, 5);
  expect(traffic.bus!.s).toBeGreaterThan(selorejo.start + truck!.place);
});
