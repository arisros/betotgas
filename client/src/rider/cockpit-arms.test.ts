import * as THREE from "three";
import { expect, test } from "vitest";
import { swingBehindEye } from "./cockpit-arms";

const ELBOW = new THREE.Vector3(0.3, 1.1, 0);
const upperArm = (z: number) => {
  const arm = new THREE.Object3D();
  arm.position.set(0.2, 1.3, z);
  return arm;
};

test("an upper arm that starts behind the eye stays as it is", () => {
  const arm = upperArm(0.2);
  swingBehindEye(arm, ELBOW, 0.15);
  expect(arm.position.toArray()).toEqual([0.2, 1.3, 0.2]);
  expect(arm.quaternion.toArray()).toEqual([0, 0, 0, 1]);
});

test("an upper arm in view swings back around the elbow and keeps its length", () => {
  const arm = upperArm(0.05);
  const elbowInArm = ELBOW.clone().sub(arm.position);
  swingBehindEye(arm, ELBOW, 0.2);
  expect(arm.position.z).toBeCloseTo(0.2);
  expect(elbowInArm.applyQuaternion(arm.quaternion).add(arm.position).distanceTo(ELBOW)).toBeLessThan(1e-6);
});

test("an elbow far in front of the eye points the upper arm straight back", () => {
  const arm = upperArm(0.05);
  const length = arm.position.distanceTo(ELBOW);
  swingBehindEye(arm, ELBOW, 2);
  expect(arm.position.z).toBeCloseTo(length);
  expect(arm.position.x).toBeCloseTo(ELBOW.x);
});
