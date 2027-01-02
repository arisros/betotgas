import { PerspectiveCamera, Quaternion, Vector3 } from "three";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { BikePose } from "../bike/bike-view";
import { BIKES, ROUTES } from "../content/catalog";
import { nextSteer } from "../input/steer-ramp";
import { CameraRig } from "../render/camera-rig";
import { startingState, step, STEP_SECONDS } from "../sim/ride/bike";
import { createRoad } from "../sim/road/road";
import { betweenSteps } from "./between-steps";

const road = createRoad(ROUTES.get("bukit-kopi"));
const { tuning } = BIKES.get("matic");
const SECONDS = 4;

interface Shot {
  time: number;
  steer: number;
  lean: number;
  camera: Vector3;
  turn: Quaternion;
  fov: number;
}

/** A rider opens the throttle, leans right for a second and brakes, drawn with frames of these lengths in turn. */
function film(view: "chase" | "cockpit", frames: readonly number[]): Shot[] {
  const camera = new PerspectiveCamera(62, 2, 0.06, 340);
  const rig = new CameraRig(camera);
  let ride = { ...startingState(100), speed: 18 };
  let before = ride;
  let [time, leftover, steer] = [0, 0, 0];
  const poseNow = (share: number): BikePose => {
    const drawn = betweenSteps(before, ride, share);
    return {
      ...drawn, steer, isBraking: false, isFallen: false,
      controls: { engineLoad: 0, clutch: 0, gearPedal: 0, frontBrake: time > 2.5 ? 0.7 : 0, rearBrake: 0 },
    };
  };
  rig.snapTo(poseNow(1));
  const shots: Shot[] = [];
  for (let frame = 0; time < SECONDS; frame++) {
    const seconds = frames[frame % frames.length]!;
    time += seconds;
    vi.spyOn(performance, "now").mockReturnValue(time * 1000);
    steer = nextSteer(steer, { touch: null, tilt: null, keys: time > 1 && time < 2 ? 1 : 0, sensitivity: "medium" }, seconds);
    leftover += seconds;
    while (leftover >= STEP_SECONDS) {
      before = ride;
      const braking = time > 2.5 ? 0.7 : 0;
      ride = step(ride, { throttle: 0.6, frontBrake: braking, rearBrake: 0, steer, isLifting: false, isStanding: false }, road, tuning);
      leftover -= STEP_SECONDS;
    }
    const pose = poseNow(leftover / STEP_SECONDS);
    if (view === "chase") rig.follow(pose, road, seconds);
    else {
      const bike = road.toWorld(pose.s, pose.d);
      rig.rideAlong(pose, new Vector3(bike.x, bike.y + 1.5, bike.z), road);
    }
    shots.push({ time, steer, lean: pose.lean, camera: camera.position.clone(), turn: camera.quaternion.clone(), fov: camera.fov });
  }
  return shots;
}

/** What the fine film shows at this moment. */
function at(film: readonly Shot[], time: number): Shot {
  const next = film.find((shot) => shot.time >= time) ?? film.at(-1)!;
  const last = film[Math.max(film.indexOf(next) - 1, 0)]!;
  const share = next.time === last.time ? 1 : Math.min(Math.max((time - last.time) / (next.time - last.time), 0), 1);
  const mix = (from: number, to: number) => from + (to - from) * share;
  return {
    time, steer: mix(last.steer, next.steer), lean: mix(last.lean, next.lean), fov: mix(last.fov, next.fov),
    camera: last.camera.clone().lerp(next.camera, share), turn: last.turn.clone().slerp(next.turn, share),
  };
}

const SCREENS = {
  "30 Hz": [1 / 30], "60 Hz": [1 / 60], "90 Hz": [1 / 90], "120 Hz": [1 / 120],
  uneven: [1 / 60, 1 / 30, 1 / 120, 1 / 45, 1 / 90, 1 / 60, 1 / 20, 1 / 120],
};

beforeEach(() => vi.spyOn(Math, "random").mockReturnValue(0.5));
afterEach(() => vi.restoreAllMocks());

for (const view of ["chase", "cockpit"] as const) {
  test.each(Object.entries(SCREENS))(`steering, lean and the ${view} camera are the same at %s`, (_, frames) => {
    const fine = film(view, [1 / 480]);
    const worst = { steer: 0, lean: 0, metres: 0, radians: 0, degrees: 0 };
    for (const shot of film(view, frames).filter(({ time }) => time < SECONDS - 0.1)) {
      const truth = at(fine, shot.time);
      worst.steer = Math.max(worst.steer, Math.abs(shot.steer - truth.steer));
      worst.lean = Math.max(worst.lean, Math.abs(shot.lean - truth.lean));
      worst.metres = Math.max(worst.metres, shot.camera.distanceTo(truth.camera));
      worst.radians = Math.max(worst.radians, shot.turn.angleTo(truth.turn));
      worst.degrees = Math.max(worst.degrees, Math.abs(shot.fov - truth.fov));
    }
    // One slower frame answers a finger later, so what may differ grows with the longest frame.
    const slowest = Math.max(...frames) * 60;
    expect(worst.steer).toBeLessThan(0.07 * slowest);
    expect(worst.lean).toBeLessThan(0.035 * slowest);
    expect(worst.metres).toBeLessThan(0.15 * slowest);
    expect(worst.radians).toBeLessThan(0.025 * slowest);
    expect(worst.degrees).toBeLessThan(0.5 * slowest);
  });
}
