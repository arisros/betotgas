import { describe, expect, it } from "vitest";
import { ROUTES } from "../content/catalog";
import { landslidesOf, screeOf } from "../content/routes/hazards/landslides";
import { createRoad } from "../sim/road/road";
import { stoneAt } from "./pebbles";

describe("pebbles", () => {
  it.each(["batu", "pujon", "selorejo"])("leave gravel only under the cliffs of %s, and room to pass", (id) => {
    const road = createRoad(ROUTES.get(id));
    for (const { s, d } of screeOf(id, road.route.wetZone)) {
      expect(landslidesOf(id).some(({ start, end, side }) => s > start && s < end && side === Math.sign(d))).toBe(true);
      expect(road.surfaceAt(s, d)).toBe("gravel");
      expect(road.surfaceAt(s, Math.sign(d) * 1.6)).not.toBe("gravel");
    }
  });

  it("fall from the cliff to the road at the same times for every rider", () => {
    const [patch] = screeOf("batu");
    const seen = Array.from({ length: 200 }, (_, step) => stoneAt(patch!, 0, step / 10)).filter((stone) => stone !== undefined);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.length).toBeLessThan(200);
    for (const { d, lift } of seen) {
      expect(Math.abs(d)).toBeLessThanOrEqual(9);
      expect(lift).toBeGreaterThanOrEqual(0);
    }
    expect(stoneAt(patch!, 0, 3)).toEqual(stoneAt(patch!, 0, 3));
  });
});
