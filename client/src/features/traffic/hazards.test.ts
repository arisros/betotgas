import { expect, test } from "vitest";
import type { Vehicle } from "../../sim/traffic/fleet";
import { hazardsAround, type Surroundings } from "./hazards";

const RIDER = { s: 500, d: -1.6, speed: 15, heading: 0 };
const NO_PUTU: Surroundings["putu"] = { s: 0, phase: "waiting", isActive: false };

const vehicle = (changes: Partial<Vehicle>): Vehicle => ({
  kind: "truck", direction: 1, d: -1.75, cruise: 7, look: 0, sticker: 0, place: 0, speed: 7, isBraking: false, isOnRoad: true, sideSpeed: 0, drift: 0,
  ...changes,
});
/** Each vehicle with its distance ahead of the rider. */
const around = (others: readonly (readonly [Vehicle, number])[], changes: Partial<Surroundings> = {}) => hazardsAround({
  ride: RIDER, vehicles: others.map(([one]) => one), places: others.map(([, ahead]) => RIDER.s + ahead),
  isConvoySignaling: false, putu: NO_PUTU, ...changes,
});

test("an empty road has no warnings", () => {
  expect(around([])).toEqual({ ahead: null, behind: null });
});

test("a bus from behind warns early, and in red once it is about to pass", () => {
  const bus = vehicle({ kind: "bus", speed: 24, d: -1.95 });
  expect(around([[bus, -120]]).behind).toBeNull();
  expect(around([[bus, -80]]).behind).toMatchObject({ title: "Bis ngeblong!", isClose: false });
  expect(around([[bus, -22]]).behind).toMatchObject({ kind: "bus", isClose: true });
  expect(around([[bus, 8]]).behind).toBeNull();
});

test("of two that rush up, the nearest one counts", () => {
  const [first, second] = [vehicle({ kind: "suv", speed: 26 }), vehicle({ kind: "bus", speed: 24 })];
  expect(around([[second, -70], [first, -30]]).behind?.title).toBe("Mobil ngebut!");
});

test("the advice fits where the rider is", () => {
  const suv = vehicle({ kind: "suv", speed: 26 });
  const adviceAt = (d: number) => around([[suv, -40]], { ride: { ...RIDER, d } }).behind?.advice;
  expect(adviceAt(-1.6)).toBe("Tetap di kiri");
  expect(adviceAt(0)).toBe("Geser ke kiri");
  expect(adviceAt(1.8)).toBe("Dia lewat kirimu");
});

test("a bus that waits at a light, and slow traffic behind, warn of nothing", () => {
  expect(around([[vehicle({ kind: "bus", speed: 0 }), -30], [vehicle({ speed: 8 }), -10]]).behind).toBeNull();
});

test("the scooters warn while they signal left, also from the other lane", () => {
  const scooter = vehicle({ kind: "scooter", speed: 9, d: 0.95 });
  expect(around([[scooter, 40]]).ahead).toBeNull();
  expect(around([[scooter, 40]], { isConvoySignaling: true }).ahead).toMatchObject({ kind: "convoy", isClose: false });
  expect(around([[scooter, 15]], { isConvoySignaling: true }).ahead?.isClose).toBe(true);
});

test("the putu cart warns only while it crosses ahead", () => {
  const cart = (phase: Surroundings["putu"]["phase"], ahead: number) =>
    around([], { putu: { s: RIDER.s + ahead, phase, isActive: true } }).ahead;
  expect(cart("crossing", 50)).toMatchObject({ kind: "putu", isClose: false });
  expect(cart("crossing", 20)?.isClose).toBe(true);
  for (const phase of ["waiting", "crossed", "fallen"] as const) expect(cart(phase, 50)).toBeNull();
  expect(cart("crossing", -5)).toBeNull();
});

test("oncoming traffic warns only a rider who is in its way", () => {
  const truck = vehicle({ direction: -1, d: 1.75 });
  expect(around([[truck, 40]]).ahead).toBeNull();
  expect(around([[truck, 40]], { ride: { ...RIDER, d: 1.5 } }).ahead).toMatchObject({ title: "Truk dari depan!", isClose: true });
});

test("a slow vehicle warns when the rider is about to run into it, not when they follow it", () => {
  expect(around([[vehicle({}), 15]]).ahead).toMatchObject({ kind: "slow" });
  expect(around([[vehicle({}), 15]], { ride: { ...RIDER, speed: 7 } }).ahead).toBeNull();
});

test("what is reached first goes first", () => {
  const putu = { s: RIDER.s + 50, phase: "crossing", isActive: true } as const;
  expect(around([[vehicle({}), 15]], { putu }).ahead?.kind).toBe("slow");
});
