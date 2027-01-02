import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { mergeParts } from "./merge-parts";

const dark = new THREE.MeshStandardMaterial();
const metal = new THREE.MeshStandardMaterial();

function part(material: THREE.Material, x: number, geometry: THREE.BufferGeometry = new THREE.BoxGeometry()): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.x = x;
  return mesh;
}

const meshesIn = (root: THREE.Object3D) => {
  const found: THREE.Mesh[] = [];
  root.traverse((node) => {
    if (node instanceof THREE.Mesh) found.push(node);
  });
  return found;
};

describe("mergeParts", () => {
  it("leaves one mesh for each material, in the same place", () => {
    const bike = new THREE.Group().add(part(dark, -2), part(dark, 3), part(metal, 0));
    const before = new THREE.Box3().setFromObject(bike);
    mergeParts(bike);
    expect(meshesIn(bike).map(({ material }) => material).sort()).toHaveLength(2);
    expect(new THREE.Box3().setFromObject(bike)).toEqual(before);
  });

  it("keeps a part that turns apart from the frame", () => {
    const wheel = new THREE.Group().add(part(dark, 0), part(dark, 1));
    const bike = new THREE.Group().add(part(dark, 0), part(dark, 1), wheel);
    mergeParts(bike);
    expect(wheel.parent).toBe(bike);
    expect(wheel.children).toHaveLength(1);
    expect(bike.children).toHaveLength(2);
  });

  it("leaves a lamp with its glow, and a part that is hidden", () => {
    const lamp = part(dark, 0).add(new THREE.Sprite());
    const hidden = part(dark, 1);
    hidden.visible = false;
    const bike = new THREE.Group().add(lamp, hidden, part(dark, 2));
    mergeParts(bike);
    expect(bike.children).toContain(lamp);
    expect(bike.children).toContain(hidden);
    expect(bike.children).toHaveLength(3);
  });

  it("reads a shape that is stored in whole numbers", () => {
    const small = new THREE.BufferGeometry();
    small.setAttribute("position", new THREE.BufferAttribute(new Int16Array([0, 0, 0, 32767, 0, 0, 0, 32767, 0]), 3, true));
    const bike = new THREE.Group().add(part(dark, 5, small), part(dark, 5, small));
    mergeParts(bike);
    expect(new THREE.Box3().setFromObject(bike).max.x).toBeCloseTo(6);
  });

  it("shares the shape between two bikes of one kind", () => {
    const shapes = [new THREE.BoxGeometry(), new THREE.BoxGeometry()];
    const bikes = [0, 1].map(() => new THREE.Group().add(...shapes.map((shape) => part(dark, 0, shape))));
    bikes.forEach(mergeParts);
    expect(meshesIn(bikes[0]!)[0]!.geometry).toBe(meshesIn(bikes[1]!)[0]!.geometry);
  });
});
