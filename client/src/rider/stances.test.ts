import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Joints, SIDES, type RestJoints } from "./joints";
import { LOW_POSES, PICTURE_POSES, STRETCH_SECONDS, stanceOf, type Rest } from "./stances";

const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const REST: RestJoints = {
  torso: at(0, 0.87, 0.32),
  chest: at(0, 1.11, 0.278),
  head: at(0, 1.62, 0.15),
  upper_arm_left: at(-0.2, 1.355, 0.225), upper_arm_right: at(0.2, 1.355, 0.225),
  lower_arm_left: at(-0.335, 1.13, 0.05), lower_arm_right: at(0.335, 1.13, 0.05),
  hand_left: at(-0.315, 1.095, -0.245), hand_right: at(0.315, 1.095, -0.245),
  fingers_left: at(-0.295, 1.106, -0.312), fingers_right: at(0.295, 1.106, -0.312),
  thigh_left: at(-0.09, 0.9, 0.3), thigh_right: at(0.09, 0.9, 0.3),
  shin_left: at(-0.185, 0.8, -0.09), shin_right: at(0.185, 0.8, -0.09),
  foot_left: at(-0.165, 0.5, -0.09), foot_right: at(0.165, 0.5, -0.09),
};
const SEAT = 0.55;
const LIMBS = [["upper_arm", "lower_arm"], ["lower_arm", "hand"], ["thigh", "shin"], ["shin", "foot"]] as const;

function jointsIn(rest: Rest): Joints {
  const joints = new Joints(REST);
  joints.stand(stanceOf(rest));
  return joints;
}

const times = (seconds: number) => Array.from({ length: 60 }, (_, index) => (seconds * index) / 59);
const everyRest: [string, Rest[]][] = [
  ["stand", times(20).map((seconds) => ({ act: "stand", seconds }))],
  ["stretch", times(STRETCH_SECONDS).map((seconds) => ({ act: "stretch", seconds }))],
  ["walk", times(3).map((metres) => ({ act: "walk", metres }))],
  ["sit", times(10).map((seconds) => ({ act: "sit", seconds, seat: SEAT }))],
  ["drink", times(12).map((seconds) => ({ act: "drink", seconds, seat: SEAT }))],
  ...PICTURE_POSES.map((pose): [string, Rest[]] => [pose, times(4).map((seconds) => ({ act: "picture", seconds, pose }))]),
];

describe.each(everyRest)("%s", (_, rests) => {
  test("keeps every arm and leg in one piece", () => {
    for (const rest of rests) {
      const { position } = jointsIn(rest);
      for (const side of SIDES) for (const [from, to] of LIMBS) {
        const drawn = REST[`${from}_${side}`].distanceTo(REST[`${to}_${side}`]);
        expect(position[`${from}_${side}`].distanceTo(position[`${to}_${side}`])).toBeCloseTo(drawn, 3);
      }
    }
  });

  test("never puts a knee or a hand in the ground", () => {
    for (const rest of rests) {
      const { position } = jointsIn(rest);
      for (const side of SIDES) for (const part of ["shin", "hand", "foot"] as const) {
        expect(position[`${part}_${side}`].y).toBeGreaterThan(0.06);
      }
    }
  });

  test("moves without a jump", () => {
    for (const rest of rests) {
      const next = "metres" in rest ? { ...rest, metres: rest.metres + 0.01 } : { ...rest, seconds: rest.seconds + 0.01 };
      const [now, later] = [jointsIn(rest), jointsIn(next)];
      for (const part of ["head", "hand_left", "hand_right", "foot_left", "foot_right"] as const) {
        expect(now.position[part].distanceTo(later.position[part])).toBeLessThan(0.05);
      }
    }
  });
});

test("a foot on the ground stays where it is while the body walks over it", () => {
  const footAt = (metres: number) => jointsIn({ act: "walk", metres }).position.foot_left.z - metres;
  expect(footAt(0.1)).toBeCloseTo(footAt(0.4), 2);
});

test("a stretch starts and ends standing still", () => {
  const standing = jointsIn({ act: "stretch", seconds: 0 }).position;
  const after = jointsIn({ act: "stretch", seconds: STRETCH_SECONDS }).position;
  for (const part of ["head", "hand_left", "foot_right"] as const) expect(standing[part].distanceTo(after[part])).toBeLessThan(0.02);
});

test("a cup goes to the mouth and down again", () => {
  const fromMouth = (seconds: number) => {
    const { hand_right: hand, head } = jointsIn({ act: "drink", seconds, seat: SEAT }).position;
    return hand.distanceTo(head);
  };
  expect(fromMouth(4)).toBeLessThan(0.27);
  expect(fromMouth(1)).toBeGreaterThan(0.4);
});

test("the front row of a group picture stays below the faces behind it", () => {
  const headOf = (pose: (typeof PICTURE_POSES)[number]) => jointsIn({ act: "picture", seconds: 0, pose }).position.head.y;
  const standing = Math.min(...PICTURE_POSES.filter((pose) => !LOW_POSES.includes(pose)).map(headOf));
  for (const pose of LOW_POSES) expect(headOf(pose)).toBeLessThan(standing - 0.25);
});
