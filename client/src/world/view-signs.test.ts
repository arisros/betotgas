import { describe, expect, it } from "vitest";
import { ROUTES } from "../content/catalog";
import { createRoad } from "../sim/road/road";
import { signBefore } from "./view-signs";

describe.each(ROUTES.all.filter(({ photoSpots }) => photoSpots))("the signs to the views of $id", (route) => {
  const road = createRoad(route);

  it("tell riders in time, clear of every stall, lot and bridge", () => {
    for (const spot of route.photoSpots!) {
      const at = signBefore(road, spot)!;
      expect(at, spot.name).toBeDefined();
      expect(spot.s - at, spot.name).toBeGreaterThan(60);
      expect(spot.s - at, spot.name).toBeLessThan(180);
      for (const stop of route.stops) if (stop.side < 0) expect(Math.abs(stop.s - at), spot.name).toBeGreaterThan(9);
      for (const { start, end } of [...road.lots.filter(({ side }) => side < 0), ...(route.bridges ?? [])]) {
        expect(at < start || at > end, spot.name).toBe(true);
      }
    }
  });
});
