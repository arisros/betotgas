import { describe, expect, it } from "vitest";
import { ROUTES } from "../../content/catalog";
import { STRETCH_SECONDS } from "../../rider/stances";
import { BENCH, REST_PLACES, ROW_SPACING, restSpots } from "../../sim/road/rest-spots";
import { createRoad } from "../../sim/road/road";
import { momentOf, settledAt, wayTo } from "./visit";

const touring = ROUTES.all.filter((route) => !route.circuit);

describe.each(touring.map((route) => [route.id, route] as const))("a visit on %s", (_, route) => {
  const road = createRoad(route);
  const visits = restSpots(road).flatMap((spot) => Array.from({ length: REST_PLACES }, (_, place) => ({ spot, place })));

  it("walks around every parked bike and never onto the tarmac", () => {
    for (const { spot, place } of visits) {
      const way = wayTo(spot, place);
      for (let leg = 1; leg < way.length; leg++) {
        for (let share = 0; share <= 1; share += 0.05) {
          const [from, to] = [way[leg - 1]!, way[leg]!];
          const [s, d] = [from.s + (to.s - from.s) * share, from.d + (to.d - from.d) * share];
          expect(Math.abs(d), spot.name).toBeGreaterThan(road.halfWidthAt(s) + 0.3);
          for (const bike of spot.parking) expect(Math.abs(s - bike.s) > 0.45 || Math.abs(d - bike.d) > 1, `${spot.name} ${place}`).toBe(true);
          const bench = spot.places[0]!;
          if (!spot.places[place]!.seat) expect(Math.abs(s - spot.s) > (Math.abs(spot.places[1]!.s - spot.s) / ROW_SPACING) * (BENCH.length / 2) || Math.abs(d - bench.d) > 0.3, spot.name).toBe(true);
        }
      }
    }
  });

  it("stretches, walks and ends at the rider's own place", () => {
    for (const { spot, place } of visits) {
      const at = (seconds: number) => momentOf(spot, { spot: 0, place, pose: 0, seconds });
      expect(at(1).rest.act).toBe("stretch");
      expect(at(STRETCH_SECONDS + 0.5).rest.act).toBe("walk");
      const end = at(settledAt(spot, place) + 0.01);
      expect(end).toMatchObject({ s: spot.places[place]!.s, d: spot.places[place]!.d, isSettled: true });
      expect(end.rest.act).toBe(!spot.places[place]!.seat ? "stand" : spot.hasCoffee ? "drink" : "sit");
      const posing = momentOf(spot, { spot: 0, place, pose: 1, seconds: 1000 });
      expect(posing).toMatchObject({ s: spot.places[place]!.picture.s, d: spot.places[place]!.picture.d, rest: { act: "picture" } });
    }
  });
});
