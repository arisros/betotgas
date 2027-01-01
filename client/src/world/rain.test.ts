import * as THREE from "three";
import { expect, test } from "vitest";
import { Rain, rainAt } from "./rain";

const wetZone = { start: 700, end: 1000 };

test("rain begins as a drizzle before the wet road and ends after it", () => {
  expect([500, 1200].map((s) => rainAt(s, wetZone))).toEqual([0, 0]);
  expect(rainAt(660, wetZone)).toBeGreaterThan(0);
  expect(rainAt(660, wetZone)).toBeLessThan(0.6);
  expect(rainAt(850, wetZone)).toBe(1);
  for (let s = 500; s < 1200; s++) expect(Math.abs(rainAt(s + 1, wetZone) - rainAt(s, wetZone))).toBeLessThan(0.02);
});

test("drops stay where they are in the world while the rider passes", () => {
  const rain = new Rain();
  const camera = new THREE.Vector3(0, 1, 0);
  const firstDrop = () => new THREE.Vector3().fromBufferAttribute(rain.lines.geometry.getAttribute("position"), 0).add(rain.lines.position);
  rain.update(camera, wetZone, 850, 0);
  const before = firstDrop();
  rain.update(camera.setZ(-0.25), wetZone, 850, 1 / 60);
  const travelled = firstDrop().sub(before);
  // It may have left the box on one side and come back on the other.
  const shortest = travelled.toArray().map((metres) => Math.abs(metres - 16 * Math.round(metres / 16)));
  expect(shortest[2]).toBeCloseTo(0.01);
  expect(shortest[1]).toBeCloseTo(9 / 60);
});

test("speed slants the streaks towards the rider", () => {
  const rain = new Rain();
  const camera = new THREE.Vector3();
  const slantAt = (speed: number) => {
    rain.update(camera, wetZone, 850, 1 / 60);
    rain.update(camera.setZ(camera.z - speed / 60), wetZone, 850, 1 / 60);
    const ends = rain.lines.geometry.getAttribute("position");
    return Math.abs(ends.getZ(0) - ends.getZ(1)) / Math.abs(ends.getY(0) - ends.getY(1));
  };
  expect(slantAt(0)).toBeLessThan(0.1);
  expect(slantAt(18)).toBeGreaterThan(1.5);
});
