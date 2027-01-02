import { expect, test } from "vitest";
import { ROUTES } from "../../content/catalog";
import { startingState } from "../ride/bike";
import { createRoad, LANE_CENTER, type Road } from "../road/road";
import { ContactWatch } from "./contact";
import { KINDS, type Vehicle } from "./fleet";
import { FASTEST_SUV, SUV_BODIES, SuvPair, suvWarns } from "./suv";
import { Traffic, type RoadUser } from "./traffic";

const ROADS = ROUTES.all.map((route) => ({ road: createRoad(route), id: route.id }));
const selorejo = createRoad(ROUTES.get("selorejo"));
const FRAME = 1 / 60;
/** Bicycle, easy ride and flat out, in metres per second. */
const SPEEDS = [6, 16, 32];

const rider = (change: Partial<RoadUser> = {}): RoadUser => ({ s: 10, d: LANE_CENTER, speed: 0, isDown: false, ...change });

interface Ride {
  /** Per SUV: when it went past, and seconds of warning before that. */
  passes: { at: number; warned: number }[][];
  crashes: number;
  fastest: number;
}

/** A rider holds a speed to the finish, and slows behind vehicles as the autopilot does when `isCareful`. */
function ride(traffic: Traffic, road: Road, speed: number, isCareful: boolean, check?: () => void): Ride {
  const user = rider();
  const watch = new ContactWatch();
  const result: Ride = { passes: [[], []], crashes: 0, fastest: 0 };
  const warnedAt: (number | null)[] = [null, null];
  const wasBehind = [false, false];
  const isOver = () => traffic.suvs.all.every((suv) => suv.isDone);
  for (let time = 0; time < 2500 && user.s < road.length && !isOver(); time += FRAME) {
    user.speed = Math.max(isCareful ? Math.min(speed, traffic.followingSpeed(user)) : speed, user.speed - 8 * FRAME);
    user.s += user.speed * FRAME;
    traffic.update(FRAME, [user], true);
    const vehicles = traffic.everyVehicle;
    const places = vehicles.map((vehicle) => traffic.shownAt(vehicle));
    result.crashes += watch.check({ ...startingState(user.s, user.d), speed: user.speed }, vehicles, places).crashes;
    check?.();
    traffic.suvs.all.forEach((suv, index) => {
      if (!suv.vehicle.isOnRoad) {
        wasBehind[index] = false;
        return;
      }
      result.fastest = Math.max(result.fastest, suv.vehicle.speed);
      if (suvWarns(suv.s, user.s)) warnedAt[index] ??= time;
      if (wasBehind[index] && suv.s > user.s) {
        result.passes[index]!.push({ at: time, warned: warnedAt[index] === null ? 0 : time - warnedAt[index]! });
        warnedAt[index] = null;
      }
      wasBehind[index] = suv.s < user.s;
    });
  }
  return result;
}

/** 1 for each SUV that comes this ride, 0 for one that stays away. */
const planned = (traffic: Traffic) => traffic.suvs.all.map((suv) => (suv.isDone ? 0 : 1));

/** How far two vehicles are into each other, or less than 0 while there is air between them. */
function overlap(road: Road, one: Vehicle, other: Vehicle): number {
  const sOf = ({ direction, place }: Vehicle) => (direction > 0 ? road.start + place : road.end - place);
  const along = (KINDS[one.kind].length + KINDS[other.kind].length) / 2 - Math.abs(sOf(one) - sOf(other));
  const across = (KINDS[one.kind].width + KINDS[other.kind].width) / 2 - Math.abs(one.d - other.d);
  return Math.min(along, across);
}

test.each(ROADS.flatMap(({ road, id }) => SPEEDS.map((speed) => ({ road, id, speed }))))(
  "on $id every SUV that comes warns a rider at $speed m/s and passes once, one after the other", ({ road, speed }) => {
    for (const room of ["one", "two", "three"]) {
      const traffic = new Traffic(road, room);
      traffic.vehicles.length = 0;
      const coming = planned(traffic);
      const { passes, crashes, fastest } = ride(traffic, road, speed, false);
      expect(passes.map((of) => Math.min(of.length, 1)), room).toEqual(coming);
      // At a red light a rider may get by again, so only the first time counts.
      const all = passes.flatMap((of) => of.slice(0, 1));
      if (all.length > 1) expect(all[1]!.at - all[0]!.at).toBeGreaterThan(1.5);
      expect(Math.min(...all.map(({ warned }) => warned))).toBeGreaterThan(2);
      expect(crashes).toBe(0);
      expect(fastest).toBeGreaterThan(speed);
      expect(fastest).toBeLessThanOrEqual(FASTEST_SUV);
    }
  }, 120_000);

test.each(ROADS.flatMap(({ road, id }) => [10, 22].map((speed) => ({ road, id, speed }))))(
  "on $id the SUVs never drive through traffic, the bus, each other or a rider at $speed m/s", ({ road, speed }) => {
    for (const room of ["ABC234", "DEF567"]) {
      const traffic = new Traffic(road, `${road.route.id}/${room}`);
      const coming = planned(traffic);
      let deepest = -Infinity;
      const result = ride(traffic, road, speed, true, () => {
        for (const { vehicle } of traffic.suvs.all) {
          if (!vehicle.isOnRoad) continue;
          for (const other of traffic.everyVehicle) {
            if (other !== vehicle && other.isOnRoad) deepest = Math.max(deepest, overlap(road, vehicle, other));
          }
        }
      });
      expect(deepest, room).toBeLessThanOrEqual(0);
      expect(result.crashes, room).toBe(0);
      expect(result.passes.map((of) => Math.min(of.length, 1)), room).toEqual(coming);
    }
  }, 240_000);

/** Only the first SUV, on an empty road, `gap` metres behind the rider. */
function behind(user: RoadUser, gap: number, speed: number): Traffic {
  const traffic = new Traffic(selorejo, "behind");
  traffic.vehicles.length = 0;
  Object.assign(traffic.suvs.all[0]!.vehicle, { isOnRoad: true, place: user.s - gap - selorejo.start, speed });
  return traffic;
}

test.each([0, -0.4, 0.8])("an SUV waits behind a rider who holds the passing line at d=%f, and never touches", (d) => {
  const user = rider({ s: 500, d, speed: 12 });
  const traffic = behind(user, 80, 30);
  const suv = traffic.suvs.all[0]!;
  let closest = Infinity;
  for (let time = 0; time < 20; time += FRAME) {
    user.s += user.speed * FRAME;
    traffic.update(FRAME, [user], false);
    closest = Math.min(closest, user.s - suv.s - KINDS.suv.length / 2 - 0.95);
  }
  expect(closest).toBeGreaterThan(1);
  expect(suv.vehicle.speed).toBeCloseTo(12, 0);
});

test("riding into an SUV is a crash", () => {
  const user = rider({ s: 500, d: 0, speed: 0 });
  const traffic = behind(user, -30, 0);
  const suv = traffic.suvs.all[0]!;
  const watch = new ContactWatch();
  let state = { ...startingState(500, suv.vehicle.d), speed: 20 };
  for (let time = 0; time < 3 && state.crashes === 0; time += FRAME) {
    state = { ...state, s: state.s + 20 * FRAME };
    state = watch.check(state, traffic.everyVehicle, traffic.everyVehicle.map((vehicle) => traffic.shownAt(vehicle)));
  }
  expect(state.crashes).toBe(1);
});

test("the SUVs are done after a ride, and come again when the riders start over", () => {
  const traffic = new Traffic(selorejo, "again");
  traffic.vehicles.length = 0;
  ride(traffic, selorejo, 20, false);
  for (let time = 0; time < 60; time += FRAME) traffic.update(FRAME, [rider({ s: selorejo.length })], true);
  expect(planned(traffic)).toEqual([0, 0]);
  traffic.update(FRAME, [rider({ speed: 20 })], true);
  const coming = planned(traffic);
  expect(coming[0]).toBe(1);
  expect(ride(traffic, selorejo, 20, false).passes.map((of) => Math.min(of.length, 1))).toEqual(coming);
});

test("one or two SUVs come, together or apart, early or late on the route", () => {
  const rides = Array.from({ length: 40 }, (_, room) => {
    const traffic = new Traffic(selorejo, `room${room}`);
    traffic.vehicles.length = 0;
    return ride(traffic, selorejo, 20, false).passes.flatMap((of) => of.slice(0, 1)).map(({ at }) => at);
  });
  expect(new Set(rides.map((passes) => passes.length))).toEqual(new Set([1, 2]));
  const apart = rides.filter((passes) => passes.length === 2).map(([first, second]) => second! - first!);
  expect(Math.min(...apart)).toBeLessThan(20);
  expect(Math.max(...apart)).toBeGreaterThan(40);
  const firsts = rides.map(([first]) => first!);
  expect(Math.max(...firsts) - Math.min(...firsts)).toBeGreaterThan(60);
}, 60_000);

test("a rider who stands still is not set upon", () => {
  const traffic = new Traffic(selorejo, "standing");
  for (let time = 0; time < 90; time += FRAME) traffic.update(FRAME, [rider({ s: 900 })], true);
  expect(traffic.suvs.all.some((suv) => suv.vehicle.isOnRoad)).toBe(false);
});

test("the two SUVs of a ride have different bodies and paints, the same on every phone, and every body turns up", () => {
  const seen = new Set<number>();
  for (let room = 0; room < 60; room++) {
    const [first, second] = new SuvPair(selorejo, `room${room}`).vehicles as [Vehicle, Vehicle];
    expect(first.sticker).not.toBe(second.sticker);
    expect(Math.abs(first.look - second.look)).toBe(0.5);
    expect(new SuvPair(selorejo, `room${room}`).vehicles.map(({ sticker, look }) => [sticker, look])).toEqual([first, second].map(({ sticker, look }) => [sticker, look]));
    seen.add(first.sticker).add(second.sticker);
  }
  expect(seen.size).toBe(SUV_BODIES);
});

test("an SUV does not swing out just ahead of one that comes up faster", () => {
  const user = rider({ s: 500, d: LANE_CENTER, speed: 5 });
  const traffic = behind(user, 30, 15);
  const suv = traffic.suvs.all[0]!;
  const { d, place } = suv.vehicle;
  const alongside = (speed: number): Vehicle => ({ ...suv.vehicle, kind: "bus", d: 0.65, speed, place: suv.vehicle.place - 14 });
  for (let step = 0; step < 60; step++) suv.step(FRAME, [user], [alongside(30)], false, 0);
  // It stops where the bus would clip it, short of the passing line.
  expect(suv.vehicle.d).toBeLessThan(-1.5);
  suv.vehicle.d = d;
  suv.vehicle.place = place;
  for (let step = 0; step < 60; step++) suv.step(FRAME, [user], [alongside(10)], false, 0);
  expect(suv.vehicle.d).toBeGreaterThan(0);
});
