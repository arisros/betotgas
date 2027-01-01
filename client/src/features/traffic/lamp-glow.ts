import * as THREE from "three";

export const HEADLIGHT_BLOOM = 0xffe9b0;
const BRAKE_BLOOM = 0xff2a18;
const SIGNAL_BLOOM = 0xffa000;

/** The middle of the lamps on each side of a part, at the end that faces `way` along Z. */
function lampPoints(geometry: THREE.BufferGeometry, way: 1 | -1): number[] {
  const position = geometry.getAttribute("position");
  if (!position) return [];
  const sides = [new THREE.Box3(), new THREE.Box3()];
  const corner = new THREE.Vector3();
  for (let vertex = 0; vertex < position.count; vertex++) {
    corner.fromBufferAttribute(position, vertex);
    sides[corner.x < 0 ? 0 : 1]!.expandByPoint(corner);
  }
  return sides.filter((box) => !box.isEmpty()).flatMap((box) => {
    const { x, y } = box.getCenter(corner);
    return [x, y, way > 0 ? box.max.z + 0.04 : box.min.z - 0.04, 0, 0, way];
  });
}

export function glowAsBrake(lamps: THREE.Mesh): void {
  lamps.userData.glow = { points: lampPoints(lamps.geometry, -1), color: BRAKE_BLOOM, width: 1.1, height: 1.1 };
}

export function glowAsSignal(lamps: THREE.Mesh, places: readonly (readonly [number, number, number])[]): void {
  lamps.userData.glow = { points: places.flatMap((at) => [...at, 0, 0, 0]), color: SIGNAL_BLOOM, width: 1, height: 1 };
}

export function glowAsHeadlights(flares: THREE.Mesh, places: readonly (readonly [number, number, number])[]): void {
  flares.userData.glow = { points: places.flatMap((at) => [...at, 0, 0, 1]), color: HEADLIGHT_BLOOM, width: 3, height: 3 };
}
