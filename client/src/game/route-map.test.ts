import { expect, test } from "vitest";
import { ROUTES } from "../content/catalog";
import { createRoad } from "../sim/road/road";
import { createRouteMap, distanceText, whatIsAhead } from "./route-map";

test.each(ROUTES.all)("$id fits inside the map", (route) => {
  const road = createRoad(route);
  const { place } = createRouteMap(road, 100, 8);
  for (let s = 0; s <= road.length; s += 15) {
    const { x, y } = place(s);
    expect(Math.min(x, y)).toBeGreaterThan(7.9);
    expect(Math.max(x, y)).toBeLessThan(92.1);
  }
});

test("the road leaves the start towards the top", () => {
  const { place } = createRouteMap(createRoad(ROUTES.get("bukit-kopi")), 100, 8);
  expect(place(40).y).toBeLessThan(place(0).y);
});

test("the next landmark is named until the finish comes", () => {
  const road = createRoad(ROUTES.get("puncak"));
  expect(whatIsAhead(road, 11655, 8330)).toEqual({ name: "Masjid Atta'awun", metres: 83 });
  expect(whatIsAhead(road, 11655, 11580)).toEqual({ name: "Finis", metres: 75 });
  expect(whatIsAhead(road, 11655, 11679).metres).toBe(0);
});

test("distances are short to read", () => {
  expect([distanceText(64), distanceText(1350)]).toEqual(["60 m", "1,4 km"]);
});
