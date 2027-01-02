import { expect, test } from "vitest";
import { ROUTES } from "../content/catalog";
import { createRoad } from "../sim/road/road";
import { createFleet, KINDS, type Vehicle, type VehicleKind } from "../sim/traffic/fleet";
import { passingPitch } from "./friend-voices";
import { audibleVehicles, enginePitch, KIND_SOUNDS, MOST_VOICES, vehicleLoudness } from "./traffic-voices";

const road = createRoad(ROUTES.get("puncak"));
const kinds = Object.keys(KINDS) as VehicleKind[];
const rider = { s: 400, d: -1.5, heading: 0, speed: 12 };
const [sample] = createFleet(road, "test");
const vehicleOf = (changes: Partial<Vehicle> = {}): Vehicle => ({ ...sample!, kind: "truck", direction: -1, d: 1.75, isOnRoad: true, ...changes });
const hear = (vehicles: Vehicle[], places: number[], playing: Vehicle[] = []) =>
  audibleVehicles(vehicles, places, rider, road, (vehicle) => playing.includes(vehicle));

test("every kind is loudest beside the rider and fades to nothing", () => {
  for (const kind of kinds) {
    const levels = [0, 5, 20, 60, KIND_SOUNDS[kind].earshot].map((distance) => vehicleLoudness(kind, distance));
    expect(levels, kind).toEqual([...levels].sort((a, b) => b - a));
    expect(levels[0], kind).toBeGreaterThan(0.2);
    expect(levels.at(-1), kind).toBe(0);
  }
});

test("a truck is heard from farther away than a motorbike", () => {
  expect(vehicleLoudness("truck", 100)).toBeGreaterThan(0);
  expect(vehicleLoudness("motorbike", 100)).toBe(0);
});

test("each kind has its own sound", () => {
  const sounds = kinds.map((kind) => JSON.stringify([KIND_SOUNDS[kind].source, KIND_SOUNDS[kind].pitch]));
  expect(new Set(sounds).size).toBe(kinds.length);
});

test("a vehicle in the other lane is heard ahead, then on the right, then behind", () => {
  const vehicle = vehicleOf();
  const [before, beside, after] = [430, 400, 370].map((place) => hear([vehicle], [place])[0]!);
  expect(before!.ahead).toBeGreaterThan(20);
  expect(beside!.pan).toBeGreaterThan(0.8);
  expect(after!.ahead).toBeLessThan(-20);
  expect(beside!.loudness).toBeGreaterThan(2 * before!.loudness);
});

test("the pitch falls as a vehicle comes past", () => {
  const closing = -20;
  expect(passingPitch(30, 30, closing)).toBeGreaterThan(1.05);
  expect(passingPitch(-30, 30, closing)).toBeLessThan(0.95);
});

test("an engine idles lower than it drives", () => {
  expect(enginePitch(vehicleOf({ speed: 0 }))).toBeLessThan(0.7 * enginePitch(vehicleOf({ speed: 7, cruise: 7 })));
});

test("only the loudest vehicles are heard, and none that wait off the road", () => {
  const vehicles = Array.from({ length: 12 }, () => vehicleOf());
  const heard = hear(vehicles, vehicles.map((_, index) => 460 - index * 5));
  expect(heard).toHaveLength(MOST_VOICES);
  expect(heard[0]!.distance).toBeLessThan(6);
  expect(hear([vehicleOf({ isOnRoad: false })], [400])).toHaveLength(0);
});

test("a vehicle keeps its voice while another is only a little louder", () => {
  const vehicles = Array.from({ length: MOST_VOICES + 1 }, () => vehicleOf());
  const places = vehicles.map((_, index) => 410 + index * 0.4);
  const last = vehicles.at(-1)!;
  const isHeard = (playing: Vehicle[]) => hear(vehicles, places, playing).some(({ vehicle }) => vehicle === last);
  expect(isHeard([])).toBe(false);
  expect(isHeard([last])).toBe(true);
});
