import * as THREE from "three";
import type { BikeFit } from "../content/catalog";
import type { Travel } from "./suspension";
import { Tyre } from "./tyre";

/** Everything on the fork that goes up and down with the front wheel. */
const SLIDING_PARTS = /^(wheel_front|caliper|fork_legs|legs|fender.*)$/;
const UP = new THREE.Vector3(0, 1, 0);
const ACROSS = new THREE.Vector3(1, 0, 0);

/** Puts parts into a new group at `pivot` without moving them. */
function regroup(owner: THREE.Object3D, parts: THREE.Object3D[], pivot: THREE.Vector3): THREE.Group {
  const group = new THREE.Group();
  group.position.copy(pivot);
  for (const part of parts) part.position.sub(pivot);
  if (parts.length > 0) group.add(...parts);
  owner.add(group);
  return group;
}

/** The wheels, fork, swing arm and shocks of one bike model. The model faces +Z and stands on Y 0. */
export class RunningGear {
  readonly materials: THREE.Material[];
  readonly fork: THREE.Object3D;
  private readonly slider: THREE.Group;
  private readonly forkUp: THREE.Vector3;
  private readonly frontWheel: THREE.Object3D;
  private readonly rearWheel: THREE.Object3D;
  private readonly rearRest: THREE.Vector3;
  private readonly arm: THREE.Group;
  private readonly armPivot: THREE.Vector3;
  private readonly shock: THREE.Group;
  private readonly shockTop: THREE.Vector3;
  private readonly shockFoot: THREE.Vector3;
  private readonly shockLength: number;
  private readonly frontTyre: Tyre;
  private readonly rearTyre: Tyre;
  private readonly foot = new THREE.Vector3();

  constructor(bike: THREE.Object3D, private readonly fit: Pick<BikeFit, "wheelRadius" | "frontWheelRadius" | "suspension">) {
    const part = (name: string) => {
      const found = bike.getObjectByName(name);
      if (!found) throw new Error(`The bike model has no ${name}`);
      return found;
    };
    const fork = (this.fork = part("fork"));
    this.frontWheel = part("wheel_front");
    this.rearWheel = part("wheel_rear");
    this.frontTyre = new Tyre(this.frontWheel, fork.position.y + this.frontWheel.position.y);
    this.rearTyre = new Tyre(this.rearWheel, this.rearWheel.position.y);
    this.materials = [...this.frontTyre.materials, ...this.rearTyre.materials];

    const { rake, armPivot, armParts, shockTop, shockFoot, shockParts } = fit.suspension;
    this.forkUp = new THREE.Vector3(0, 1, -Math.tan(rake));
    this.slider = regroup(fork, fork.children.filter(({ name }) => SLIDING_PARTS.test(name)), new THREE.Vector3());
    this.armPivot = new THREE.Vector3(0, ...armPivot);
    this.rearRest = this.rearWheel.position.clone();
    this.arm = regroup(bike, armParts.map(part), this.armPivot);

    this.shockTop = new THREE.Vector3(0, ...shockTop);
    this.shockFoot = new THREE.Vector3(0, ...shockFoot);
    const along = this.shockFoot.clone().sub(this.shockTop);
    this.shockLength = along.length();
    const upright = regroup(bike, shockParts.map(part), this.shockTop);
    upright.position.set(0, 0, 0);
    upright.quaternion.setFromUnitVectors(along.normalize(), UP);
    this.shock = new THREE.Group();
    this.shock.position.copy(this.shockTop);
    this.shock.add(upright);
    bike.add(this.shock);
    this.move({ frontAxle: 0, rearAxle: 0, frontTyre: 0, rearTyre: 0 }, 0);
  }

  /** Carries a part, placed in the model's frame, up and down with the front wheel. Call before the fork first moves. */
  carryInFront(part: THREE.Object3D): void {
    this.fork.updateWorldMatrix(true, true);
    this.slider.attach(part);
  }

  roll(metres: number): void {
    const { wheelRadius, frontWheelRadius = wheelRadius } = this.fit;
    this.frontWheel.rotation.x += metres / frontWheelRadius;
    this.rearWheel.rotation.x += metres / wheelRadius;
  }

  move({ frontAxle, rearAxle, frontTyre, rearTyre }: Omit<Travel, "frontBody" | "rearBody">, wheelie: number): void {
    const { arm, armPivot, foot, rearRest, rearWheel, shock, shockFoot, shockTop } = this;
    this.slider.position.copy(this.forkUp).multiplyScalar(frontAxle);

    const swing = Math.asin(THREE.MathUtils.clamp(rearAxle / (armPivot.z - rearRest.z), -0.5, 0.5));
    arm.rotation.x = swing;
    rearWheel.position.copy(rearRest).sub(armPivot).applyAxisAngle(ACROSS, swing).add(armPivot);
    rearWheel.position.y = rearRest.y + rearAxle;

    foot.copy(shockFoot).sub(armPivot).applyAxisAngle(ACROSS, swing).add(armPivot).sub(shockTop);
    shock.scale.y = foot.length() / this.shockLength;
    shock.quaternion.setFromUnitVectors(UP, foot.normalize());

    this.frontTyre.press(frontTyre, wheelie);
    this.rearTyre.press(rearTyre, wheelie);
  }
}
