import { Vector3 } from "three";
import { expect, test } from "vitest";
import { createRoad } from "../sim/road/road";
import type { RouteSpec } from "../sim/road/route";
import { Paragliders } from "./paragliders";

const route: RouteSpec = {
  id: "test", name: "Test", startHeight: 60, segments: [[600, 0]], slope: { average: 0, waves: [] },
  speedBumps: [], wetZone: { start: 0, end: 0 }, stops: [],
};
const hill = { model: "bukit_paralayang", s: 300, d: 40, turn: 0, height: 0, radius: 13 };

test("a road without a launch hill has an empty sky", () => {
  expect(new Paragliders(createRoad(route)).root.children).toHaveLength(0);
});

test("a wing flies forwards, leans into its circle and stays high above the road", () => {
  const road = createRoad({ ...route, buildings: [hill] });
  const { root, update } = ((gliders) => ({ root: gliders.root, update: (seconds: number) => gliders.update(seconds) }))(new Paragliders(road));
  const centre = road.toWorld(hill.s, hill.d);
  for (const wing of root.children) {
    for (let step = 0; step < 60; step++) {
      const before = wing.position.clone();
      const forward = new Vector3(0, 0, -1).applyQuaternion(wing.quaternion);
      const up = new Vector3(0, 1, 0).applyQuaternion(wing.quaternion);
      const inward = new Vector3(centre.x - before.x, 0, centre.z - before.z).normalize();
      expect(up.dot(inward)).toBeGreaterThan(0.2);
      expect(before.y).toBeGreaterThan(centre.y + 20);
      update(1 / 60);
      expect(wing.position.clone().sub(before).normalize().dot(forward)).toBeGreaterThan(0.95);
      update(1);
    }
  }
});
