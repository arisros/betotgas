import * as THREE from "three";
import { expect, test } from "vitest";
import { Scenery } from "./scenery";

const box = (x: number, size = 2) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size));
  mesh.position.x = x;
  return mesh;
};

function sceneryOf(...objects: THREE.Object3D[]): Scenery {
  const scenery = new Scenery();
  scenery.add(new THREE.Group().add(...objects));
  scenery.settle();
  return scenery;
}

test("leaves out what is too far away, and brings it back on the way there", () => {
  const near = box(50);
  const far = box(900);
  const scenery = sceneryOf(near, far);
  scenery.showAround(new THREE.Vector3(), 340);
  expect([near.visible, far.visible]).toEqual([true, false]);
  scenery.showAround(new THREE.Vector3(850, 0, 0), 340);
  expect([near.visible, far.visible]).toEqual([false, true]);
});

test("shows everything within reach, wherever the camera was at the last check", () => {
  const hut = box(400);
  const scenery = sceneryOf(hut);
  for (let x = 0; x < 100; x++) {
    scenery.showAround(new THREE.Vector3(x, 0, 0), 340);
    if (400 - x <= 340) expect(hut.visible).toBe(true);
  }
});

test("measures something large from its edge, and plants from the last one", () => {
  const hill = box(500, 400);
  const plants = new THREE.InstancedMesh(new THREE.BoxGeometry(), undefined, 2);
  plants.setMatrixAt(0, new THREE.Matrix4().makeTranslation(300, 0, 0));
  plants.setMatrixAt(1, new THREE.Matrix4().makeTranslation(900, 0, 0));
  const scenery = sceneryOf(hill, plants);
  scenery.showAround(new THREE.Vector3(), 340);
  expect([hill.visible, plants.visible]).toEqual([true, true]);
});

test("a shorter view counts at once", () => {
  const hut = box(300);
  const scenery = sceneryOf(hut);
  scenery.showAround(new THREE.Vector3(), 340);
  expect(hut.visible).toBe(true);
  scenery.showAround(new THREE.Vector3(), 230);
  expect(hut.visible).toBe(false);
});

test("something that starts hidden stays hidden", () => {
  const hidden = box(10);
  hidden.visible = false;
  const scenery = sceneryOf(hidden);
  scenery.showAround(new THREE.Vector3(), 340);
  expect(hidden.visible).toBe(false);
});
