import * as THREE from "three";
import { expect, test } from "vitest";
import { BUILDS } from "../content/builds";
import { BIKES, ROUTES } from "../content/catalog";
import { BODIES } from "../content/rider-look";
import { Joints, SIDES, type RestJoints } from "../rider/joints";
import type { Posture } from "../rider/poise";
import { proportionsOf, shapeJoints } from "../rider/proportions";
import { createRoad } from "../sim/road/road";
import { forkAngle, holdGrips, lookIntoBend, placeDashboard, restingRider } from "./contacts";

const { fit } = BIKES.get("matic");

test("hands rest evenly on both grips when the bike goes straight", () => {
  const rider = restingRider(fit);
  holdGrips(rider, fit, forkAngle(0, 10));
  expect(rider.leftHand.x).toBeCloseTo(-rider.rightHand.x);
  expect(rider.leftHand.z).toBeCloseTo(rider.rightHand.z);
});

test("steering right pulls the right hand back and pushes the left hand forward", () => {
  const rider = restingRider(fit);
  const straight = rider.rightHand.z;
  holdGrips(rider, fit, forkAngle(1, 0));
  expect(rider.rightHand.z).toBeGreaterThan(straight + 0.08);
  expect(rider.leftHand.z).toBeLessThan(straight - 0.08);
});

test("the rider looks towards the bend before it starts, and ahead when parked", () => {
  const road = createRoad(ROUTES.get("bukit-kopi"));
  const straightBeforeRightBend = 76;
  expect(road.at(straightBeforeRightBend).curvature).toBeLessThan(0.005);
  expect(lookIntoBend(road, straightBeforeRightBend, 0, 14)).toBeGreaterThan(0.1);
  expect(lookIntoBend(road, straightBeforeRightBend, 0, 0)).toBe(0);
});

test("the bars turn less at speed", () => {
  expect(Math.abs(forkAngle(1, 20))).toBeLessThan(Math.abs(forkAngle(1, 2)));
});

test("a grip moves exactly like a point fixed to the fork of the turned bike model", () => {
  const model = new THREE.Group();
  model.rotation.y = Math.PI;
  const fork = new THREE.Group();
  fork.position.set(0, 0.95, 0.4);
  const grip = new THREE.Object3D();
  grip.position.set(-0.32, 0.097, -0.19);
  model.add(fork.add(grip));

  const rider = restingRider(fit);
  const angle = forkAngle(-0.7, 3);
  fork.rotation.y = angle;
  model.updateMatrixWorld(true);
  holdGrips(rider, fit, angle);
  expect(rider.rightHand.distanceTo(grip.getWorldPosition(new THREE.Vector3()))).toBeLessThan(1e-6);
});

test("a dashboard on the bars keeps its distance to the grips, and one on the body stays put", () => {
  const panel = new THREE.Object3D();
  const distanceToGripAt = (angle: number, turnsWithBars: boolean) => {
    const bikeFit = { ...fit, dashboard: { ...fit.dashboard, turnsWithBars } };
    const rider = restingRider(bikeFit);
    holdGrips(rider, bikeFit, angle);
    placeDashboard(panel, bikeFit, angle);
    return panel.position.distanceTo(rider.rightHand);
  };
  expect(distanceToGripAt(0.3, true)).toBeCloseTo(distanceToGripAt(0, true));
  distanceToGripAt(0.3, false);
  expect(panel.position.toArray()).toEqual(fit.dashboard.position);
  expect(panel.rotation.y).toBe(0);
});

const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const DRAWN_JOINTS: RestJoints = {
  torso: at(0, 0.87, 0.32), chest: at(0, 1.11, 0.278), head: at(0, 1.575, 0.135),
  upper_arm_left: at(-0.2, 1.355, 0.225), upper_arm_right: at(0.2, 1.355, 0.225),
  lower_arm_left: at(-0.335, 1.13, 0.05), lower_arm_right: at(0.335, 1.13, 0.05),
  hand_left: at(-0.315, 1.095, -0.245), hand_right: at(0.315, 1.095, -0.245),
  fingers_left: at(-0.295, 1.106, -0.312), fingers_right: at(0.295, 1.106, -0.312),
  thigh_left: at(-0.09, 0.9, 0.3), thigh_right: at(0.09, 0.9, 0.3),
  shin_left: at(-0.185, 0.8, -0.09), shin_right: at(0.185, 0.8, -0.09),
  foot_left: at(-0.165, 0.5, -0.09), foot_right: at(0.165, 0.5, -0.09),
};

const EVERY_BODY = BODIES.flatMap(({ id: body }) => BUILDS.map(({ id: build }) => ({ body, build })));

const SEATED: Posture = { tuck: 0, sway: 0, lift: 0, hang: 0, nod: 0 };
const POSTURES = [
  undefined, { ...SEATED, sway: -0.12, lift: 0.04 }, { ...SEATED, tuck: 0.5 }, { ...SEATED, tuck: 1, sway: 0.12 },
  { ...SEATED, hang: 1, sway: -0.2 }, { ...SEATED, hang: 1, sway: 0.3, nod: 0.5 },
];

test.each(EVERY_BODY)("a $build $body rider reaches the grips and footrests of every bike", (look) => {
  const rest = shapeJoints(DRAWN_JOINTS, proportionsOf(look));
  const joints = new Joints(rest);
  const { position } = joints;
  const [arm, leg] = ([["upper_arm", "lower_arm", "hand"], ["thigh", "shin", "foot"]] as const).map(([start, middle, end]) =>
    rest[`${start}_left`].distanceTo(rest[`${middle}_left`]) + rest[`${middle}_left`].distanceTo(rest[`${end}_left`]));
  for (const { id, fit } of BIKES.all) {
    for (const posture of POSTURES) for (const standing of [0, 0.5, 1]) for (const [steer, speed, lean] of [[-1, 0, 0], [0, 0, 0], [1, 0, 0], [-1, 10, -0.8], [1, 10, 0.8]] as const) {
      const pose = { ...restingRider(fit), standing, lean, posture };
      holdGrips(pose, fit, forkAngle(steer, speed));
      joints.solve(pose);
      for (const side of SIDES) {
        const where = `${id}, ${side}, standing ${standing}, steer ${steer}, lean ${lean}`;
        expect(position[`upper_arm_${side}`].distanceTo(position[`hand_${side}`]), `arm on ${where}`).toBeLessThan(arm! * 0.99);
        expect(position[`thigh_${side}`].distanceTo(position[`foot_${side}`]), `leg on ${where}`).toBeLessThan(leg! * 0.99);
      }
    }
  }
});

test.each(EVERY_BODY)("a $build $body rider has loose arms and a straight back on every bike, and lies down behind the bars at speed", (look) => {
  const rest = shapeJoints(DRAWN_JOINTS, proportionsOf(look));
  const joints = new Joints(rest);
  const arm = rest.upper_arm_left.distanceTo(rest.lower_arm_left) + rest.lower_arm_left.distanceTo(rest.hand_left);
  const sit = (fit: (typeof BIKES.all)[number]["fit"], tuck: number) => {
    joints.solve({ ...restingRider(fit), posture: { ...SEATED, tuck } });
    const { torso, chest, head, upper_arm_left: shoulder, hand_left: hand } = joints.position;
    const leanBetween = (low: THREE.Vector3, high: THREE.Vector3) => Math.atan2(low.z - high.z, high.y - low.y);
    return {
      reach: shoulder.distanceTo(hand) / arm, headAhead: shoulder.z - head.z, headHeight: head.y,
      hipLean: leanBetween(torso, chest), shoulderLean: leanBetween(chest, shoulder),
    };
  };
  const racing = (id: string) => sit(BIKES.get(id).fit, 1).hipLean;
  expect(racing("ayam-jago")).toBeGreaterThan(racing("matic") + 0.1);
  expect(racing("matic")).toBeGreaterThan(racing("adventure") + 0.1);
  for (const { id, fit } of BIKES.all) {
    const [relaxed, tucked] = [sit(fit, 0), sit(fit, 1)];
    expect(relaxed.reach, id).toBeLessThan(0.92);
    expect(tucked.reach, id).toBeLessThan(0.9);
    expect(relaxed.hipLean, id).toBeLessThan(0.3 + (fit.leansAhead ?? 0));
    expect(tucked.hipLean, id).toBeGreaterThan(relaxed.hipLean + 0.15);
    expect(relaxed.headAhead, id).toBeLessThan(0.06 + (fit.leansAhead ?? 0) * 0.1);
    expect(relaxed.shoulderLean, id).toBeLessThan(relaxed.hipLean);
    expect(tucked.shoulderLean, id).toBeLessThan(tucked.hipLean + 0.25);
    expect(tucked.headHeight, id).toBeLessThan(relaxed.headHeight - 0.03);
  }
});

test("holding the grips again does not add up", () => {
  const rider = restingRider(fit);
  for (let frame = 0; frame < 100; frame++) holdGrips(rider, fit, 0.3);
  holdGrips(rider, fit, 0);
  expect(rider.leftHand.distanceTo(restingRider(fit).leftHand)).toBeLessThan(1e-6);
});
