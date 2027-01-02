import { expect, test } from "vitest";
import { ROUTES } from "../../content/catalog";
import { startingState } from "../ride/bike";
import { slideDown } from "../ride/crash";
import { BODY_POINTS, Ragdoll, type BodyPoint, type Vector } from "../ride/ragdoll";
import { createRoad } from "../road/road";
import { ContactWatch, solidsOf } from "./contact";
import { KINDS, type Vehicle, type VehicleKind } from "./fleet";

const FRAME = 1 / 60;
const VEHICLE_BRAKING = 6;
const ROUTE_IDS = ["bukit-kopi", "puncak"];
const ROADS = new Map(ROUTE_IDS.map((route) => [route, createRoad(ROUTES.get(route))]));
const HALF: [string, Vector][] = [
  ["shoulder", [0.17, 1.355, -0.225]], ["elbow", [0.3, 1.13, -0.05]], ["hand", [0.3, 1.095, 0.2]],
  ["hip", [0.09, 0.9, -0.3]], ["knee", [0.18, 0.8, 0.09]], ["foot", [0.17, 0.5, 0.09]],
];
/** Metres to the right, up and ahead of the middle of the bike. */
const SEATED = Object.fromEntries([
  ["pelvis", [0, 0.87, -0.32]], ["waist", [0, 1.11, -0.278]], ["neck", [0, 1.62, -0.15]], ["crown", [0, 1.74, -0.13]],
  ...HALF.flatMap(([name, [x, y, z]]) => [[`${name}_left`, [-x, y, z]], [`${name}_right`, [x, y, z]]]),
]) as Record<BodyPoint, Vector>;

interface Meeting { kind: VehicleKind; route: string; direction: 1 | -1; aside: number }

/** Rides into a vehicle and returns how deep the worst part of the body is in it, frame by frame. */
function rideInto({ kind, route, direction, aside }: Meeting, areSolid: boolean): number[] {
  const road = ROADS.get(route)!;
  const { length, width, laneOffset } = KINDS[kind];
  const vehicle: Vehicle = {
    kind, direction, d: -direction * laneOffset, cruise: 8, look: 0, sticker: 0, place: 0, speed: 8, isBraking: false, isOnRoad: true, sideSpeed: 0, drift: 0,
  };
  let place = 340;
  let ride = { ...startingState(direction < 0 ? 310 : 325), d: vehicle.d + aside, speed: 16 };
  const watch = new ContactWatch();
  let body: Ragdoll | null = null;
  let solids = solidsOf([vehicle], [place]);
  const depths: number[] = [];
  for (let frame = 0; frame < 400 && depths.length < 200; frame++) {
    ride = ride.crashSecondsLeft > 0 ? slideDown(ride, road, FRAME) : { ...ride, s: ride.s + ride.speed * FRAME };
    if (ride.crashes > 0 && !body) {
      const point = road.at(ride.s);
      const [sin, cos] = [Math.sin(point.heading + ride.heading), Math.cos(point.heading + ride.heading)];
      const middle = road.toWorld(ride.s, ride.d);
      const start = Object.fromEntries(BODY_POINTS.map((name) => {
        const [right, up, ahead] = SEATED[name];
        return [name, [middle.x + cos * right + sin * ahead, middle.y + up, middle.z + sin * right - cos * ahead]];
      })) as Record<BodyPoint, Vector>;
      body = new Ragdoll(start, { velocity: [sin * ride.speed, point.grade * ride.speed, -cos * ride.speed], right: [cos, 0, sin], lean: ride.lean, fall: ride.fall }, ride.s);
    }
    body?.advance(road, FRAME, undefined, areSolid ? solids : []);
    if (ride.crashes > 0) vehicle.speed = Math.max(vehicle.speed - VEHICLE_BRAKING * FRAME, 0);
    place += vehicle.speed * direction * FRAME;
    ride = watch.check(ride, [vehicle], [place]);
    solids = solidsOf([vehicle], [place]);
    if (!body) continue;
    const { heading } = road.at(place);
    const middle = road.toWorld(place, vehicle.d);
    depths.push(Math.max(...BODY_POINTS.map((name) => {
      const [x, , z] = body!.point(name);
      const along = (x - middle.x) * Math.sin(heading) - (z - middle.z) * Math.cos(heading);
      const across = (x - middle.x) * Math.cos(heading) + (z - middle.z) * Math.sin(heading);
      return Math.min(length / 2 - Math.abs(along), width / 2 - Math.abs(across));
    })));
  }
  return depths;
}

const KIND_NAMES = Object.keys(KINDS) as VehicleKind[];
const meetings = KIND_NAMES.flatMap((kind) => ([-1, 1] as const).flatMap((direction) =>
  ROUTE_IDS.flatMap((route) => [-0.4, 0, 0.4].map((aside): Meeting => ({ kind, direction, route, aside })))));

test.each(KIND_NAMES)("a rider who hits a %s from the front or the back stays outside it", (kind) => {
  for (const meeting of meetings.filter((one) => one.kind === kind)) {
    const depths = rideInto(meeting, true);
    expect(depths).toHaveLength(200);
    expect(Math.max(...depths), JSON.stringify(meeting)).toBeLessThan(0.08);
  }
});

test("without solid vehicles the same crash ends inside the truck", () => {
  expect(Math.max(...rideInto({ kind: "truck", route: "bukit-kopi", direction: -1, aside: 0 }, false))).toBeGreaterThan(0.5);
});

test("a vehicle that waits off the road stops nobody", () => {
  const vehicle: Vehicle = {
    kind: "truck", direction: -1, d: 1.75, cruise: 8, look: 0, sticker: 0, place: 0, speed: 8, isBraking: false, isOnRoad: true, sideSpeed: 0, drift: 0,
  };
  expect(solidsOf([{ ...vehicle, isOnRoad: false }, vehicle], [5, 90])).toEqual([{ s: 90, d: 1.75, length: 6, width: 1.96, speed: -8 }]);
});
