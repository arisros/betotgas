import * as THREE from "three";
import type { RiderView } from "../rider/rider-view";
import type { Fall } from "../sim/ride/crash";
import { Ragdoll, type Launch, type Obstacle, type Solid, type Vector } from "../sim/ride/ragdoll";
import type { Road } from "../sim/road/road";

const TAIL = new THREE.Vector3(0, 0.5, 0.75);
const NOSE = new THREE.Vector3(0, 0.55, -0.6);
const BIKE_RADIUS = 0.2;

interface FallenPose {
  s: number;
  heading: number;
  speed: number;
  lean: number;
  isFallen: boolean;
  fall?: Fall | null;
}

interface Sliding {
  /** The road below the hips, in the world. */
  hips: THREE.Vector3;
  place: { s: number; d: number };
  /** Metres from the road to the hips. */
  height: number;
  speed: number;
  heading: number;
}

export function launchOf({ s, heading, speed, lean, fall }: FallenPose, road: Road): Launch {
  const point = road.at(s);
  const [sin, cos] = [Math.sin(point.heading + heading), Math.cos(point.heading + heading)];
  const climb = point.grade * Math.cos(heading);
  return { velocity: [sin * speed, climb * speed, -cos * speed], right: [cos, 0, sin], lean, fall };
}

/** Lets the rider fall by themselves while the bike is down, and seats them again when it is up. */
export class Thrown {
  private ragdoll: Ragdoll | null = null;
  private speed = 0;
  private heading = 0;
  private height = 0;
  private readonly point = new THREE.Vector3();

  constructor(private readonly rider: RiderView, private readonly bike: THREE.Object3D) {}

  /** Returns whether the rider is off the bike. Call after the bike has moved. */
  update(pose: FallenPose, road: Road, seconds: number, solids: readonly Solid[]): boolean {
    if (!pose.isFallen) {
      if (this.ragdoll) this.rider.holdOn();
      this.ragdoll = null;
      return false;
    }
    this.ragdoll ??= new Ragdoll(this.rider.letGo(), launchOf(pose, road), pose.s);
    const [x, , z] = this.ragdoll.point("pelvis");
    this.ragdoll.advance(road, seconds, this.obstacle(), solids);
    const [nextX, , nextZ] = this.ragdoll.point("pelvis");
    if (seconds > 0) {
      this.speed = Math.hypot(nextX - x, nextZ - z) / seconds;
      this.heading = Math.atan2(nextX - x, z - nextZ);
    }
    this.height = this.ragdoll.point("pelvis")[1] - road.at(this.ragdoll.place.s).y;
    this.rider.follow(this.ragdoll);
    return true;
  }

  /** How the rider on the ground moves, or nothing while they ride. */
  get sliding(): Sliding | null {
    if (!this.ragdoll) return null;
    const { place } = this.ragdoll;
    const hips = new THREE.Vector3(...this.ragdoll.point("pelvis"));
    hips.y -= this.height;
    return { hips, place, height: this.height, speed: this.speed, heading: this.heading };
  }

  private obstacle(): Obstacle {
    this.bike.updateWorldMatrix(true, false);
    const inWorld = (point: THREE.Vector3) => this.bike.localToWorld(this.point.copy(point)).toArray() as Vector;
    return { from: inWorld(TAIL), to: inWorld(NOSE), radius: BIKE_RADIUS };
  }
}
