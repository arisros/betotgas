import { PerspectiveCamera, Vector2, Vector3 } from "three";
import { expect, test } from "vitest";
import { QUALITY_STEPS } from "./graphics";
import { blurOf } from "./motion-blur";

const KMH = 1 / 3.6;

function blurAt(kmh: number, direction = new Vector3(0, 0, -1)) {
  const camera = new PerspectiveCamera(62, 2, 0.06, 340);
  camera.position.set(3, 2, 5);
  camera.updateMatrixWorld();
  return blurOf(direction.normalize().multiplyScalar(kmh * KMH), camera, { center: new Vector2(), amount: 0 });
}

test("a slow ride stays sharp, and more speed gives more blur", () => {
  expect(blurAt(0).amount).toBe(0);
  expect(blurAt(45).amount).toBe(0);
  const amounts = [60, 80, 100, 130].map((kmh) => blurAt(kmh).amount);
  expect(amounts[0]).toBeGreaterThan(0);
  expect(amounts).toEqual([...amounts].sort((a, b) => a - b));
});

test("at 100 km/h the edge of the picture smears by less than 3 % of its width", () => {
  const toEdge = 0.5;
  const aspect = 2;
  expect(toEdge * toEdge * aspect * blurAt(100).amount).toBeLessThan(0.03);
});

test("the picture blurs away from the point the camera moves towards", () => {
  const straight = blurAt(80).center;
  expect(straight.x).toBeCloseTo(0.5);
  expect(straight.y).toBeCloseTo(0.5);
  expect(blurAt(80, new Vector3(0.2, 0, -1)).center.x).toBeGreaterThan(0.55);
});

test("a camera that looks back blurs too, and one that looks sideways does not", () => {
  expect(blurAt(80, new Vector3(0, 0, 1)).amount).toBeCloseTo(blurAt(80).amount);
  expect(blurAt(80, new Vector3(1, 0, 0)).amount).toBe(0);
});

test("the light graphics have no blur", () => {
  expect(QUALITY_STEPS[0]!.hasMotionBlur).toBe(true);
  expect(QUALITY_STEPS.at(-1)!.hasMotionBlur).toBe(false);
});
