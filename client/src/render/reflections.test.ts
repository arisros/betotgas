import * as THREE from "three";
import { expect, test } from "vitest";
import { cutAtSurface, mirrorCamera, REFLECTED_LAYER } from "./reflections";
import { REFLECTED_LAYER as IN_THE_WORLD } from "../world/reflections";

const view = new THREE.PerspectiveCamera(62, 2, 0.06, 340);
view.position.set(3, 7, 5);
view.lookAt(3, 2, -20);
view.updateMatrixWorld();
const water = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1);

test("the world and the pass name the same layer", () => {
  expect(IN_THE_WORLD).toBe(REFLECTED_LAYER);
});

test("the mirrored camera looks up from as far below the surface as the view is above it", () => {
  const camera = new THREE.PerspectiveCamera();
  mirrorCamera(camera, view, water);
  expect(camera.position.toArray()).toEqual([3, -5, 5]);
  expect(camera.getWorldDirection(new THREE.Vector3()).y).toBeGreaterThan(0);
});

test("only what is above the surface gets into the picture", () => {
  const camera = new THREE.PerspectiveCamera();
  mirrorCamera(camera, view, water);
  cutAtSurface(camera, water);
  const depthOf = (y: number) => new THREE.Vector3(3, y, -30).project(camera).z;
  expect(depthOf(4)).toBeGreaterThan(-1);
  expect(depthOf(4)).toBeLessThan(1);
  expect(depthOf(-1)).toBeLessThan(-1);
});
