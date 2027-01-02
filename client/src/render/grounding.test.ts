import * as THREE from "three";
import { expect, test } from "vitest";
import { addGroundingToShaders, Grounding } from "./grounding";

addGroundingToShaders();
const shared = THREE.ShaderLib.lambert.uniforms as unknown as Record<"grounded" | "groundedCount", { value: Float32Array & { x: number } }>;
const placesOf = () => Array.from({ length: shared.groundedCount.value.x }, (_, index) => shared.grounded.value[index * 12]);

function sceneWith(...distances: number[]) {
  const scene = new THREE.Scene();
  for (const x of distances) {
    const thing = new THREE.Object3D();
    thing.position.x = x;
    thing.userData.grounding = { halfWidth: 1, halfLength: 1, touchX: 1, touchZ: 1, darkness: 1 };
    scene.add(thing);
  }
  scene.updateMatrixWorld(true);
  return new Grounding(scene);
}

test("the six nearest things darken the road, nearest first, and the same again in the next picture", () => {
  const grounding = sceneWith(20, 3, 44, 9, 100, 1, 15, 7, 30);
  for (let picture = 0; picture < 2; picture++) {
    grounding.gather(new THREE.PerspectiveCamera());
    expect(placesOf()).toEqual([1, 3, 7, 9, 15, 20]);
  }
});

test("nothing is worked out for the road while it is off", () => {
  const grounding = sceneWith(1, 2);
  grounding.setOn(false);
  grounding.gather(new THREE.PerspectiveCamera());
  expect(placesOf()).toEqual([]);
  grounding.setOn(true);
  grounding.gather(new THREE.PerspectiveCamera());
  expect(placesOf()).toEqual([1, 2]);
});
