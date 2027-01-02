import * as THREE from "three";
import { expect, test } from "vitest";
import { Joints, SIDES, type RestJoints } from "./joints";
import type { RiderPose } from "./rider-view";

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

function poseAt(standing: number, barAngle = 0, lean = 0, look = 0): RiderPose {
  const pivot = at(0, 0.95, -0.4);
  const grip = (x: number) => at(x, 1.047, -0.21).sub(pivot).applyAxisAngle(at(0, 1, 0), barAngle).add(pivot);
  const [leftFoot, rightFoot] = [at(-0.19, 0.385, -0.05), at(0.19, 0.385, -0.05)];
  return { leftHand: grip(-0.32), rightHand: grip(0.32), leftFoot, rightFoot, standing, lean, look };
}

const resting = { leftFingers: 0, rightFingers: 0, throttle: 0, leftToe: 0, rightToe: 0 };

/** A point of the drawn body, where the solved joints put it. */
function carried({ position, turn }: Joints, name: keyof RestJoints, drawn: THREE.Vector3): THREE.Vector3 {
  return drawn.clone().sub(REST[name]).applyQuaternion(turn[name]).add(position[name]);
}

test("opening the throttle drops the right wrist and keeps the hand around the grip", () => {
  const joints = new Joints(REST);
  const pose = poseAt(0);
  const gripAsDrawn = at(0.32, 1.072, -0.285);
  joints.solve({ ...pose, hold: resting });
  const shut = joints.position.hand_right.clone();
  const left = joints.position.hand_left.clone();
  joints.solve({ ...pose, hold: { ...resting, throttle: 1 } });
  expect(joints.position.hand_right.y).toBeLessThan(shut.y - 0.02);
  expect(joints.position.hand_left).toEqual(left);
  expect(carried(joints, "hand_right", gripAsDrawn).distanceTo(pose.rightHand)).toBeLessThan(0.005);
});

test("the fingers reach forward for the lever, and toes go up and down with the pedals", () => {
  const joints = new Joints(REST);
  const fingertip = at(0.295, 1.054, -0.318);
  const toe = at(0.168, 0.392, -0.28);
  joints.solve({ ...poseAt(0), hold: resting });
  const [tip, restingToe] = [carried(joints, "fingers_right", fingertip), carried(joints, "foot_right", toe)];
  joints.solve({ ...poseAt(0), hold: { ...resting, rightFingers: 1, rightToe: -0.1 } });
  expect(carried(joints, "fingers_right", fingertip).z).toBeLessThan(tip.z - 0.03);
  expect(carried(joints, "foot_right", toe).y).toBeLessThan(restingToe.y - 0.01);
});

const everyPose =[0, 0.25, 0.5, 0.75, 1].flatMap((standing) =>
  [-0.35, -0.2, 0, 0.2, 0.35].flatMap((barAngle) => [-0.8, -0.4, 0, 0.4, 0.8].map((lean) => ({ standing, barAngle, lean }))),
);

test("limbs keep their length, so no joint opens up", () => {
  const joints = new Joints(REST);
  for (const { standing, barAngle, lean } of everyPose) {
    joints.solve(poseAt(standing, barAngle, lean));
    for (const side of SIDES) {
      for (const [from, to] of [["upper_arm", "lower_arm"], ["lower_arm", "hand"], ["thigh", "shin"], ["shin", "foot"]] as const) {
        const [a, b] = [`${from}_${side}`, `${to}_${side}`] as const;
        const length = joints.position[a].distanceTo(joints.position[b]);
        expect(length, `${a} standing ${standing} bars ${barAngle}`).toBeCloseTo(REST[a].distanceTo(REST[b]), 4);
      }
    }
  }
});

test("each part points at the next joint", () => {
  const joints = new Joints(REST);
  joints.solve(poseAt(0.6, 0.3));
  const elbow = REST.lower_arm_left.clone().sub(REST.upper_arm_left)
    .applyQuaternion(joints.turn.upper_arm_left).add(joints.position.upper_arm_left);
  expect(elbow.distanceTo(joints.position.lower_arm_left)).toBeLessThan(1e-4);
});

test("elbows and knees always keep a bend", () => {
  const joints = new Joints(REST);
  const arm = REST.upper_arm_left.distanceTo(REST.lower_arm_left) + REST.lower_arm_left.distanceTo(REST.hand_left);
  const leg = REST.thigh_left.distanceTo(REST.shin_left) + REST.shin_left.distanceTo(REST.foot_left);
  for (const { standing, barAngle, lean } of everyPose) {
    joints.solve(poseAt(standing, barAngle, lean));
    for (const side of SIDES) {
      const { position } = joints;
      expect(position[`upper_arm_${side}`].distanceTo(position[`hand_${side}`])).toBeLessThan(arm * 0.985);
      expect(position[`thigh_${side}`].distanceTo(position[`foot_${side}`])).toBeLessThan(leg * 0.985);
    }
  }
});

test("standing up and steering move every joint in small steps", () => {
  const joints = new Joints(REST);
  const before = new THREE.Vector3();
  for (const name of ["head", "lower_arm_left", "shin_right"] as const) {
    joints.solve(poseAt(0, -0.35));
    for (let step = 1; step <= 100; step++) {
      before.copy(joints.position[name]);
      joints.solve(poseAt(step / 100, -0.35 + 0.007 * step));
      expect(joints.position[name].distanceTo(before), `${name} step ${step}`).toBeLessThan(0.02);
    }
  }
});

const forward = (turn: THREE.Quaternion) => at(0, 0, -1).applyQuaternion(turn);
const upward = (turn: THREE.Quaternion) => at(0, 1, 0).applyQuaternion(turn);

test("a seated rider hangs into the bend and opens the inner knee", () => {
  const joints = new Joints(REST);
  for (const [lean, inner, outer] of [[0.7, "right", "left"], [-0.7, "left", "right"]] as const) {
    const inside = Math.sign(lean);
    joints.solve(poseAt(0, 0, lean));
    const { position } = joints;
    expect(position.torso.x * inside).toBeGreaterThan(0.03);
    expect(position.head.x * inside).toBeGreaterThan(position.torso.x * inside + 0.08);
    expect(Math.abs(position[`shin_${inner}`].x)).toBeGreaterThan(Math.abs(position[`shin_${outer}`].x) + 0.05);
  }
});

const calm = { tuck: 0, sway: 0, lift: 0, hang: 0, nod: 0 };
/** Metres a joint is above the road beside a bike that leans to the right. */
const aboveRoad = ({ x, y }: THREE.Vector3, lean: number) => y * Math.cos(lean) - x * Math.sin(lean);

test("the lower the bike, the further the rider hangs off, with the knee and the elbow close to the road but never in it", () => {
  const joints = new Joints(REST);
  const hips: number[] = [];
  for (const lean of [0.3, 0.6, 0.75, 1]) {
    joints.solve({ ...poseAt(0, 0, lean), posture: calm });
    const { torso, shin_right: knee, lower_arm_right: elbow } = joints.position;
    hips.push(torso.x);
    expect(aboveRoad(knee, lean)).toBeGreaterThan(0.06);
    expect(aboveRoad(elbow, lean)).toBeGreaterThan(0.05);
  }
  expect(hips[1]).toBeGreaterThan(hips[0]! + 0.02);
  // From here on the outer arm is straight.
  expect(Math.min(...hips.slice(2))).toBeGreaterThan(0.11);
  expect(aboveRoad(joints.position.shin_right, 1)).toBeLessThan(0.3);
});

test("leaning over moves every joint in small steps, also with a loose leg", () => {
  const joints = new Joints(REST);
  for (const legOut of [0, 1]) {
    let last: RestJoints | null = null;
    for (let lean = -1; lean <= 1; lean += 0.01) {
      joints.solve({ ...lowBars(lean), posture: { ...calm, legOut } });
      const now = Object.fromEntries(Object.entries(joints.position).map(([name, place]) => [name, place.clone()])) as RestJoints;
      if (last) for (const name of Object.keys(now) as (keyof RestJoints)[]) expect(now[name].distanceTo(last[name]), name).toBeLessThan(0.05);
      last = now;
    }
  }
});

/** The low grips of a sport bike. */
function lowBars(lean: number): RiderPose {
  const pose = poseAt(0, 0, lean);
  pose.leftHand.y = pose.rightHand.y = 0.95;
  return pose;
}

test("on low bars a racer lies beside the tank, with the outer arm over it and the inner knee out", () => {
  const joints = new Joints(REST);
  const headAt = (lean: number) => {
    joints.solve({ ...lowBars(lean), posture: calm });
    return joints.position.head.y;
  };
  const upright = headAt(0);
  for (const lean of [0.95, -0.95]) {
    expect(headAt(lean)).toBeLessThan(upright - 0.15);
    const { position } = joints;
    const [inner, outer, inside] = lean > 0 ? (["right", "left", 1] as const) : (["left", "right", -1] as const);
    expect(position[`shin_${inner}`].x * inside).toBeGreaterThan(position[`foot_${inner}`].x * inside + 0.08);
    expect(position[`lower_arm_${outer}`].y).toBeGreaterThan(position[`hand_${outer}`].y + 0.05);
    expect(position.head.x * inside).toBeLessThan(0.55);
    expect(Math.abs(position[`shin_${outer}`].x)).toBeLessThan(Math.abs(position[`foot_${outer}`].x) + 0.02);
  }
});

test("a racer's wrists stay nearly straight while hanging off, also with the throttle open", () => {
  const joints = new Joints(REST);
  for (const lean of [-0.95, -0.7, 0.7, 0.95]) for (const throttle of [0, 1]) {
    joints.solve({ ...lowBars(lean), leansAhead: 0.42, posture: calm, hold: { ...resting, throttle } });
    for (const side of SIDES) {
      const forearm = joints.position[`hand_${side}`].clone().sub(joints.position[`lower_arm_${side}`]);
      const hand = at(0, 0, -1).applyQuaternion(joints.turn[`hand_${side}`]);
      expect(THREE.MathUtils.radToDeg(hand.angleTo(forearm)), `${side} at ${lean}, throttle ${throttle}`).toBeLessThan(40);
    }
  }
});

test("braking into a bend takes the inner foot off its rest on low bars only, and puts it back once the bike is low", () => {
  const joints = new Joints(REST);
  const footAt = (pose: RiderPose, side: "left" | "right") => {
    joints.solve({ ...pose, posture: { ...calm, legOut: 1 } });
    return Math.abs(joints.position[`foot_${side}`].x);
  };
  expect(footAt(lowBars(0.25), "right")).toBeGreaterThan(0.4);
  expect(footAt(lowBars(0.25), "left")).toBeCloseTo(0.19);
  expect(footAt(lowBars(-0.25), "left")).toBeGreaterThan(0.4);
  expect(footAt(lowBars(0), "right")).toBeCloseTo(0.19);
  expect(footAt(lowBars(0.6), "right")).toBeCloseTo(0.19);
  expect(footAt({ ...poseAt(0, 0, 0.25), leftHand: at(-0.32, 1.13, -0.21), rightHand: at(0.32, 1.13, -0.21) }, "right")).toBeCloseTo(0.19);
});

test("a standing rider stays upright while the bike leans under them", () => {
  const joints = new Joints(REST);
  joints.solve(poseAt(1, 0, 0.7));
  expect(joints.position.head.x).toBeLessThan(-0.08);
});

test("on a flat floor the rider stands up straight and aims along the road, the left hand and foot ahead", () => {
  const joints = new Joints(REST);
  const leg = REST.thigh_left.distanceTo(REST.shin_left) + REST.shin_left.distanceTo(REST.foot_left);
  joints.solve({ ...poseAt(1), standsUpright: true, aim: 1 });
  const { chest, foot_left: ahead, foot_right: behind, head, hand_left: front, hand_right: back, upper_arm_right: shoulder, thigh_left: hip, torso } = joints.position;
  expect(hip.distanceTo(ahead)).toBeGreaterThan(leg * 0.93);
  expect(behind.z - ahead.z).toBeGreaterThan(0.15);
  expect(back.z - front.z).toBeGreaterThan(0.2);
  expect(Math.abs(front.x - back.x)).toBeLessThan(0.08);
  for (const hand of [front, back]) expect(Math.abs(hand.y - shoulder.y)).toBeLessThan(0.12);
  expect(Math.abs(Math.atan2(torso.z - chest.z, chest.y - torso.y))).toBeLessThan(0.4);
  expect(head.y - ahead.y).toBeGreaterThan(leg + 0.6);
});

test("on a flat floor the hands stay on the grips until the rider aims", () => {
  const joints = new Joints(REST);
  const pose = poseAt(1);
  joints.solve(pose);
  const held = joints.position.hand_left.clone();
  joints.solve({ ...pose, standsUpright: true, aim: 0 });
  expect(joints.position.hand_left.distanceTo(held)).toBeLessThan(1e-6);
  joints.solve({ ...pose, standsUpright: true, aim: 1 });
  expect(joints.position.hand_left.distanceTo(held)).toBeGreaterThan(0.2);
});

test("getting up on a flat floor moves every joint in small steps", () => {
  const joints = new Joints(REST);
  const before = new THREE.Vector3();
  for (const name of ["head", "hand_left", "hand_right", "shin_right"] as const) {
    joints.solve({ ...poseAt(0), standsUpright: true, aim: 1 });
    for (let step = 1; step <= 100; step++) {
      before.copy(joints.position[name]);
      joints.solve({ ...poseAt(step / 100), standsUpright: true, aim: 1 });
      expect(joints.position[name].distanceTo(before), `${name} step ${step}`).toBeLessThan(0.025);
    }
  }
});

test("the head turns towards the bend and stays closer to level than the bike", () => {
  const joints = new Joints(REST);
  joints.solve(poseAt(0, 0, 0.7, 0.5));
  expect(forward(joints.turn.head).x).toBeGreaterThan(0.4);
  const bikeRoll = new THREE.Quaternion().setFromAxisAngle(at(0, 0, 1), -0.7);
  joints.solve(poseAt(0, 0, 0.7));
  const headInWorld = upward(bikeRoll.clone().multiply(joints.turn.head));
  expect(headInWorld.x).toBeLessThan(upward(bikeRoll).x * 0.6);
});

test("a low seat takes the hips down and leaves the hands, the feet and a standing rider where they are", () => {
  const [usual, low] = [new Joints(REST), new Joints(REST)];
  usual.solve(poseAt(0));
  low.solve({ ...poseAt(0), seatDrop: 0.1 });
  expect(low.position.torso.y).toBeCloseTo(usual.position.torso.y - 0.1);
  for (const name of ["hand_left", "hand_right", "foot_left", "foot_right"] as const) expect(low.position[name]).toEqual(usual.position[name]);

  usual.solve(poseAt(1));
  low.solve({ ...poseAt(1), seatDrop: 0.1 });
  expect(low.position.torso).toEqual(usual.position.torso);
});

test("on a low seat the hips come forward to high bars, and never past the tank", () => {
  const joints = new Joints(REST);
  const pose = { ...poseAt(0, 0.35), seatDrop: 0.13 };
  joints.solve(pose);
  const near = joints.position.torso.z;
  for (const hand of [pose.leftHand, pose.rightHand]) hand.add(at(0, 0.2, -0.25));
  joints.solve(pose);
  expect(joints.position.torso.z).toBeLessThan(near - 0.02);
  expect(joints.position.torso.z).toBeGreaterThanOrEqual(REST.torso.z - 0.14 - 1e-9);
});

test("both sides mirror each other when riding straight", () => {
  const joints = new Joints(REST);
  joints.solve(poseAt(0.4));
  expect(joints.position.lower_arm_left.x).toBeCloseTo(-joints.position.lower_arm_right.x);
  expect(joints.position.shin_left.z).toBeCloseTo(joints.position.shin_right.z);
});

const gesturing = (footDown: number, wave = 0, waveSwing = 0, standing = 0, lean = 0): RiderPose =>
  ({ ...poseAt(standing, 0, lean), posture: { tuck: 0, sway: 0, lift: 0, hang: 0, nod: 0, gesture: { footDown, stride: 0, strideLift: 0, wave, waveSwing } } });
const BALL_OF_LEFT_FOOT = at(-0.165, 0.38, -0.22);

test("a seated rider keeps the elbows bent, not locked out", () => {
  const joints = new Joints(REST);
  for (const lean of [0, 0.5]) {
    joints.solve(gesturing(0, 0, 0, 0, lean));
    for (const side of SIDES) {
      const elbow = joints.position[`lower_arm_${side}`];
      const bend = joints.position[`upper_arm_${side}`].clone().sub(elbow).angleTo(joints.position[`hand_${side}`].clone().sub(elbow));
      expect(THREE.MathUtils.radToDeg(bend), `${side} lean ${lean}`).toBeLessThan(120);
    }
  }
});

test("the left foot stands on the road at a stop, also on a leaning bike, and the right one stays on its rest", () => {
  const joints = new Joints(REST);
  for (const lean of [-0.15, 0, 0.15]) {
    const pose = gesturing(1, 0, 0, 0, lean);
    joints.solve(pose);
    const ball = carried(joints, "foot_left", BALL_OF_LEFT_FOOT);
    const aboveRoad = ball.y * Math.cos(lean) - ball.x * Math.sin(lean);
    expect(Math.abs(aboveRoad), `lean ${lean}`).toBeLessThan(0.025);
    expect(joints.position.foot_right.x).toBeCloseTo(pose.rightFoot.x);
    expect(joints.position.torso.y).toBeGreaterThan(REST.torso.y - 0.08);
  }
});

test("a rider on the pegs keeps both feet there", () => {
  const joints = new Joints(REST);
  joints.solve(gesturing(0, 0, 0, 1));
  const foot = joints.position.foot_left.clone();
  joints.solve(gesturing(1, 0, 0, 1));
  expect(joints.position.foot_left).toEqual(foot);
});

test("a wave takes the right hand beside the head and leaves the left hand and the body alone", () => {
  const joints = new Joints(REST);
  joints.solve(gesturing(1));
  const [left, chest] = [joints.position.hand_left.clone(), joints.position.chest.clone()];
  joints.solve(gesturing(1, 1, 1));
  const { hand_right: hand, head, upper_arm_right: shoulder } = joints.position;
  const right = hand.x;
  expect(hand.y).toBeGreaterThan(shoulder.y + 0.2);
  expect(hand.x).toBeGreaterThan(head.x + 0.2);
  expect(joints.position.hand_left).toEqual(left);
  expect(joints.position.chest).toEqual(chest);
  joints.solve(gesturing(1, 1, -1));
  expect(joints.position.hand_right.x).toBeLessThan(right - 0.1);
  joints.solve(gesturing(1, 1, 1), false);
  expect(joints.position.hand_right.y).toBeLessThan(shoulder.y);
});

test("gestures keep every limb in one piece and move it in small steps", () => {
  const joints = new Joints(REST);
  const last = new Map<string, THREE.Vector3>();
  for (let step = 0; step <= 200; step++) {
    joints.solve(gesturing(Math.min(step / 100, 1), Math.max(step / 100 - 1, 0)));
    for (const side of SIDES) {
      for (const [from, to] of [["upper_arm", "lower_arm"], ["lower_arm", "hand"], ["thigh", "shin"], ["shin", "foot"]] as const) {
        const [a, b] = [`${from}_${side}`, `${to}_${side}`] as const;
        expect(joints.position[a].distanceTo(joints.position[b]), `${a} step ${step}`).toBeCloseTo(REST[a].distanceTo(REST[b]), 4);
        const before = last.get(b);
        if (before) expect(before.distanceTo(joints.position[b]), `${b} step ${step}`).toBeLessThan(0.03);
        last.set(b, joints.position[b].clone());
      }
    }
  }
});
