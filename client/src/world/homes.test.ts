import { expect, it } from "vitest";
import { HOME } from "../content/homes";
import { ROUTES } from "../content/catalog";
import { landslidesOf } from "../content/routes/hazards/landslides";
import { createRoad } from "../sim/road/road";
import { places } from "../sim/road/roadside";
import { createHomes } from "./homes";
import { townOf } from "./town-stretch";

it("draws nothing where nobody lives", () => {
  expect(createHomes(createRoad(ROUTES.all[0]!), [])).toEqual([]);
});

/** A route without any stop is no public road, so nobody lives beside it. */
const roads = ROUTES.all.filter(({ stops }) => stops.length > 0);

it.each(roads)("$id has homes beside the road", (route) => {
  const road = createRoad(route);
  const homes = (route.buildings ?? []).filter(({ model }) => model === HOME);
  const hasVillage = places(route).some(({ kind }) => kind === "village");
  expect(homes.length > 0 || hasVillage || townOf(road) !== null).toBe(true);
});

/** The garden of a home lowers the hills around it, also across the road. */
it.each(roads)("$id has no home near a close cliff", ({ id, buildings = [] }) => {
  const homes = buildings.filter(({ model }) => model === HOME);
  for (const { start, end } of landslidesOf(id)) {
    expect(homes.filter(({ s }) => s > start - 30 && s < end + 30)).toEqual([]);
  }
});
