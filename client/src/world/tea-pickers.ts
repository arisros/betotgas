import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const SHIRTS = [0x3f6fa8, 0xb8443c, 0xd9a441, 0x5a8f6a, 0x8c5a94];
const SKIRT = 0x3b3040;
const SKIN = 0x7a4c32;
const STRAW = 0xd8bd7c;
const BAMBOO = 0x9c7440;

function painted(geometry: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const { r, g, b } = new THREE.Color(hex);
  const colors = Array.from({ length: geometry.getAttribute("position").count }, () => [r, g, b]).flat();
  return geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
}

/** Bent over the hedge, with a wide straw hat and a basket on the back. Faces +Z. */
function pickerGeometry(shirt: number): THREE.BufferGeometry {
  const lean = 0.42;
  const arm = (side: number) =>
    painted(new THREE.CylinderGeometry(0.035, 0.05, 0.52, 5).rotateX(1.25).translate(side * 0.2, 1.08, 0.42), shirt);
  const hand = (side: number) => painted(new THREE.SphereGeometry(0.045, 5, 4).translate(side * 0.2, 1, 0.68), SKIN);
  return mergeGeometries([
    painted(new THREE.CylinderGeometry(0.17, 0.25, 0.9, 7).translate(0, 0.42, 0), SKIRT),
    painted(new THREE.CylinderGeometry(0.2, 0.17, 0.52, 7).rotateX(lean).translate(0, 1.08, 0.1), shirt),
    arm(-1), arm(1), hand(-1), hand(1),
    painted(new THREE.SphereGeometry(0.115, 7, 5).translate(0, 1.44, 0.3), SKIN),
    painted(new THREE.ConeGeometry(0.34, 0.2, 10).rotateX(lean / 2).translate(0, 1.58, 0.3), STRAW),
    painted(new THREE.CylinderGeometry(0.2, 0.14, 0.44, 8).rotateX(lean).translate(0, 1.1, -0.2), BAMBOO),
  ]);
}

export interface Standing {
  x: number;
  y: number;
  z: number;
  turn: number;
}

/** One mesh for each group of pickers, so those out of view cost nothing. */
export function createTeaPickers(groups: readonly (readonly Standing[])[]): THREE.Mesh[] {
  const figures = SHIRTS.map(pickerGeometry);
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  let next = 0;
  return groups.filter((group) => group.length > 0).map((group) => new THREE.Mesh(
    mergeGeometries(group.map(({ x, y, z, turn }) => figures[next++ % figures.length]!.clone().rotateY(turn).translate(x, y, z))),
    material,
  ));
}
