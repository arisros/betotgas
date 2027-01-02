import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad } from "../road/road";
import { autopilotInput } from "./autopilot";
import { rideOnWith, startingState, step } from "./bike";

const LONGEST_RIDE_STEPS = 15 * 60 * 120;
/** A bicycle climbs slowly. */
const LONGEST_PEDALLED_STEPS = 22 * 60 * 120;

const MENU_SPEED = 11;
const TWO_SECONDS = 2 * 120;

test.each(BIKES.all)("any bike can take over from $id while it rides", ({ tuning }) => {
  const road = createRoad(ROUTES.get("puncak"));
  let before = startingState(60);
  for (let count = 0; count < 15 * 120; count++) before = step(before, autopilotInput(before, road, tuning, MENU_SPEED), road, tuning);
  const broken = BIKES.all.filter((next) => {
    let ride = rideOnWith(before, next.tuning);
    for (let count = 0; count < TWO_SECONDS; count++) ride = step(ride, autopilotInput(ride, road, next.tuning, MENU_SPEED), road, next.tuning);
    return Object.values(ride).some(Number.isNaN);
  });
  expect(broken.map(({ id }) => id)).toEqual([]);
});

test.each(ROUTES.all.flatMap((route) => BIKES.all.map((bike) => ({ route, bike }))))(
  "the autopilot rides $bike.id to the end of $route.id without a fall", ({ route, bike }) => {
    const road = createRoad(route);
    let ride = startingState();
    const longest = bike.tuning.isPedalled ? LONGEST_PEDALLED_STEPS : LONGEST_RIDE_STEPS;
    for (let count = 0; count < longest && !ride.finished; count++) {
      ride = step(ride, autopilotInput(ride, road, bike.tuning), road, bike.tuning);
    }
    expect(ride.finished).toBe(true);
    expect(ride.crashes).toBe(0);
  }, 20_000,
);
