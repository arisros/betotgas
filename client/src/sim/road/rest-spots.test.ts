import { describe, expect, it, test } from "vitest";
import { ROUTES } from "../../content/catalog";
import { REST_PLACES, REST_REACH, restSpotAt, restSpots, rideOffAt, type RestPlace } from "./rest-spots";
import { createRoad } from "./road";
import { buildingFrontage } from "./roadside";

const touring = ROUTES.all.filter((route) => !route.circuit);

describe.each(touring.map((route) => [route.id, route] as const))("%s", (_, route) => {
  const road = createRoad(route);
  const spots = restSpots(road);
  const apart = (a: RestPlace, b: RestPlace) => {
    const [from, to] = [road.toWorld(a.s, a.d), road.toWorld(b.s, b.d)];
    return Math.hypot(from.x - to.x, from.z - to.z);
  };

  it("has a view to stop at, and a coffee at one of them", () => {
    expect(spots.length).toBeGreaterThan(1);
    expect(spots.some(({ hasCoffee }) => hasCoffee)).toBe(true);
    expect(spots.every(({ places }) => places.length === REST_PLACES)).toBe(true);
    expect(spots.every(({ parking }) => parking.length === REST_PLACES)).toBe(true);
  });

  it("gives a full room places and parking that do not overlap", () => {
    for (const { places, parking, name } of spots) {
      places.forEach((place, index) => {
        for (const other of places.slice(index + 1)) expect(apart(place, other), name).toBeGreaterThan(0.42);
        for (const other of places.slice(index + 1)) expect(apart(place.picture, other.picture), name).toBeGreaterThan(0.42);
        for (const bike of parking) for (const at of [place, place.picture]) expect(Math.abs(at.s - bike.s) > 0.7 || Math.abs(at.d - bike.d) > 1.3, name).toBe(true);
      });
      parking.forEach((bike, index) => {
        for (const other of parking.slice(index + 1)) expect(apart(bike, other), name).toBeGreaterThan(1);
      });
    }
  });

  it("lets a full room set off together, each from their own place at the edge of the road", () => {
    for (const spot of spots) {
      const bikes = Array.from({ length: REST_PLACES }, (_, place) => ({ ...rideOffAt(road, spot, place), facing: 0 }));
      bikes.forEach((bike, index) => {
        expect(bike.d * spot.side, spot.name).toBeLessThan(road.edgeAt(bike.s, spot.side));
        for (const other of bikes.slice(index + 1)) expect(apart(bike, other), spot.name).toBeGreaterThan(1.5);
      });
    }
  });

  it("keeps everyone off the tarmac and every bike where it can ride to", () => {
    for (const { places, parking, side } of spots) {
      for (const { s, d } of places) expect(d * side).toBeGreaterThan(road.halfWidthAt(s));
      for (const { s, d } of parking) {
        expect(d * side).toBeLessThan(road.edgeAt(s, side));
        expect(d * side).toBeGreaterThan(road.halfWidthAt(s));
      }
    }
  });

  it("keeps the group clear of warungs, shops and the ends of the route", () => {
    for (const { name, s, side } of route.photoSpots ?? []) {
      expect(s, name).toBeGreaterThan(50);
      expect(s, name).toBeLessThan(road.length - 30);
      for (const stop of route.stops) if (stop.side === side) expect(Math.abs(stop.s - s), name).toBeGreaterThan(12);
      for (const building of route.buildings ?? []) {
        if (!building.plot || Math.sign(building.d) !== side) continue;
        const { start, end } = buildingFrontage(building);
        expect(s < start - 10 || s > end + 10, name).toBe(true);
      }
    }
  });
});

test("a group looks at the river, and turns its back to it for the picture", () => {
  const road = createRoad(ROUTES.get("selorejo"));
  const { places, outlook, sight, s, side } = restSpots(road).find(({ name }) => name === "Kali Konto")!;
  for (const { picture } of places) expect(Math.cos(picture.facing - outlook)).toBeCloseTo(-1);
  for (const { facing } of places) expect(Math.cos(facing - outlook)).toBeGreaterThan(0.5);
  const [from, to] = [road.toWorld(s, side * 11), road.toWorld(sight.s, sight.d)];
  const turn = road.at(s).heading + outlook;
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  expect((Math.sin(turn) * (to.x - from.x) - Math.cos(turn) * (to.z - from.z)) / length).toBeGreaterThan(0.99);
});

test("a bike finds the nearest spot on its own side only", () => {
  const spots = restSpots(createRoad(ROUTES.get("puncak")));
  const spot = spots.find(({ name }) => name === "Bukit Paralayang")!;
  expect(restSpotAt(spots, spot.s + 5, 4)).toBe(spot);
  expect(restSpotAt(spots, spot.s + 5, -4)).toBeUndefined();
  expect(restSpotAt(spots, spot.s + REST_REACH + 1, 4)).toBeUndefined();
});
