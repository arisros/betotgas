import * as THREE from "three";
import { expect, test } from "vitest";
import { ROUTES } from "../content/catalog";
import { createRoad } from "../sim/road/road";
import { Reflector } from "./reflections";
import { waterLand } from "./water-land";

const road = createRoad(ROUTES.all.find((route) => route.id === "selorejo")!);
const level = waterLand(road)!.level;

const lake = new THREE.Mesh(new THREE.PlaneGeometry(100, 100).rotateX(-Math.PI / 2).translate(0, level, 0));
lake.userData.isWater = true;

function viewFrom(from: THREE.Vector3, to: THREE.Vector3): THREE.PerspectiveCamera {
  const view = new THREE.PerspectiveCamera(62, 2, 0.06, 340);
  view.position.copy(from);
  view.lookAt(to);
  view.updateMatrixWorld();
  return view;
}

const onRoad = (s: number, height: number) => {
  const { x, y, z } = road.toWorld(s, 0);
  return new THREE.Vector3(x, y + height, z);
};

test("the lake mirrors only while it is in view", () => {
  const reflector = new Reflector(road, lake);
  reflector.at(0);
  const above = new THREE.Vector3(0, level + 20, 120);
  expect(reflector.planeFor(viewFrom(above, new THREE.Vector3(0, level, 0)))?.constant).toBe(-level);
  expect(reflector.planeFor(viewFrom(above, new THREE.Vector3(0, level, 600)))).toBeNull();
});

test("the wet road mirrors in a surface that lies on it, and the dry road does not", () => {
  const reflector = new Reflector(road, new THREE.Group());
  const { start } = road.route.wetZone;
  const look = (s: number) => {
    reflector.at(s);
    return reflector.planeFor(viewFrom(onRoad(s - 4, 2), onRoad(s + 15, 0)));
  };
  const plane = look(start + 50)!;
  expect(plane.normal.y).toBeGreaterThan(0.9);
  expect(Math.abs(plane.distanceToPoint(onRoad(start + 60, 0)))).toBeLessThan(0.1);
  expect(look(start - 400)).toBeNull();
});
