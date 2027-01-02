import { expect, test } from "vitest";
import { ROUTES } from "../../content/catalog";
import { createRoad } from "../road/road";
import { isSwitchedOff, TRAFFIC_ITEMS, type SwitchedOff, type TrafficItem } from "./items";
import { Traffic, type RoadUser } from "./traffic";

const LAWU = createRoad(ROUTES.get("lawu"));
const FRAME = 1 / 20;
const IN_SIGHT = 200;
const EVERYTHING: SwitchedOff = new Set(TRAFFIC_ITEMS);

/** Looks at the traffic on every frame. */
function ride(traffic: Traffic, rider: RoadUser, seconds: number, look: () => void = () => {}): void {
  for (let time = 0; time < seconds; time += FRAME) {
    rider.s += rider.speed * FRAME;
    traffic.update(FRAME, [rider], true);
    look();
  }
}

const startingRider = (): RoadUser => ({ s: 10, d: -1.8, speed: 20, isDown: false });
const onRoad = (traffic: Traffic) => traffic.everyVehicle.filter((vehicle) => vehicle.isOnRoad);
const trafficWithout = (off: SwitchedOff) => new Traffic(LAWU, "switches", () => 0, off);

/** The items met in two minutes, with everything on that is not in `off`. */
function metWithout(off: SwitchedOff): Set<TrafficItem> {
  const traffic = trafficWithout(off);
  const met = new Set<TrafficItem>();
  ride(traffic, startingRider(), 120, () => {
    for (const { kind } of onRoad(traffic)) for (const item of TRAFFIC_ITEMS) if (isSwitchedOff(new Set([item]), kind)) met.add(item);
    if (traffic.putu.isActive) met.add("putu");
  });
  return met;
}

test("with nothing switched off every item is on the road", () => {
  expect(metWithout(new Set())).toEqual(EVERYTHING);
});

test.each(TRAFFIC_ITEMS)("switching off %s takes only that away", (item) => {
  expect(metWithout(new Set([item]))).toEqual(new Set(TRAFFIC_ITEMS.filter((other) => other !== item)));
});

test("with everything switched off the road stays empty", () => {
  expect(metWithout(EVERYTHING)).toEqual(new Set());
});

test("a switch during a ride takes no vehicle away in front of a rider", () => {
  const traffic = trafficWithout(new Set());
  const rider = startingRider();
  ride(traffic, rider, 20);
  traffic.off = EVERYTHING;
  let vanished = 0;
  let before = onRoad(traffic);
  ride(traffic, rider, 90, () => {
    for (const vehicle of before) if (!vehicle.isOnRoad && Math.abs(traffic.shownAt(vehicle) - rider.s) < IN_SIGHT) vanished++;
    before = onRoad(traffic);
  });
  expect(vanished).toBe(0);
  expect(onRoad(traffic)).toEqual([]);
  traffic.off = new Set();
  ride(traffic, rider, 5);
  expect(onRoad(traffic).length).toBeGreaterThan(0);
});

test("a vehicle that is switched off does not come back because another phone has it", () => {
  const traffic = trafficWithout(EVERYTHING);
  traffic.correct(0, 500, 8);
  expect(traffic.vehicles[0]!.isOnRoad).toBe(false);
});
