import { describe, expect, it } from "vitest";
import { ROUTES } from "../../content/catalog";
import { REST_PLACES, restSpots } from "../../sim/road/rest-spots";
import { createRoad } from "../../sim/road/road";
import { firstPoseOf, momentOf, POSES, presenceAt, SETTLED_SECONDS } from "./visit";

const touring = ROUTES.all.filter((route) => !route.circuit);

describe.each(touring.map((route) => [route.id, route] as const))("a visit on %s", (_, route) => {
  const road = createRoad(route);
  const visits = restSpots(road).flatMap((spot) => Array.from({ length: REST_PLACES }, (_, place) => ({ spot, place })));

  it("stretches beside the bike, off the tarmac and clear of every bike", () => {
    for (const { spot, place } of visits) {
      const { s, d, rest } = momentOf(spot, { spot: 0, place, pose: 0, seconds: 1 });
      expect(rest.act).toBe("stretch");
      expect(Math.abs(d), spot.name).toBeGreaterThan(road.halfWidthAt(s) + 0.3);
      for (const bike of spot.parking) expect(Math.abs(s - bike.s) > 0.45 || Math.abs(d - bike.d) > 1, `${spot.name} ${place}`).toBe(true);
    }
  });

  it("ends at the rider's own place", () => {
    for (const { spot, place } of visits) {
      const at = (seconds: number) => momentOf(spot, { spot: 0, place, pose: 0, seconds });
      expect(at(SETTLED_SECONDS - 0.01).rest.act).toBe("stretch");
      const end = at(SETTLED_SECONDS);
      expect(end).toMatchObject({ s: spot.places[place]!.s, d: spot.places[place]!.d, isSettled: true });
      expect(end.rest.act).toBe(!spot.places[place]!.seat ? "stand" : spot.hasCoffee ? "drink" : "sit");
      const posing = momentOf(spot, { spot: 0, place, pose: 1, seconds: 1000 });
      expect(posing).toMatchObject({ s: spot.places[place]!.picture.s, d: spot.places[place]!.picture.d, rest: { act: "picture" } });
    }
  });
});

it("hides a rider only while they get off and while they change places", () => {
  for (const hidden of [0, SETTLED_SECONDS]) expect(presenceAt(hidden)).toBe(0);
  for (const seen of [1, SETTLED_SECONDS - 1, SETTLED_SECONDS + 1, 500]) expect(presenceAt(seen)).toBe(1);
});

it("keeps the pose a rider chose, wherever they stand", () => {
  const [spot] = restSpots(createRoad(touring[0]!));
  const poseAt = (place: number, pose: number, isCrowded: boolean) => momentOf(spot!, { spot: 0, place, pose, seconds: 1000 }, isCrowded).rest;
  for (let pose = 1; pose <= POSES.length; pose++) {
    const chosen = Array.from({ length: REST_PLACES }, (_, place) => poseAt(place, pose, place % 2 === 0));
    expect(new Set(chosen.map((rest) => rest.act === "picture" && rest.pose)).size).toBe(1);
  }
  expect(new Set([0, 1, 2, 3, 4].map(firstPoseOf)).size).toBe(5);
});
