import type * as THREE from "three";
import type { ControlHold } from "../rider/rider-view";
import type { Telemetry } from "../sim/ride/telemetry";

/** What the rider does with the levers, the pedals and the throttle. */
export type Controls = Pick<Telemetry, "engineLoad" | "clutch" | "gearPedal" | "frontBrake" | "rearBrake">;

const LEVER_TRAVEL = 0.28;
const GEAR_PEDAL_TRAVEL = 0.2;
const BRAKE_PEDAL_TRAVEL = 0.13;
const TOE_SHARE = 0.8;
const REACHES_PER_SECOND = 14;
/** How far the fingers close again while they pull the lever in. */
const CLOSES_WITH_LEVER = 0.5;
const THROTTLE_PER_SECOND = 9;
const PRESSED = 0.02;

const approach = (value: number, target: number, change: number) =>
  value < target ? Math.min(value + change, target) : Math.max(value - change, target);

/** Moves the levers and pedals of one bike, and tells the rider's hands and feet to go along. */
export class ControlParts {
  readonly hold: ControlHold = { leftFingers: 0, rightFingers: 0, throttle: 0, leftToe: 0, rightToe: 0 };
  private readonly part: Record<"leverLeft" | "leverRight" | "gearPedal" | "brakePedal", THREE.Object3D | undefined>;
  private reachLeft = 0;
  private reachRight = 0;

  /** On a scooter the left lever is the rear brake. A bike with gears has the clutch there and brakes the rear by foot. */
  constructor(bike: THREE.Object3D, private readonly isScooter: boolean) {
    this.part = {
      leverLeft: bike.getObjectByName("lever_left"), leverRight: bike.getObjectByName("lever_right"),
      gearPedal: bike.getObjectByName("gear_pedal"), brakePedal: bike.getObjectByName("brake_pedal"),
    };
  }

  update({ engineLoad, clutch, gearPedal, frontBrake, rearBrake }: Controls, seconds: number): void {
    const { hold, part, isScooter } = this;
    const left = isScooter ? rearBrake : clutch;
    this.reachLeft = approach(this.reachLeft, left > PRESSED ? 1 : 0, REACHES_PER_SECOND * seconds);
    this.reachRight = approach(this.reachRight, frontBrake > PRESSED ? 1 : 0, REACHES_PER_SECOND * seconds);
    const pullLeft = left * this.reachLeft;
    const pullRight = frontBrake * this.reachRight;
    hold.leftFingers = this.reachLeft * (1 - CLOSES_WITH_LEVER * pullLeft);
    hold.rightFingers = this.reachRight * (1 - CLOSES_WITH_LEVER * pullRight);
    hold.throttle = approach(hold.throttle, engineLoad, THROTTLE_PER_SECOND * seconds);
    part.leverLeft?.rotation.set(0, pullLeft * LEVER_TRAVEL, 0);
    part.leverRight?.rotation.set(0, -pullRight * LEVER_TRAVEL, 0);

    const gear = gearPedal * GEAR_PEDAL_TRAVEL;
    const brake = isScooter ? 0 : rearBrake * BRAKE_PEDAL_TRAVEL;
    part.gearPedal?.rotation.set(-gear, 0, 0);
    part.brakePedal?.rotation.set(brake, 0, 0);
    hold.leftToe = gear * TOE_SHARE;
    hold.rightToe = -brake * TOE_SHARE;
  }
}
