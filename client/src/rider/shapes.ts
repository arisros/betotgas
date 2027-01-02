import * as THREE from "three";

export interface Shape {
  position: Float32Array;
  normal: Float32Array;
}

/** What each hand can change into from a fist around the grip. */
export const HAND_SHAPES = ["loose", "flat", "peace", "metal", "thumb"] as const;
export type HandShape = (typeof HAND_SHAPES)[number];
/** The shapes of the left hand, those of the right hand, then the left and the right shoulder. */
export const handShape = (side: "left" | "right", shape: HandShape) => (side === "left" ? 0 : HAND_SHAPES.length) + HAND_SHAPES.indexOf(shape);
export const SHOULDER_SHAPE = { left: 2 * HAND_SHAPES.length, right: 2 * HAND_SHAPES.length + 1 } as const;
const SHAPES = SHOULDER_SHAPE.right + 1;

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
