import { expect, test } from "vitest";
import { ROUTES } from "../../content/catalog";
import { startingState } from "../ride/bike";
import { createRoad, type Road } from "../road/road";
import { ContactWatch } from "./contact";
import { KINDS, type Vehicle } from "./fleet";
import { Traffic, type RoadUser } from "./traffic";

const PUNCAK = createRoad(ROUTES.get("puncak"));
const BUKIT_KOPI = createRoad(ROUTES.get("bukit-kopi"));
const FRAME = 1 / 60;

function overlap(road: Road, one: Vehicle, other: Vehicle): number {
  const sOf = ({ direction, place }: Vehicle) => (direction > 0 ? road.start + place : road.end - place);
  const intoS = (KINDS[one.kind].length + KINDS[other.kind].length) / 2 - Math.abs(sOf(one) - sOf(other));
  const intoD = (KINDS[one.kind].width + KINDS[other.kind].width) / 2 - Math.abs(one.d - other.d);
  return Math.min(intoS, intoD);
}

/** Places an active convoy on an empty road ahead of a rider at 400 m. */
function convoyAhead(gap: number, riderSpeed = 14): { traffic: Traffic; user: RoadUser } {
  const traffic = new Traffic(BUKIT_KOPI, "convoy-ahead");
  traffic.vehicles.length = 0;
  const user: RoadUser = { s: 400, d: -1.4, speed: riderSpeed, isDown: false };
  traffic.convoy.vehicles.forEach((scooter, index) => {
    Object.assign(scooter, {
      isOnRoad: true, place: user.s + gap + (traffic.convoy.vehicles.length - 1 - index) * 6.2 - BUKIT_KOPI.start,
      speed: 9.2, d: -0.82 + (index % 2 === 0 ? 0.08 : -0.08), sideSpeed: 0, drift: 0, isBraking: false,
    });
  });
  return { traffic, user };
}

test("each convoy has 3 or 4 scooters depending on the seed", () => {
  const sizes = new Set(Array.from({ length: 20 }, (_, i) => new Traffic(BUKIT_KOPI, `seed-${i}`).convoy.vehicles.length));
  expect(sizes).toEqual(new Set([3, 4]));
});

test("the convoy enters out of sight ahead of the rider, never from behind, and starts near the centre line", () => {
  const traffic = new Traffic(PUNCAK, "ahead-entry");
  const user: RoadUser = { s: 120, d: -1.6, speed: 12, isDown: false };
  for (let time = 0; time < 15 && !traffic.convoy.isOnRoad; time += FRAME) {
    user.s += user.speed * FRAME;
    traffic.update(FRAME, [user], true);
  }
  expect(traffic.convoy.isOnRoad).toBe(true);
  for (const scooter of traffic.convoy.vehicles) {
    expect(scooter.isOnRoad).toBe(true);
    expect(traffic.convoy.sOf(scooter) - user.s).toBeGreaterThanOrEqual(160);
    // Closer to the centre line than ordinary motorbikes (-2.3 m) and lane centre (-1.75 m).
    expect(scooter.d).toBeGreaterThan(-1.2);
    expect(scooter.d).toBeLessThan(-0.5);
  }
});

test("every scooter signals left before the whole convoy swings right into the oncoming lane", () => {
  const { traffic, user } = convoyAhead(65, 14);
  let signaledBeforeCrossing = false;
  let crossedWhileSignaling = false;

  for (let time = 0; time < 12; time += FRAME) {
    user.s += user.speed * FRAME;
    traffic.update(FRAME, [user], true);
    const ds = traffic.convoy.vehicles.map((scooter) => scooter.d);
    if (traffic.convoy.isSignalingLeft && ds.every((d) => d < -0.5)) signaledBeforeCrossing = true;
    if (traffic.convoy.isSignalingLeft && ds.every((d) => d > 0.5)) {
      crossedWhileSignaling = true;
      break;
    }
  }
  expect(signaledBeforeCrossing).toBe(true);
  expect(crossedWhileSignaling).toBe(true);
});

test("the convoy retreats back to the left lane when oncoming traffic approaches", () => {
  const { traffic, user } = convoyAhead(55, 14);
  // Let the convoy enter the oncoming lane first.
  for (let time = 0; time < 5; time += FRAME) {
    user.s += user.speed * FRAME;
    traffic.update(FRAME, [user], true);
  }
  expect(traffic.convoy.vehicles.some((scooter) => scooter.d > 0.3)).toBe(true);

  const frontS = Math.max(...traffic.convoy.vehicles.map((scooter) => traffic.convoy.sOf(scooter)));
  const oncoming: Vehicle = {
    kind: "angkot", direction: -1, d: KINDS.angkot.laneOffset, cruise: 9, look: 0, sticker: 0,
    place: BUKIT_KOPI.end - (frontS + 80), speed: 9, isBraking: false, isOnRoad: true, sideSpeed: 0, drift: 0,
  };
  traffic.vehicles.push(oncoming);

  let deepest = 0;
  for (let time = 0; time < 6; time += FRAME) {
    user.s += user.speed * FRAME;
    traffic.update(FRAME, [user], true);
    for (const scooter of traffic.convoy.vehicles) {
      if (scooter.isOnRoad && oncoming.isOnRoad) deepest = Math.max(deepest, overlap(BUKIT_KOPI, scooter, oncoming));
    }
  }
  expect(deepest).toBeLessThanOrEqual(0.05);
  expect(traffic.convoy.vehicles.every((scooter) => scooter.d < 0)).toBe(true);
});

test("the convoy does not steer sideways into a rider riding right beside it", () => {
  const { traffic, user } = convoyAhead(55, 14);
  // Advance until the convoy starts signaling, then place the rider alongside on the right.
  for (let time = 0; time < 1.8; time += FRAME) traffic.update(FRAME, [user], true);
  expect(traffic.convoy.isSignalingLeft).toBe(true);

  const lead = traffic.convoy.vehicles[0]!;
  user.d = lead.d + 0.9;
  for (let time = 0; time < 3; time += FRAME) {
    user.s = traffic.convoy.sOf(lead);
    traffic.update(FRAME, [user], true);
    expect(Math.abs(lead.d - user.d)).toBeGreaterThan((KINDS.scooter.width + 0.64) / 2);
  }
});

test("riding into a convoy scooter causes a crash", () => {
  const { traffic } = convoyAhead(40, 14);
  const rear = traffic.convoy.vehicles[traffic.convoy.vehicles.length - 1]!;
  const watch = new ContactWatch();
  let state = { ...startingState(traffic.convoy.sOf(rear) - 10, rear.d), speed: 20 };
  for (let time = 0; time < 2 && state.crashes === 0; time += FRAME) {
    state = { ...state, s: state.s + state.speed * FRAME };
    traffic.update(FRAME, [{ s: state.s, d: state.d, speed: state.speed, isDown: false }], true);
    const vehicles = traffic.everyVehicle;
    state = watch.check(state, vehicles, vehicles.map((vehicle) => traffic.shownAt(vehicle)));
  }
  expect(state.crashes).toBe(1);
});

test("a phone that follows another blinks before the convoy swings out", () => {
  const { traffic, user } = convoyAhead(60);
  const { convoy } = traffic;
  const states = convoy.vehicles.map(({ place, speed, d }) => [place, speed, d] as const);
  convoy.correct(states, true, 5);
  for (let step = 0; step < 60; step++) convoy.step(1 / 60, [user], [], false, 0);
  expect(Math.max(...convoy.vehicles.map(({ d }) => d))).toBeLessThan(-0.5);
  for (let step = 0; step < 180; step++) convoy.step(1 / 60, [user], [], false, 0);
  expect(convoy.vehicles[0]!.d).toBeGreaterThan(0);
});
