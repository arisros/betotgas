import { describe, expect, it } from "vitest";
import { BUILDINGS } from "../content/buildings";
import { ROUTES } from "../content/catalog";
import { HOME } from "../content/homes";
import { createRoad } from "../sim/road/road";
import { SHOP_FRONT } from "../sim/road/roadside";
import { bankAt, bankHeight } from "./terrain";

const places = ROUTES.all.flatMap((route) => (route.buildings ?? []).map((building) => ({ route, building })));

describe.each(places)("the land of $building.model", ({ route, building }) => {
  const road = createRoad(route);
  const { model, s, d, height, radius } = building;
  const floor = road.toWorld(s, d);
  // A river or a bridge shapes the lanes too, with or without the building. Shops flatten their own frontage.
  const shops = (route.buildings ?? []).filter(({ plot }) => plot);
  const plain = createRoad({ ...route, buildings: building.plot ? undefined : shops });

  it.skipIf(model === HOME)("has a model", () => {
    expect([...BUILDINGS.keys()]).toContain(model);
  });

  it("is level beside the road", () => {
    // A shop's lot keeps to the road, so its land is level from behind the front.
    const edge = Math.sign(d) * Math.max(Math.abs(d) - radius + 1, building.plot ? SHOP_FRONT + 3 : 0);
    const lot = road.lots.find(({ kind, side, start, end }) => kind !== "shop" && side === Math.sign(d) && s > start - 10 && s < end + 10);
    if (lot && Math.abs(edge) < lot.depth + 3) expect(Math.abs(bankAt(road, s, edge))).toBeLessThan(Math.abs(height) + 0.15);
    else expect(bankAt(road, s, edge)).toBeCloseTo(height);
  });

  it.runIf(building.plot)("keeps its walls clear of every part of the road", () => {
    const depth = 2 * (Math.abs(d) - SHOP_FRONT);
    const walls = [-1, 0, 1].flatMap((along) => [0, depth / 2, depth].map((back) =>
      road.toWorld(s + along * (radius - 2), Math.sign(d) * (SHOP_FRONT + back))));
    for (let at = 0; at < road.length; at += 2) {
      const { x, z } = road.at(at);
      for (const wall of walls) expect(Math.hypot(x - wall.x, z - wall.z), `at ${at}`).toBeGreaterThan(SHOP_FRONT - 0.5);
      if (shops.some((shop) => Math.abs(at - shop.s) < shop.radius + 30)) continue;
      for (const side of [-1, 1]) {
        expect(Math.abs(bankAt(road, at, side * 5.8) - bankAt(plain, at, side * 5.8)), `at ${at}`).toBeLessThan(0.15);
      }
    }
  });

  it.skipIf(building.plot)("stays away from every part of the road", () => {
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
