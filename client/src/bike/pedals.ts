import type * as THREE from "three";
import type { EngineSound, PedalFit } from "../content/catalog";
import type { RiderPose } from "../rider/rider-view";

/** Metres from the middle of the pedal back to the ankle, and from there up to the sole. */
const ANKLE_BEHIND = 0.115;
const SOLE_HEIGHT = 0.008;
/** Metres a friend rides on one turn of the cranks, since their gear is not known. */
const USUAL_METRES_PER_TURN = 7;
const FASTEST_TURNS = 1.8;
/** Metres per second at which the cranks reach the speed that the gear asks for. */
const TURNS_FULLY_AT = 2;
const SPIN_UP_SECONDS = 0.12;
/** Radians the toes drop at the bottom of the stroke. */
const TOES_DROP = 0.16;
/** Standing up, the heels come off: metres the ankles rise and radians the toes point down. */
const HEELS_UP = 0.055;
const TOES_STANDING = 0.45;
/** Metres the hips bob on every push while standing. */
const HIPS_BOB = 0.045;
const FULL_TURN = 2 * Math.PI;

/** The cranks of a bicycle, and the feet that go round with them. */
export class Pedals {
  /** Radians since the right foot was at the top. */
  private angle = FULL_TURN / 4;
  private turnsPerSecond = 0;
  private readonly cranks: THREE.Object3D;
  private readonly pedals: THREE.Object3D[];

  constructor(bike: THREE.Object3D, private readonly fit: PedalFit, private readonly cadence: Pick<EngineSound, "idleRpm" | "limiterRpm">) {
    this.cranks = bike.getObjectByName("cranks")!;
    this.pedals = ["pedal_left", "pedal_right"].map((name) => bike.getObjectByName(name)!);
    this.show();
  }

  /** `engineSpeed` is the cadence from 0 to 1, and only known for the rider's own bicycle. */
  turn(speed: number, isPedalling: boolean, engineSpeed: number | undefined, seconds: number): void {
    const { idleRpm, limiterRpm } = this.cadence;
    const geared = engineSpeed === undefined ? Math.min(speed / USUAL_METRES_PER_TURN, FASTEST_TURNS) : (idleRpm + engineSpeed * (limiterRpm - idleRpm)) / 60;
    const wanted = isPedalling ? geared * Math.min(Math.max(speed, 0) / TURNS_FULLY_AT, 1) : 0;
    this.turnsPerSecond += (wanted - this.turnsPerSecond) * (1 - Math.exp(-seconds / SPIN_UP_SECONDS));
    this.angle = (this.angle + this.turnsPerSecond * FULL_TURN * seconds) % FULL_TURN;
    this.show();
  }

  /** Which way the pushing foot tips the bicycle, from 1 to the left to -1 to the right. */
  get tip(): number {
    return Math.sin(this.angle) * Math.min(this.turnsPerSecond, 1);
  }

  carryFeet(rider: RiderPose): void {
    const { cranks: [y, z], length, side } = this.fit;
    const up = Math.cos(this.angle);
    const ahead = Math.sin(this.angle);
    const sole = SOLE_HEIGHT + HEELS_UP * rider.standing;
    rider.rightFoot.set(side, y + length * up + sole, z - length * ahead + ANKLE_BEHIND);
    rider.leftFoot.set(-side, y - length * up + sole, z + length * ahead + ANKLE_BEHIND);
    rider.lowestFoot = { y: y - length + sole + HIPS_BOB * ahead ** 2 * rider.standing, z: z + ANKLE_BEHIND };
    if (!rider.hold) return;
    const toes = TOES_STANDING * rider.standing;
    rider.hold.rightToe = -toes - (TOES_DROP * (1 - up)) / 2;
    rider.hold.leftToe = -toes - (TOES_DROP * (1 + up)) / 2;
  }

  private show(): void {
    this.cranks.rotation.x = this.angle;
    for (const pedal of this.pedals) pedal.rotation.x = -this.angle;
  }
}
