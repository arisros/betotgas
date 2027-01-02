import * as THREE from "three";
import { expect, test } from "vitest";
import { Ponytail } from "./ponytail";

const still = new THREE.Quaternion();
const turned = (x: number, y = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, 0, "YXZ"));

function endOf(head: THREE.Quaternion, chest: THREE.Quaternion, wind: number, gust = 0): THREE.Vector3 {
  const tail = new Ponytail([], new THREE.Vector3());
  const neck = new THREE.Group();
  neck.quaternion.copy(head);
  neck.add(tail.root);
  tail.hang(head, chest, { wind, gust });
  neck.updateMatrixWorld(true);
  let bone = tail.root.children[0]!;
  while (bone.children[0]) bone = bone.children[0];
  return bone.getWorldPosition(new THREE.Vector3());
}

test("the hair hangs down at a standstill and flies back at speed", () => {
  const [hanging, flying] = [endOf(still, still, 0), endOf(still, still, 1)];
  expect(hanging.y).toBeLessThan(-0.14);
  expect(flying.y).toBeGreaterThan(hanging.y + 0.06);
  expect(flying.z).toBeGreaterThan(hanging.z + 0.03);
});

test("the hair lies on a back that leans ahead instead of inside it", () => {
  expect(endOf(still, turned(-0.9), 0).z).toBeGreaterThan(endOf(still, still, 0).z + 0.05);
});

test("a nod does not swing the hair like a stick", () => {
  expect(endOf(turned(-0.5), still, 0).distanceTo(endOf(still, still, 0))).toBeLessThan(0.05);
});
