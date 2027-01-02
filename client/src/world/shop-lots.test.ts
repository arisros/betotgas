import { describe, expect, it } from "vitest";
import { ROUTES } from "../content/catalog";
import { createRoad, FORECOURT_OFFSET, TARMAC_HALF_WIDTH } from "../sim/road/road";
import { LOT_EDGE, shopLots } from "../sim/road/roadside";

const lots = ROUTES.all.flatMap((route) => shopLots(route).map((lot) => ({ route, ...lot, middle: (lot.start + lot.end) / 2 })));

describe.each(lots)("the lot before a shop of $route.id at $middle", ({ route, start, end, side, middle }) => {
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
  const { route, side, middle } = lots[0]!;
  expect(createRoad(route).surfaceAt(middle, -side * (TARMAC_HALF_WIDTH + 1))).toBe("verge");
});
