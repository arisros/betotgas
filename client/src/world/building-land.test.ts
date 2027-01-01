import { describe, expect, it } from "vitest";
import { BUILDINGS } from "../content/buildings";
import { ROUTES } from "../content/catalog";
import { createRoad } from "../sim/road/road";
import { bankAt, bankHeight } from "./terrain";

const places = ROUTES.all.flatMap((route) => (route.buildings ?? []).map((building) => ({ route, building })));

describe.each(places)("the land of $building.model", ({ route, building }) => {
  const road = createRoad(route);
  const { model, s, d, height, radius } = building;
  const floor = road.toWorld(s, d);
  // A river or a bridge shapes the lanes too, with or without the building.
  const plain = createRoad({ ...route, buildings: undefined });

  it("has a model", () => {
    expect([...BUILDINGS.keys()]).toContain(model);
  });

  it("is level beside the road", () => {
    const edge = Math.sign(d) * (Math.abs(d) - radius + 1);
    expect(bankAt(road, s, edge)).toBeCloseTo(height);
  });

  it("stays away from every part of the road", () => {
    for (let at = 0; at < road.length; at += 2) {
      const { x, z } = road.at(at);
      expect(Math.hypot(x - floor.x, z - floor.z), `at ${at}`).toBeGreaterThan(radius + 8);
      for (const side of [-1, 1]) {
        expect(Math.abs(bankAt(road, at, side * 5.8) - bankAt(plain, at, side * 5.8)), `at ${at}`).toBeLessThan(0.15);
      }
    }
  });
});

it("changes nothing on a route without large buildings", () => {
  const road = createRoad({ ...ROUTES.get("bukit-kopi"), buildings: undefined });
  for (let s = 0; s < road.length; s += 37) {
    for (const d of [-14, 8, 20]) expect(bankAt(road, s, d)).toBe(bankHeight(road.pads, s, d, road.cliffShareAt(s, d)));
  }
});
