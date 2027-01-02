import { expect, it } from "vitest";
import { HOME } from "../content/homes";
import { ROUTES } from "../content/catalog";
import { createRoad } from "../sim/road/road";
import { places } from "../sim/road/roadside";
import { createHomes } from "./homes";
import { townOf } from "./town-stretch";

it("draws nothing where nobody lives", () => {
  expect(createHomes(createRoad(ROUTES.all[0]!), [])).toEqual([]);
});

it.each(ROUTES.all)("$id has homes beside the road", (route) => {
  const road = createRoad(route);
  const homes = (route.buildings ?? []).filter(({ model }) => model === HOME);
  const hasVillage = places(route).some(({ kind }) => kind === "village");
  expect(homes.length > 0 || hasVillage || townOf(road) !== null).toBe(true);
});
