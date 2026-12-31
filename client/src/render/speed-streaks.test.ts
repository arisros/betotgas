import { PerspectiveCamera, Vector2, Vector3 } from "three";
import { expect, test } from "vitest";
import { streaksOf } from "./speed-streaks";

const KMH = 1 / 3.6;

function streaksAt(kmh: number, direction = new Vector3(0, 0, -1)) {
  const camera = new PerspectiveCamera(62, 2, 0.06, 340);
  camera.updateMatrixWorld();
  return streaksOf(direction.multiplyScalar(kmh * KMH), camera, { center: new Vector2(), amount: 0 });
}

test("streaks show only at high speed", () => {
  expect(streaksAt(30)).toBe(0);
  expect(streaksAt(60)).toBe(0);
  expect(streaksAt(80)).toBeGreaterThan(0.7);
});

test("a camera that looks sideways shows no streaks", () => {
  expect(streaksAt(100, new Vector3(1, 0, 0))).toBe(0);
});
