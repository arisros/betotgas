import { PerspectiveCamera, Vector3 } from "three";
import { expect, test, vi } from "vitest";
import { ROUTES } from "../../content/catalog";
import { createRoad } from "../../sim/road/road";
import type { RouteSpec } from "../../sim/road/route";
import { createTerrain } from "../../world/terrain";
import { Drone, LEASH, type FilmedBike } from "./drone";

// A route with tea paints its texture on a canvas, which only a browser has. No test reads the pixels.
vi.stubGlobal("document", {
  createElement: () => {
    const canvas = {
      getContext: () => ({
        canvas,
        createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData() {},
      }),
    };
    return canvas;
  },
});

const FRAME = 1 / 30;

function placeOn(route: RouteSpec) {
  const road = createRoad(route);
  const terrain = createTerrain(road);
  const newDrone = () => new Drone(road, terrain.groundAt);
  return {
    road, newDrone,
    bikeAt(s: number, speed = 12): FilmedBike {
      const { x, y, z } = road.toWorld(s, -1.6);
      return { s, d: -1.6, speed, position: new Vector3(x, y, z) };
    },
    heightOf: ({ position }: Drone) => position.y - terrain.groundAt(position.x, position.z),
  };
}

const { road, bikeAt, newDrone, heightOf } = placeOn(ROUTES.get(undefined));

test.each(ROUTES.all)("following and circling stay above the ground for the whole road of $id", (route) => {
  const { road, bikeAt, newDrone, heightOf } = placeOn(route);
  for (const view of ["follow", "circle"] as const) {
    const drone = newDrone();
    drone.startFrom(bikeAt(20).position.clone().add(new Vector3(0, 2, 4)), bikeAt(20));
    for (let s = 20; s < road.length - 20; s += 12 * FRAME) {
      drone[view](bikeAt(s), FRAME);
      expect(heightOf(drone), `${view} at ${s}`).toBeGreaterThan(2.4);
    }
  }
}, 30_000);

test("flying into the cliff climbs over it", () => {
  const drone = newDrone();
  const bike = bikeAt(300);
  const cliff = road.toWorld(300, 40);
  drone.startFlying(bike.position.clone().setY(bike.position.y + 3), { ...bike, position: new Vector3(cliff.x, bike.position.y, cliff.z) });
  for (let frame = 0; frame < 400; frame++) {
    drone.fly(bike, { forward: 1, right: 0, up: -1 }, FRAME);
    expect(heightOf(drone)).toBeGreaterThan(2.4);
  }
  expect(drone.position.distanceTo(bike.position)).toBeGreaterThan(60);
});

test("a drone flown by hand stays near the bike", () => {
  const drone = newDrone();
  const bike = bikeAt(600);
  drone.startFlying(bike.position, bike);
  for (let frame = 0; frame < 900; frame++) drone.fly(bike, { forward: 0, right: 1, up: 1 }, FRAME);
  expect(Math.hypot(drone.position.x - bike.position.x, drone.position.z - bike.position.z)).toBeLessThan(LEASH + 0.01);
  expect(heightOf(drone)).toBeLessThan(61);
});

test("a drone left behind by a restart comes back to the bike", () => {
  const drone = newDrone();
  drone.startFlying(bikeAt(900).position, bikeAt(900));
  drone.fly(bikeAt(20), { forward: 0, right: 0, up: 0 }, FRAME);
  expect(drone.position.distanceTo(bikeAt(20).position)).toBeLessThan(15);
});

test("a new view starts where the camera was", () => {
  const bike = bikeAt(200);
  const camera = new Vector3(bike.position.x + 2, bike.position.y + 9, bike.position.z + 5);
  for (const view of ["follow", "circle"] as const) {
    const drone = newDrone();
    drone.startFrom(camera, bike);
    drone[view](bike, 0);
    expect(drone.position.distanceTo(camera)).toBeLessThan(1e-6);
  }
});

test("flying starts with the bike in the middle of the picture", () => {
  const bike = bikeAt(400);
  const camera = new PerspectiveCamera(55, 2, 0.1, 300);
  const drone = newDrone();
  drone.startFlying(bike.position.clone().add(new Vector3(7, 5, -4)), bike);
  drone.place(camera, true);
  camera.updateMatrixWorld();
  const seen = bike.position.clone().project(camera);
  expect(Math.abs(seen.x)).toBeLessThan(1e-6);
  expect(Math.abs(seen.y)).toBeLessThan(1e-6);
});
