import * as THREE from "three";
import { expect, test } from "vitest";
import { partsOf } from "./fleet-view";

const piece = (name: string) => {
  const material = new THREE.MeshStandardMaterial();
  material.name = name;
  return new THREE.Mesh(new THREE.BoxGeometry(), material);
};

test("a model with no repaintable part, like the bus, still splits into parts", () => {
  const { body, paint, brake } = partsOf(new THREE.Group().add(piece("blue"), piece("brake")));
  expect(body.getAttribute("position").count).toBe(72);
  expect(brake.getAttribute("position").count).toBe(36);
  expect(paint.getAttribute("position")).toBeUndefined();
});
