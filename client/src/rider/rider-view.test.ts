import * as THREE from "three";
import { expect, test } from "vitest";
import type { Models } from "../content/models";
import type { WornOutfit } from "../content/rider-look";
import { BIKES } from "../content/catalog";
import type { BikePose } from "../bike/bike-view";
import { restingRider } from "../bike/contacts";
import { CameraRig } from "../render/camera-rig";
import type { Road } from "../sim/road/road";
import { BONES, LIMBS, type JointName } from "./joints";
import { RiderView } from "./rider-view";

const PIVOTS: Record<string, [number, number, number]> = {
  torso: [0, 0.87, -0.32], head: [0, 1.62, -0.15],
  upper_arm: [0.2, 1.355, -0.225], lower_arm: [0.335, 1.13, -0.05], hand: [0.315, 1.095, 0.245],
  thigh: [0.09, 0.9, -0.3], shin: [0.185, 0.8, 0.09], foot: [0.165, 0.5, 0.09],
};

function piece(joints: readonly JointName[], materialName: string): THREE.Object3D {
  const scene = new THREE.Group();
  for (const name of joints) {
    const [x, y, z] = PIVOTS[name.replace(/_(left|right)$/, "")]!;
    const group = new THREE.Group();
    group.name = name;
    group.position.set(name.endsWith("right") ? -x : x, y, z);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial({ name: materialName }));
    mesh.name = `${name}_part`;
    scene.add(group.add(mesh));
  }
  return scene;
}

const limbs = (...parts: string[]) => LIMBS.filter((name) => parts.some((part) => name.startsWith(part)));
const models = {
  rider: piece(limbs("thigh", "shin", "foot"), "trousers"),
  wardrobe: {
    // A sarong has no print on the back, which would need a canvas.
    jacket: new Map([["test", piece(["torso", ...limbs("upper_arm", "lower_arm")], "sarong")]]),
    helmet: new Map([["test", piece(["head"], "helmet")]]),
    gloves: new Map([["test", piece(limbs("hand"), "dark")]]),
  },
} as unknown as Models;
const outfit = { id: "test", name: "Test", body: "male", jacket: "test", helmet: "test", gloves: "test", colors: {} } as WornOutfit;
const TUCK = { tuck: 1, sway: 0, lift: 0, hang: 0, nod: 0 };

const STRAIGHT_ROAD = { at: () => ({ heading: 0, grade: 0 }) } as unknown as Road;
const RIDING: BikePose = {
  s: 0, d: 0, heading: 0, lean: 0, speed: 12, steer: 0, frontHeight: 0, rearHeight: 0, wheelie: 0, standing: 0, isBraking: false, isFallen: false,
};

function riderOn(bikeId: string) {
  const rider = new RiderView(models, outfit, (source) => source);
  const bones = rider.root.children.filter((node): node is THREE.Bone => node instanceof THREE.Bone);
  const arms = (["upper_arm_left", "upper_arm_right"] as const).map((name) => bones[BONES.indexOf(name)]!);
  const pose = { ...restingRider(BIKES.get(bikeId).fit), posture: TUCK };
  return { rider, arms, pose };
}

test.each(BIKES.all)("the upper arms stay whole in the cockpit of $id, with the shoulders behind the eye", ({ id }) => {
  const { rider, arms, pose } = riderOn(id);
  rider.showFromCockpit(true);
  for (const standing of [0, 1]) {
    rider.update({ ...pose, standing });
    const eye = rider.eyePosition(new THREE.Vector3());
    for (const arm of arms) {
      expect(arm.scale.toArray()).toEqual([1, 1, 1]);
      expect(arm.position.z).toBeGreaterThan(eye.z - 1e-6);
    }
  }
});

test.each(BIKES.all)("both hands are in the cockpit picture of $id on an upright phone", ({ id, fit }) => {
  const { rider, arms, pose } = riderOn(id);
  const camera = new THREE.PerspectiveCamera(60, 390 / 844, 0.05, 100);
  const rig = new CameraRig(camera);
  rider.showFromCockpit(true);
  rider.update(pose);
  const stepBack = () => rig.stepBackToShow(rider.fromEyes(new THREE.Vector3(...fit.rightGrip)));
  rider.eyesBack = stepBack();
  expect(stepBack()).toBe(rider.eyesBack);
  rider.update(pose);
  const eye = rider.eyePosition(new THREE.Vector3());
  rig.rideAlong(RIDING, eye, STRAIGHT_ROAD);
  camera.updateMatrixWorld();
  for (const wrist of [pose.leftHand, pose.rightHand]) {
    const outside = wrist.clone().add(new THREE.Vector3(Math.sign(wrist.x) * 0.05, 0, 0.05)).project(camera);
    expect(Math.abs(outside.x)).toBeLessThan(1);
    expect(Math.abs(outside.y)).toBeLessThan(0.75);
  }
  for (const arm of arms) {
    const shoulder = arm.getWorldPosition(new THREE.Vector3()).project(camera);
    expect(shoulder.z > 1 || Math.max(Math.abs(shoulder.x), Math.abs(shoulder.y)) > 1).toBe(true);
  }
});

test("the arms are back in place at once for a picture from outside", () => {
  const { rider, arms, pose } = riderOn("matic");
  rider.update(pose);
  const drawn = arms.map((arm) => arm.position.toArray());
  rider.showFromCockpit(true);
  expect(arms.map((arm) => arm.position.toArray())).not.toEqual(drawn);
  rider.showFromCockpit(false);
  expect(arms.map((arm) => arm.position.toArray())).toEqual(drawn);
});

test("a helmet comes off for hair, and goes on again", () => {
  const rider = new RiderView(models, outfit, (source) => source);
  const shown = () => {
    const names: string[] = [];
    rider.root.traverseVisible((node) => {
      if (node instanceof THREE.Mesh && !(node instanceof THREE.SkinnedMesh)) names.push(node.name || (node.material as THREE.Material).name);
    });
    return names;
  };
  const hair = (scale: number) => Object.assign(new THREE.Mesh(), { name: `hair ${scale}` });
  expect(shown()).toEqual(["helmet"]);
  rider.takeOffHelmet(hair);
  expect(shown()).toEqual([expect.stringContaining("hair")]);
  rider.takeOffHelmet(hair);
  expect(shown()).toHaveLength(1);
  rider.putOnHelmet();
  expect(shown()).toEqual(["helmet"]);
});
