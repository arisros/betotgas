import { describe, expect, it } from "vitest";
import { ROUTES } from "../content/catalog";
import { createRoad, FORECOURT_OFFSET, TARMAC_HALF_WIDTH } from "../sim/road/road";
import { bankAt } from "./terrain";
import { LOT_EDGE, shopLots } from "../sim/road/roadside";

const shops = ROUTES.all.flatMap((route) => shopLots(route).map((lot) => ({ route, ...lot, middle: (lot.start + lot.end) / 2 })));

describe.each(shops)("the lot before a shop of $route.id at $middle", ({ route, start, end, side, middle }) => {
  const road = createRoad(route);

  it("lets a rider off the tarmac onto paving, up to the shop", () => {
    expect(road.edgeAt(middle, side)).toBeCloseTo(LOT_EDGE);
    expect(road.surfaceAt(middle, side * (LOT_EDGE - 1))).not.toBe("verge");
    expect(road.rails(side).some((rail) => rail.start < end && rail.end > start)).toBe(false);
  });

  it("widens evenly, so nobody is thrown sideways at its ends", () => {
    for (let s = start - 8; s < end + 8; s += 0.5) {
      expect(Math.abs(road.edgeAt(s + 0.5, side) - road.edgeAt(s, side)), `at ${s}`).toBeLessThan((LOT_EDGE - FORECOURT_OFFSET) / 2);
    }
  });
});

it("leaves the verge opposite a shop as it was", () => {
  const { route, side, middle } = shops[0]!;
  expect(createRoad(route).surfaceAt(middle, -side * (TARMAC_HALF_WIDTH + 1))).toBe("verge");
});

const restLots = ROUTES.all.flatMap((route) => {
  const road = createRoad(route);
  return road.lots.filter(({ kind }) => kind !== "shop").map((lot) => ({ road, id: route.id, ...lot, middle: (lot.start + lot.end) / 2 }));
});

describe.each(restLots)("the $kind lot of $id at $middle", ({ road, kind, start, end, side, edge, back, middle }) => {
  it("lets a rider pull well clear of the traffic", () => {
    expect(road.edgeAt(middle, side)).toBeCloseTo(edge);
    expect(edge - TARMAC_HALF_WIDTH).toBeGreaterThan(6);
    expect(road.surfaceAt(middle, side * (edge - 0.5))).not.toBe("verge");
    expect(road.rails(side).some((rail) => rail.start < end && rail.end > start)).toBe(false);
  });

  it("lies level, with no hill on the paving", () => {
    for (let s = start + 7; s <= end - 7; s += 3) {
      for (let distance = 4; distance < back; distance += 1.5) {
        expect(Math.abs(bankAt(road, s, side * distance)), `${kind} at ${s}, ${distance}`).toBeLessThan(0.25);
      }
    }
  });
});
