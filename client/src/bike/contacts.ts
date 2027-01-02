import * as THREE from "three";
import type { BikeFit } from "../content/catalog";
import type { RiderPose } from "../rider/rider-view";
import type { Road } from "../sim/road/road";

const FULL_STEER_ANGLE = 0.35;
const FORK_PIVOT = new THREE.Vector3(0, 0.95, -0.4);
const UP = new THREE.Vector3(0, 1, 0);
const LOOK_AHEAD_METRES = 6;
const LOOK_AHEAD_SECONDS = 1.1;
const LOOKS_FROM_SPEED = 4;
const MOST_HEAD_TURN = 0.6;

const onRight = (point: readonly [number, number, number]) => new THREE.Vector3(...point);
const onLeft = ([x, y, z]: readonly [number, number, number]) => new THREE.Vector3(-x, y, z);

/** The turn of the fork about its upright axis, positive to the left. */
export function forkAngle(steer: number, speed: number): number {
  return (-steer * FULL_STEER_ANGLE) / (1 + speed / 4);
}

export function restingRider({ rightGrip, rightFootrest, standsUpright, seatDrop, leansAhead, gripRoll }: BikeFit): RiderPose {
  return {
    leftHand: onLeft(rightGrip),
    rightHand: onRight(rightGrip),
    leftFoot: onLeft(rightFootrest),
    rightFoot: onRight(rightFootrest),
    standing: 0,
    standsUpright,
    seatDrop,
    leansAhead,
    gripRoll,
    lean: 0,
    look: 0,
  };
}

/** How far the rider turns their head, in radians to the right, to see where the road goes. */
export function lookIntoBend(road: Road, s: number, heading: number, speed: number): number {
  const turn = road.at(s + LOOK_AHEAD_METRES + speed * LOOK_AHEAD_SECONDS).heading - road.at(s).heading - heading;
  return Math.min(Math.max(turn, -MOST_HEAD_TURN), MOST_HEAD_TURN) * Math.min(speed / LOOKS_FROM_SPEED, 1);
}

function turnWithFork(point: THREE.Vector3, angle: number): void {
  point.sub(FORK_PIVOT).applyAxisAngle(UP, angle).add(FORK_PIVOT);
}

export function holdGrips(rider: RiderPose, { rightGrip }: BikeFit, angle: number): void {
  turnWithFork(rider.leftHand.copy(onLeft(rightGrip)), angle);
  turnWithFork(rider.rightHand.copy(onRight(rightGrip)), angle);
}

export function placeDashboard(panel: THREE.Object3D, { dashboard }: BikeFit, angle: number): void {
  const turn = dashboard.turnsWithBars ? angle : 0;
  panel.position.set(...dashboard.position);
  turnWithFork(panel.position, turn);
  panel.rotation.set(dashboard.tilt, turn, 0, "YXZ");
}
