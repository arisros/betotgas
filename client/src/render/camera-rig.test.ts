import { PerspectiveCamera, Vector3 } from "three";
import { expect, test } from "vitest";
import type { BikePose } from "../bike/bike-view";
import { ROUTES } from "../content/catalog";
import { createRoad } from "../sim/road/road";
import { CameraRig } from "./camera-rig";

const KMH = 1 / 3.6;
const road = createRoad(ROUTES.get("bukit-kopi"));
const eye = new Vector3(0, 1.5, 0);

function ride(view: "chase" | "cockpit", kmh: number, { aspect = 2, frontBrake = 0 } = {}) {
  const camera = new PerspectiveCamera(62, aspect, 0.06, 340);
  const rig = new CameraRig(camera);
  const pose = {
    s: 100, d: -1.5, heading: 0, lean: 0, speed: kmh * KMH, steer: 0, frontHeight: 0, rearHeight: 0,
    wheelie: 0, standing: 0, isBraking: frontBrake > 0, isFallen: false,
    controls: { engineLoad: 0, clutch: 0, gearPedal: 0, frontBrake, rearBrake: 0 },
  } satisfies BikePose;
  const frame = () => (view === "chase" ? rig.follow(pose, road, 0.1) : rig.rideAlong(pose, eye, road));
  rig.snapTo(pose);
  // The cockpit view keeps its own time, so it gets real time to pass.
  const clock = performance.now;
  let now = 0;
  performance.now = () => (now += 100);
  for (let i = 0; i < 20; i++) frame();
  performance.now = clock;
  const bike = road.toWorld(pose.s, pose.d);
  return { fov: camera.fov, distance: Math.hypot(camera.position.x - bike.x, camera.position.z - bike.z) };
}

test("80 km/h shows clearly wider than 30 km/h in both views", () => {
  for (const view of ["chase", "cockpit"] as const) {
    for (const aspect of [2, 0.46]) {
      expect(ride(view, 80, { aspect }).fov - ride(view, 30, { aspect }).fov).toBeGreaterThan(5);
    }
  }
});

test("the chase camera comes closer with speed and under hard braking", () => {
  expect(ride("chase", 80).distance).toBeLessThan(ride("chase", 30).distance - 0.2);
  expect(ride("chase", 80, { frontBrake: 1 }).distance).toBeLessThan(ride("chase", 80).distance - 0.2);
});

test("hard braking narrows the view, but never below what fits the hands", () => {
  for (const view of ["chase", "cockpit"] as const) {
    expect(ride(view, 80, { frontBrake: 1 }).fov).toBeLessThan(ride(view, 80).fov - 3);
  }
  expect(ride("cockpit", 30, { aspect: 0.46, frontBrake: 1 }).fov).toBeGreaterThanOrEqual(94);
});
