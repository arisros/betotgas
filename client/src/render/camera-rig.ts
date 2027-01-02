import * as THREE from "three";
import type { BikePose } from "../bike/bike-view";
import type { Road } from "../sim/road/road";

/** Metres per second where speed starts to show and where it shows in full, about 25 and 90 km/h. */
const FELT_FROM = 7;
const FELT_FULL = 25;
/** Degrees wider at full speed. An upright picture is already wide, so it gains less. */
const CHASE_WIDEN = { sideways: 15, upright: 12 };
const COCKPIT_WIDEN = { sideways: 10, upright: 7 };
/** Metres of shake from speed alone, kept small against motion sickness. */
const COCKPIT_BUZZ = 0.004;
const CHASE_BUZZ = 0.012;
/** What a full hard stop does: degrees narrower, metres closer and radians of nod. */
const BRAKE_NARROW = 4;
const BRAKE_CLOSER = 0.35;
const BRAKE_NOD = 0.03;
/** How fast the camera takes up a brake and lets it go, per second. */
const BRAKE_TAKE_UP = 8;
const BRAKE_LET_GO = 4;
/** Keeps a thrown rider in the picture, who stops behind the bike. */
const FALL_STEP_BACK = 3.5;
/** Metres the hardest bump shakes the view. */
const COCKPIT_JOLT = 0.05;
const CHASE_JOLT = 0.07;
/** Bent knees soak up part of a bump. */
const KNEES_SOAK_UP = 0.6;

/** The part of the road's slope the view tilts with. The rest shows as road that rises or falls ahead. */
const SLOPE_FOLLOWED = 0.3;
/** Radians the rider looks down. Upright they look further down, which leaves room for the buttons below the handlebar. */
const LOOK_DOWN = { sideways: 0.34, upright: 0.46 };
/** Radians more on the pegs, so the bars stay in view from higher up. */
const STANDING_LOOK_DOWN = 0.17;
/** Degrees from the bottom to the top of the picture. */
const COCKPIT_VIEW = { sideways: 74, upright: 94 };
/** Metres from the grip to the outside of the hand, and back to the wrist. */
const HAND = { outside: 0.07, behind: 0.07 };
const MOST_STEP_BACK = 0.45;

/** How much of the speed the camera shows, from 0 to 1. Flat when slow, so that fast stands apart. */
export const speedFeel = (speed: number) => THREE.MathUtils.smoothstep(speed, FELT_FROM, FELT_FULL);

/** From 0 to 1: how hard the rider brakes while there is speed to lose. */
function hardBraking({ controls, speed, isFallen }: BikePose): number {
  if (isFallen || !controls) return 0;
  const lever = Math.max(controls.frontBrake, controls.rearBrake * 0.6);
  return THREE.MathUtils.smoothstep(lever, 0.3, 0.9) * THREE.MathUtils.smoothstep(speed, 4, 14);
}

const joltOf = ({ frontJolt = 0, rearJolt = 0, standing }: BikePose) =>
  Math.max(frontJolt, rearJolt) * (1 - standing * KNEES_SOAK_UP);

export class CameraRig {
  private cameraD = 0;
  private cameraHeading = 0;
  private shake = 0;
  private stepBack = 0;
  private braking = 0;
  private lastRideAlong = 0;

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  /** Metres the eyes move back so that both hands fit in a narrow picture. The grip is measured from the eyes. */
  stepBackToShow(grip: THREE.Vector3): number {
    if (this.camera.aspect >= 1) return 0;
    const halfWidth = Math.tan(THREE.MathUtils.degToRad(COCKPIT_VIEW.upright / 2)) * this.camera.aspect;
    const [ahead, down] = [Math.cos(LOOK_DOWN.upright), Math.sin(LOOK_DOWN.upright)];
    const depth = (-grip.z - HAND.behind) * ahead - grip.y * down;
    const wantedDepth = (Math.abs(grip.x) + HAND.outside) / halfWidth;
    return THREE.MathUtils.clamp((wantedDepth - depth) / ahead, 0, MOST_STEP_BACK);
  }

  /** The view from the rider's eyes. */
  rideAlong(pose: BikePose, eye: THREE.Vector3, road: Road): void {
    this.camera.position.copy(eye);
    // The view gets no frame time, so it keeps its own.
    const now = performance.now();
    this.takeUpBrake(pose, THREE.MathUtils.clamp((now - this.lastRideAlong) / 1000, 0, 0.1));
    this.lastRideAlong = now;
    const feel = speedFeel(pose.speed);
    this.shake = pose.isFallen ? 0.04 : feel * COCKPIT_BUZZ + joltOf(pose) * COCKPIT_JOLT;
    this.camera.position.y += this.jitter();
    const { heading, grade } = road.at(pose.s);
    const { heading: bendHeading } = road.at(pose.s + 6 + pose.speed * 0.6);
    const lookHeading = heading + pose.heading * 0.6 + (bendHeading - heading) * 0.45;
    const hold = this.camera.aspect < 1 ? "upright" : "sideways";
    const lookPitch = Math.atan(grade) * SLOPE_FOLLOWED - LOOK_DOWN[hold] - pose.standing * STANDING_LOOK_DOWN + pose.wheelie * 0.45 - this.braking * BRAKE_NOD;
    this.camera.rotation.set(lookPitch, -lookHeading, -pose.lean * (0.55 + feel * 0.13), "YXZ");
    // Never narrower than the view that `stepBackToShow` fits the hands into.
    this.zoomTo(COCKPIT_VIEW[hold] + Math.max(feel * COCKPIT_WIDEN[hold] - this.braking * BRAKE_NARROW, 0));
  }

  snapTo(pose: BikePose): void {
    this.cameraD = pose.d;
    this.cameraHeading = pose.heading;
    this.braking = 0;
  }

  follow(pose: BikePose, road: Road, seconds: number): void {
    const catchUp = 1 - Math.exp(-seconds * 5);
    this.cameraD += (pose.d - this.cameraD) * catchUp;
    this.cameraHeading += (pose.heading - this.cameraHeading) * catchUp;
    this.takeUpBrake(pose, seconds);
    const feel = speedFeel(pose.speed);
    const hold = this.camera.aspect < 1 ? "upright" : "sideways";
    const bike = road.toWorld(pose.s, pose.d);
    const point = road.at(pose.s);
    const heading = point.heading + this.cameraHeading * 0.7;
    this.stepBack += ((pose.isFallen ? FALL_STEP_BACK : 0) - this.stepBack) * (1 - Math.exp(-seconds * 1.5));
    const distance = 3.9 - feel * 0.4 - this.braking * BRAKE_CLOSER + this.stepBack;
    const behind = road.at(pose.s - distance);
    this.shake = pose.isFallen ? 0.05 * Math.min(pose.speed / 5, 1) : feel * CHASE_BUZZ + joltOf(pose) * CHASE_JOLT;
    this.camera.position.set(
      bike.x - Math.sin(heading) * distance + Math.cos(heading) * (this.cameraD - pose.d) + this.jitter(),
      bike.y + Math.max(behind.y - bike.y, 0) * SLOPE_FOLLOWED + 1.95 - feel * 0.15 + this.jitter(),
      bike.z + Math.cos(heading) * distance + Math.sin(heading) * (this.cameraD - pose.d),
    );
    const ahead = road.toWorld(pose.s + 9, pose.d * 0.7);
    this.camera.lookAt(
      THREE.MathUtils.lerp(bike.x, ahead.x, 0.5), bike.y + (ahead.y - bike.y) * SLOPE_FOLLOWED / 2 + 1, THREE.MathUtils.lerp(bike.z, ahead.z, 0.5),
    );
    this.camera.rotateZ(-pose.lean * (0.12 + feel * 0.08));
    this.zoomTo((hold === "upright" ? 74 : 58) + feel * CHASE_WIDEN[hold] - this.braking * BRAKE_NARROW);
  }

  private takeUpBrake(pose: BikePose, seconds: number): void {
    const wanted = hardBraking(pose);
    const rate = wanted > this.braking ? BRAKE_TAKE_UP : BRAKE_LET_GO;
    this.braking += (wanted - this.braking) * (1 - Math.exp(-seconds * rate));
  }

  private zoomTo(fov: number): void {
    if (Math.abs(this.camera.fov - fov) < 0.1) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  private jitter(): number {
    return (Math.random() - 0.5) * this.shake;
  }
}
