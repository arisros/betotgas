import * as THREE from "three";

export interface Shape {
  position: Float32Array;
  normal: Float32Array;
}

/** What a body off the bike can change into: a loose and a flat hand on the left and on the right, then the left and the right shoulder. */
const SHAPES = 6;
export const SHOULDER_SHAPE = { left: 4, right: 5 } as const;

export function emptyShapes(vertices: number): Shape[] {
  return Array.from({ length: SHAPES }, () => ({ position: new Float32Array(vertices * 3), normal: new Float32Array(vertices * 3) }));
}

/** Adds the shapes to those the geometry has. */
export function setShapes(geometry: THREE.BufferGeometry, shapes: readonly Shape[]): void {
  for (const name of ["position", "normal"] as const) {
    const known = geometry.morphAttributes[name];
    geometry.morphAttributes[name] = shapes.map((shape, index) => {
      const moved = shape[name];
      known?.[index]?.array.forEach((value, at) => (moved[at]! += value));
      return new THREE.Float32BufferAttribute(moved, 3);
    });
  }
  geometry.morphTargetsRelative = true;
}
