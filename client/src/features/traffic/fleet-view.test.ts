import * as THREE from "three";
import { expect, test } from "vitest";
import { partsOf } from "./fleet-view";

const piece = (name: string) => {
  const material = new THREE.MeshStandardMaterial();
  material.name = name;
  return new THREE.Mesh(new THREE.BoxGeometry(), material);
};

test("a model with no repaintable part still splits into parts", () => {
  const { body, paint, brake, signalLeft } = partsOf(new THREE.Group().add(piece("blue"), piece("brake"), piece("signal_left")));
  expect(body.getAttribute("position").count).toBe(108);
  expect(brake.getAttribute("position").count).toBe(36);
  expect(signalLeft.getAttribute("position").count).toBe(36);
  expect(paint.getAttribute("position")).toBeUndefined();
});
