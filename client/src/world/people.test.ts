import * as THREE from "three";
import { expect, test } from "vitest";
import { HEADS, PERSON_TRIANGLES, POSES, SEAT_HEIGHT, figure, lookOf, personGeometry, type Pose } from "./people";

const everyLook = POSES.flatMap((pose) => [false, true].flatMap((isChild) =>
  Array.from({ length: isChild ? 7 : 14 }, (_, index) => lookOf(pose, index, isChild))));

const boundsOf = (geometry: THREE.BufferGeometry) => {
  geometry.computeBoundingBox();
  return geometry.boundingBox!;
};

const counting = (seed: number) => () => (seed = (seed * 0.618 + 0.137) % 1);

test("no person costs more triangles than the budget", () => {
  for (const look of everyLook) expect(figure(look).getAttribute("position").count / 3).toBeLessThanOrEqual(PERSON_TRIANGLES);
});

test("the crowd wears every kind of head, long and short legwear, and many shirts", () => {
  const grown = everyLook.filter((look) => look.pose === "stand" && !look.isChild);
  expect(new Set(grown.map((look) => look.head))).toEqual(new Set(HEADS));
  expect(new Set(grown.map((look) => look.isSkirted))).toEqual(new Set([true, false]));
  expect(new Set(grown.map((look) => look.shirt)).size).toBeGreaterThanOrEqual(6);
});

test("everybody has their feet on the ground, and grown people and children have their own heights", () => {
  const heightsOf = (pose: Pose, isChild: boolean) => Array.from({ length: 40 }, (_, seed) => {
    const bounds = boundsOf(personGeometry({ pose, isChild }, counting(seed / 40)));
    expect(bounds.min.y).toBeCloseTo(0, 1);
    return bounds.max.y;
  });
  const grown = heightsOf("stand", false);
  const children = heightsOf("stand", true);
  expect(Math.min(...grown)).toBeGreaterThan(1.45);
  expect(Math.max(...grown)).toBeLessThan(1.95);
  expect(Math.max(...grown) - Math.min(...grown)).toBeGreaterThan(0.15);
  expect(Math.max(...children)).toBeLessThan(Math.min(...grown));
  expect(Math.max(...heightsOf("sit", false))).toBeLessThan(Math.min(...grown));
  heightsOf("walk", false);
  heightsOf("sell", false);
});

test("somebody who sits reaches forward from a seat", () => {
  const sitting = boundsOf(figure(lookOf("sit", 0, false)));
  const standing = boundsOf(figure(lookOf("stand", 0, false)));
  expect(sitting.max.z).toBeGreaterThan(standing.max.z + 0.3);
  expect(standing.max.y - sitting.max.y).toBeCloseTo(0.86 - SEAT_HEIGHT - 0.06, 2);
});
