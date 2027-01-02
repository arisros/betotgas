import { describe, expect, it } from "vitest";
import { ROUTES } from "../content/catalog";
import { lonelyStops, lotAt, places } from "../sim/road/roadside";
import { createRoad, FORECOURT_OFFSET, RAIL_BEND, RAIL_LEAD, RAIL_POST_SPACING } from "../sim/road/road";
import { bankAt, railStretches } from "./terrain";
import { waterLand } from "./water-land";

describe.each(ROUTES.all)("the rail on $id", (route) => {
  const road = createRoad(route);
  const hasRail = (s: number, side: number) => railStretches(road, side).some(({ start, end }) => s > start && s < end);

  it("leaves every warung, stall and village house open", () => {
    const houses = places(route).filter(({ kind }) => kind === "village").flatMap(({ run }) => run);
    for (const { s, side } of [...lonelyStops(route), ...houses]) {
      for (let along = s - 5; along <= s + 5; along++) expect(hasRail(along, side), `${along} m, side ${side}`).toBe(false);
      if (lotAt(road.lots, s, side)) expect(road.edgeAt(s, side)).toBeGreaterThanOrEqual(FORECOURT_OFFSET);
      else expect(road.edgeAt(s, side)).toBe(FORECOURT_OFFSET);
    }
  });

  it("opens a large building unless the land drops in front of it, where the rail stays", () => {
    for (const { s, d } of route.buildings ?? []) {
      const side = Math.sign(d);
      const lowest = Math.min(...[6, 8, 10, 12].map((distance) => bankAt(road, s, side * distance)));
      expect(hasRail(s, side), `${s} m, ${lowest} m`).toBe(lowest < -0.5 && road.rails(side).some((rail) => s > rail.start && s < rail.end));
    }
  });

  it("stands only on a bend above a drop, or along a bridge or a dam", () => {
    const walls = [...(route.bridges ?? []), ...(route.water?.dam ? [route.water.dam] : [])];
    for (const side of [-1, 1]) {
      for (const { start, end } of road.rails(side)) {
        for (let s = start; s <= end; s++) {
          if (walls.some((wall) => s >= wall.start - RAIL_POST_SPACING && s <= wall.end + RAIL_POST_SPACING)) continue;
          expect(road.cliffShareAt(s, side), `${s} m, side ${side}`).toBeLessThan(0.5);
          expect(road.flatShareAt(s, side), `${s} m, side ${side}`).toBeLessThan(0.5);
          const reach = RAIL_LEAD + RAIL_POST_SPACING;
          const near = Array.from({ length: reach * 2 + 1 }, (_, index) => Math.abs(road.at(s - reach + index).curvature));
          expect(Math.max(...near), `${s} m, side ${side}`).toBeGreaterThanOrEqual(RAIL_BEND);
        }
      }
    }
  });

  it("holds a bike without a wall where there is no rail", () => {
    const edge = route.circuit ? road.edgeAt(road.length / 2, 1) : FORECOURT_OFFSET;
    for (const side of [-1, 1]) {
      for (let s = 0; s < road.length; s += 7) {
        const isFar = [...road.rails(side), ...road.openings(side)].every(({ start, end }) => s < start - 3 || s > end + 3);
        if (isFar) expect([road.isWalled(s, side), road.edgeAt(s, side)]).toEqual([false, edge]);
      }
    }
  });

  it("is open only over level, dry ground", () => {
    const water = waterLand(road);
    for (const side of [-1, 1]) {
      for (const { start, end } of road.openings(side)) {
        for (let s = start; s <= end; s++) {
          expect(Math.abs(bankAt(road, s, side * FORECOURT_OFFSET)), `${s} m, side ${side}`).toBeLessThan(0.3);
          const { x, z } = road.toWorld(s, side * 8);
          if (water) expect(water.outside(x, z)).toBeGreaterThan(0);
        }
      }
    }
  });

  it("ends at a post on both sides of each opening, with the edge leading out from there", () => {
    for (const side of [-1, 1]) {
      for (const { start, end } of road.openings(side)) {
        expect(Math.abs(start % RAIL_POST_SPACING) + Math.abs(end % RAIL_POST_SPACING)).toBe(0);
        for (let s = start; s < end; s += 0.1) {
          expect(Math.abs(road.edgeAt(s + 0.1, side) - road.edgeAt(s, side))).toBeLessThan(0.04);
        }
      }
    }
  });
});

it("leaves rice and tea unopened, since they are not buildings", () => {
  const road = createRoad(ROUTES.get("bukit-kopi"));
  for (const side of [-1, 1]) for (const s of [250, 600]) {
    expect(road.openings(side).some(({ start, end }) => s > start && s < end)).toBe(false);
  }
});
