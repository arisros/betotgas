import { describe, expect, it } from "vitest";
import { ROUTES } from "../content/catalog";
import { landslidesOf } from "../content/routes/hazards/landslides";
import { createRoad } from "../sim/road/road";
import { shopLots } from "../sim/road/roadside";
import { bankAt } from "./terrain";

const roads = ["batu", "pujon", "selorejo"].map((id) => ({ id, route: ROUTES.get(id) }));

describe("close cliffs", () => {
  it.each(roads)("stand over the road on several stretches of $id", ({ id, route }) => {
    const road = createRoad(route);
    const landslides = landslidesOf(id);
    expect(landslides.length).toBeGreaterThanOrEqual(2);
    for (const { start, end, side } of landslides) {
      expect(bankAt(road, (start + end) / 2, side * 5.8)).toBeLessThan(0.1);
      expect(bankAt(road, (start + end) / 2, side * 8.7)).toBeGreaterThan(3.5);
    }
  });

  it.each(roads)("leave the warungs, houses, shops and landmark boards of $id clear", ({ id, route }) => {
    for (const { start, end, side } of landslidesOf(id)) {
      const overlaps = (from: number, to: number) => from < end && to > start;
      expect(route.stops.filter((stop) => stop.side === side && overlaps(stop.s - 20, stop.s + 20))).toEqual([]);
      // A house under a cliff would flatten it.
      expect((route.buildings ?? []).filter((built) => Math.sign(built.d) === side && overlaps(built.s - built.radius, built.s + built.radius))).toEqual([]);
      expect(shopLots(route).filter((lot) => lot.side === side && overlaps(lot.start - 10, lot.end + 10))).toEqual([]);
      if (side < 0) expect((route.landmarks ?? []).filter(({ s }) => overlaps(s - 40, s - 10))).toEqual([]);
    }
  });
});
