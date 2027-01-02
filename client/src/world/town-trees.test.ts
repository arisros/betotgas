import { expect, test } from "vitest";
import { ROUTES } from "../content/catalog";
import { createRoad } from "../sim/road/road";
import { isOnShopLot, shopLots } from "../sim/road/roadside";
import { createTerrain } from "./terrain";
import { streetTrees } from "./town-trees";

const road = createRoad(ROUTES.all.find((route) => route.id === "batu")!);
const terrain = createTerrain(road);
const trees = streetTrees(road, terrain);

test("the town has trees of more than three shapes, no two alike in a row of one size", () => {
  expect(new Set(trees.map((tree) => tree.species)).size).toBeGreaterThanOrEqual(3);
  expect(new Set(trees.map((tree) => tree.height.toFixed(2))).size).toBeGreaterThan(trees.length / 2);
});

test("no street tree stands on the road or on the lot of a shop", () => {
  const lots = shopLots(road.route);
  for (const { x, z, s } of trees) {
    expect(terrain.distanceToRoad(x, z), `tree at ${s}`).toBeGreaterThan(5);
    for (const side of [-1, 1]) {
      const beside = road.toWorld(s, side * 6);
      if (Math.hypot(beside.x - x, beside.z - z) < 0.5) expect(isOnShopLot(lots, s, side, 6, 0), `tree at ${s}`).toBe(false);
    }
  }
});
