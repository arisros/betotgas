import { expect, test } from "vitest";
import { ROUTES } from "../content/catalog";
import { createRoad } from "../sim/road/road";
import type { RouteSpec } from "../sim/road/route";
import { isInPaddy, PADDY_NEAR, paddiesOf } from "./paddy-land";

const route: RouteSpec = {
  id: "test", name: "Test", startHeight: 0, segments: [[400, 0]], slope: { average: 0, waves: [] },
  speedBumps: [], wetZone: { start: 0, end: 0 }, stops: [{ s: 200, side: -1 }],
  banks: [{ start: 0, left: "flat", right: "cliff" }],
  paddies: [{ start: 40, end: 360, side: -1 }, { start: 40, end: 360, side: 1 }],
};

test("terraces leave a gap at a stop and stay off a cliff", () => {
  const road = createRoad(route);
  expect(paddiesOf(road).map(({ side }) => side)).toEqual([-1, -1]);
  expect(isInPaddy(road, 100, -1, PADDY_NEAR + 3)).toBe(true);
  expect(isInPaddy(road, 200, -1, PADDY_NEAR + 3)).toBe(false);
  expect(isInPaddy(road, 100, -1, 3)).toBe(false);
  expect(isInPaddy(road, 100, 1, PADDY_NEAR + 3)).toBe(false);
});

test("rice goes on behind the lot of a view", () => {
  const road = createRoad({ ...route, stops: [], photoSpots: [{ name: "View", s: 200, side: -1 }] });
  const { back } = road.lots[0]!;
  expect(isInPaddy(road, 200, -1, back - 1)).toBe(false);
  expect(isInPaddy(road, 200, -1, back + 2)).toBe(true);
  expect(isInPaddy(road, 100, -1, PADDY_NEAR + 3)).toBe(true);
});

test.each(ROUTES.all.filter((each) => each.paddies))("every stretch of $id has room for terraces", (each) => {
  const road = createRoad(each);
  for (const { start, end, side } of each.paddies!) {
    expect(paddiesOf(road).some((paddy) => paddy.side === side && paddy.from < end && paddy.to > start)).toBe(true);
  }
});
